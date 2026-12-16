---
title: Wire protocol
sidebar_position: 1
---

FlightForge is driven over **one TCP connection per client, one port per simulator**. Each request is a
[FlatBuffers](https://flatbuffers.dev) `Request` table in a small binary frame; the simulator answers every
request with exactly one `Response` table in the same kind of frame. This page specifies the transport, the
framing, the envelope tables, addressing, threading and timeouts precisely enough to write a client in any
language. The individual operations are on [Simulator ops](./sim-ops.md), [Robot ops](./robot-ops.md) and
[Sensor ops](./sensor-ops.md); shared tables, structs and enums are on [Schema types](./schema-types.md).

The schema is the single source of truth: five files in the plugin repository's `schema/` directory
(`common.fbs`, `robot.fbs`, `sensors.fbs`, `sim.fbs`, `flightforge.fbs`), namespace `flightforge.wire`.
The maintained [Python and C++ clients](../clients/overview.md) are generated from it with `flatc`
25.12.19.

## Transport

| Property | Value |
|---|---|
| Protocol | TCP over IPv4 |
| Default port | `8600` |
| Default bind address | `127.0.0.1` (loopback only) |
| Listen backlog | 64 pending connections |
| Connections | any number, served concurrently, one server thread per connection |
| Server socket options | `TCP_NODELAY` on, 4 MiB send and receive buffers |
| Idle timeout | none: a connection stays open until either side closes it |

The port and address are set on the simulator's command line:

| Argument | Meaning |
|---|---|
| `-FlightForgePort=N` | listen on port `N` |
| `-FlightForgeGameModePort=N` | older spelling of the same; ignored when `-FlightForgePort` is given |
| `-FlightForgeBindAddress=A` | IPv4 address to bind, e.g. `0.0.0.0` for every interface. An address that does not parse falls back to `127.0.0.1` with a warning in the log |
| `-FlightForgeDroneStartPort=N` | ignored (0.x had one port per drone); logs a warning |

The listener belongs to the game instance, not to a world: it stays up, and connections stay open, across
[`switch_world`](./sim-ops.md#switch_world). While a world is being swapped out, ops that need one fail with
`no world is loaded` (see [Errors](#errors)).

:::warning No authentication
The server has no authentication and no encryption. Binding to anything other than loopback exposes full
control of the simulator, including loading files from its disk ([`load_library`](./sim-ops.md#load_library)),
to anyone who can reach the port. Prefer an SSH tunnel.
:::

Python reads the port from `FLIGHTFORGE_PORT` when no port is given. C++ defaults to `Connection::kDefaultPort` (8600) and does not read that environment variable itself. The simulator does not read it either.

## Framing

Every message in both directions is one frame: an 8-byte header followed by exactly one FlatBuffer.

| Offset | Size | Type | Field | Value |
|---|---|---|---|---|
| 0 | 4 | `uint32`, little-endian | `length` | number of bytes of FlatBuffer that follow the header |
| 4 | 1 | `uint8` | `flags` | must be `0` |
| 5 | 3 | bytes | reserved | must be `0` |
| 8 | `length` | bytes | payload | a finished FlatBuffer whose root is `Request` (client to server) or `Response` (server to client) |

As a `struct` format string: `"<IB3x"`.

- The payload is a plain finished FlatBuffer: **no file identifier** (the schema declares none, and the
  server does not check one) and **not size-prefixed** (the frame header carries the size).
- The root type is `flightforge.wire.Request` for requests and `flightforge.wire.Response` for replies.
- The server verifies every request with the FlatBuffers verifier (maximum nesting depth 64, at most 10
  million tables) before reading it.

Limits and what happens when they are broken:

| Condition | Server behaviour |
|---|---|
| `length` greater than 256 MiB (268 435 456 bytes) | logs a warning and **closes the connection** without replying; the stream cannot be resynchronised |
| `flags` or a reserved byte non-zero | reads and discards the payload, replies `ok = false`, error `frame flags and reserved bytes must be zero`, with `seq = 0`; the connection stays open |
| `length` 0, or the payload fails verification | replies `ok = false`, error `the frame does not hold a valid flightforge.wire.Request`, with `seq = 0` |
| `body_type` is `NONE` or a value this server has no handler for | replies `ok = false`, error `no handler for request body N`, echoing the request's `seq` |

Replies are not size-limited by the server beyond `uint32`. A full-resolution image, lidar scan or world mesh
can be tens or hundreds of megabytes; the maintained clients refuse replies over 1 GiB. Size your receive
buffer from `length`, not from an assumed maximum.

The `flags` byte is reserved for a future server-pushed message type. A client must send `0` and should treat
a reply with non-zero flags as a protocol error.

## Envelope

Both envelope tables are in `flightforge.fbs`.

### Request

| Field | Type | Default | Meaning |
|---|---|---|---|
| `seq` | `uint` | `0` | request id chosen by the client, echoed in the `Response`. The server does not interpret it. Use a counter starting at 1: the server answers `seq = 0` when it could not read the request at all |
| `robot_id` | `int`, optional | absent | the robot a robot or sensor op addresses; ignored by simulator ops |
| `sensor_id` | `int`, optional | absent | the sensor a sensor op addresses; ignored by every other op |
| `body` | union `RequestBody` | `NONE` | the operation and its arguments. On the wire this is two fields: `body_type` (`ubyte`, the union tag) and `body` (offset to the table) |

`robot_id` and `sensor_id` are FlatBuffers *optional scalars* (`= null` in the schema): absent and `0` are
different values. Robot and sensor ids start at 0, so a client must leave the field out rather than write
`0` when it means "none".

### Response

| Field | Type | Default | Meaning |
|---|---|---|---|
| `seq` | `uint` | `0` | the `seq` of the request this answers (`0` for a frame that could not be read) |
| `ok` | `bool` | `false` | `true` when the op succeeded |
| `error` | `string` | absent | human-readable reason when `ok` is `false`; absent when `ok` |
| `body` | union `ResponseBody` | `NONE` | the op's result table, or `NONE` for ops that return nothing and for every failure |

A failed op always carries `body_type = NONE`: any partial result is discarded. Ops whose reply column says
"none" on the op pages answer `ok = true` with `NONE`.

Absent fields read as their schema default. Writers built with the standard FlatBuffers builders omit fields
equal to their default (for instance `ok = false` is usually not stored at all), so always read through the
generated accessors or apply the defaults yourself.

### Union tags

The union tags are the order of members in `flightforge.fbs`; they never change (members are append-only).

<details>
<summary>`RequestBody` tags</summary>

| Tag | Table | Tag | Table | Tag | Table |
|---|---|---|---|---|---|
| 0 | `NONE` | 24 | `ExportSceneRequest` | 47 | `GetRgbCameraConfigRequest` |
| 1 | `PingRequest` | 25 | `ListAssetsRequest` | 48 | `SetRgbCameraConfigRequest` |
| 2 | `GetInfoRequest` | 26 | `LoadLibraryRequest` | 49 | `GetStereoCameraConfigRequest` |
| 3 | `GetTimeRequest` | 27 | `ListLibraryRequest` | 50 | `SetStereoCameraConfigRequest` |
| 4 | `GetFpsRequest` | 28 | `GetWorldMeshRequest` | 51 | `GetFisheyeCameraConfigRequest` |
| 5 | `SetTimeDilationRequest` | 29 | `GetDistanceBatchRequest` | 52 | `SetFisheyeCameraConfigRequest` |
| 6 | `SetFixedTimestepRequest` | 30 | `SpawnRobotRequest` | 53 | `GetEventCameraConfigRequest` |
| 7 | `SetLockstepRequest` | 31 | `ListRobotsRequest` | 54 | `SetEventCameraConfigRequest` |
| 8 | `StepRequest` | 32 | `RemoveRobotRequest` | 55 | `GetLidarConfigRequest` |
| 9 | `SwitchWorldRequest` | 33 | `GetDescriptionRequest` | 56 | `SetLidarConfigRequest` |
| 10 | `SetWeatherRequest` | 34 | `GetStateRequest` | 57 | `GetRgbCameraDataRequest` |
| 11 | `SetDaytimeRequest` | 35 | `SetStateRequest` | 58 | `GetStereoCameraDataRequest` |
| 12 | `SetGraphicsSettingsRequest` | 36 | `SetStatesRequest` | 59 | `GetFisheyeCameraDataRequest` |
| 13 | `SetForestDensityRequest` | 37 | `SetTrajectoryRequest` | 60 | `GetDepthCameraDataRequest` |
| 14 | `SetForestHillyLevelRequest` | 38 | `GetCollisionRequest` | 61 | `RetiredGetRgbSegCameraDataRequest` |
| 15 | `SetMutualVisibilityRequest` | 39 | `GetMoveLineVisibleRequest` | 62 | `GetInstanceSegDataRequest` |
| 16 | `GetCaptureModeRequest` | 40 | `SetMoveLineVisibleRequest` | 63 | `GetInstanceSegMapRequest` |
| 17 | `SetCaptureModeRequest` | 41 | `AddSensorRequest` | 64 | `GetEventCameraDataRequest` |
| 18 | `GetWorldOriginRequest` | 42 | `RemoveSensorRequest` | 65 | `GetLidarScanRequest` |
| 19 | `GetClassMapRequest` | 43 | `ListSensorsRequest` | 66 | `GetRangefinderDataRequest` |
| 20 | `SpawnObjectsFromYamlRequest` | 44 | `AddDeviceRequest` | 67 | `GetSurfaceHeightRequest` |
| 21 | `RemoveSpawnedObjectRequest` | 45 | `ListDevicesRequest` | 68 | `GetDaytimeRequest` |
| 22 | `MoveSpawnedObjectRequest` | 46 | `GetCameraInfoRequest` | 69 | `GetViewportImageRequest` |
| 23 | `ListSpawnedObjectsRequest` | | | 70 | `ListWorldsRequest` |
| | | | | 71 | `SetPropellerColorRequest` |

</details>

<details>
<summary>`ResponseBody` tags</summary>

| Tag | Table | Tag | Table | Tag | Table |
|---|---|---|---|---|---|
| 0 | `NONE` | 17 | `GetWorldMeshResponse` | 33 | `GetStereoCameraConfigResponse` |
| 1 | `GetInfoResponse` | 18 | `GetDistanceBatchResponse` | 34 | `GetFisheyeCameraConfigResponse` |
| 2 | `GetTimeResponse` | 19 | `SpawnRobotResponse` | 35 | `GetEventCameraConfigResponse` |
| 3 | `GetFpsResponse` | 20 | `ListRobotsResponse` | 36 | `GetLidarConfigResponse` |
| 4 | `SetTimeDilationResponse` | 21 | `GetDescriptionResponse` | 37 | `RgbCameraDataResponse` |
| 5 | `SetFixedTimestepResponse` | 22 | `GetStateResponse` | 38 | `StereoCameraDataResponse` |
| 6 | `StepResponse` | 23 | `SetStateResponse` | 39 | `FisheyeCameraDataResponse` |
| 7 | `GetCaptureModeResponse` | 24 | `SetStatesResponse` | 40 | `DepthCameraDataResponse` |
| 8 | `GetWorldOriginResponse` | 25 | `GetCollisionResponse` | 41 | `RetiredRgbSegCameraDataResponse` |
| 9 | `GetClassMapResponse` | 26 | `GetMoveLineVisibleResponse` | 42 | `InstanceSegDataResponse` |
| 10 | `SpawnObjectsFromYamlResponse` | 27 | `AddSensorResponse` | 43 | `InstanceSegMapResponse` |
| 11 | `RemoveSpawnedObjectResponse` | 28 | `ListSensorsResponse` | 44 | `EventCameraDataResponse` |
| 12 | `ListSpawnedObjectsResponse` | 29 | `AddDeviceResponse` | 45 | `LidarScanResponse` |
| 13 | `ExportSceneResponse` | 30 | `ListDevicesResponse` | 46 | `RangefinderDataResponse` |
| 14 | `ListAssetsResponse` | 31 | `GetCameraInfoResponse` | 47 | `GetSurfaceHeightResponse` |
| 15 | `LoadLibraryResponse` | 32 | `GetRgbCameraConfigResponse` | 48 | `GetDaytimeResponse` |
| 16 | `ListLibraryResponse` | | | 49 | `ViewportImageResponse` |
| | | | | 50 | `ListWorldsResponse` |
| | | | | 51 | `SwitchWorldResponse` |

</details>

## Addressing

Every op is one of three kinds. The kind of each op is listed on its op page.

| Kind | `robot_id` | `sensor_id` | Resolution |
|---|---|---|---|
| **sim** | ignored | ignored | the simulator, i.e. the currently loaded world |
| **robot** | required | ignored | the robot with that id |
| **sensor** | required | optional | see below |

A missing `robot_id` on a robot or sensor op fails with `<Op> needs a robot_id` (e.g.
`GetStateRequest needs a robot_id`). An unknown or already removed robot fails with `no robot N`.

**Sensor resolution.** For the per-type config and data ops (`get_rgb_camera_data`, `set_lidar_config`, ...):

- With `sensor_id`: that sensor must exist on the robot and be of a type the op serves, else
  `robot R has no sensor S that serves <Op>`. A negative `sensor_id` fails with `sensor_id N is not a sensor`.
- Without `sensor_id`: the robot's **default sensor of the op's type** is used. The default of a type is the
  first sensor of that type added to the robot and designated as default. If it has none designated, the op **creates one** with default settings at its default mount, makes it the default and serves the request from it. The created sensor shows up in [`list_sensors`](./robot-ops.md#list_sensors).
- Removing the designated default does **not** promote another existing sensor of that type. The next unaddressed op creates an additional sensor, even if a same-type sensor remains; address existing sensors by id after removal.

Which sensor types an op serves is listed on [Sensor ops](./sensor-ops.md#addressing-and-sensor-types); in
short, each data op reads only its own type (lidar data also reads a Livox lidar), while the rgb config ops
also configure depth and instance-segmentation cameras when addressed by id.

[`remove_sensor`](./robot-ops.md#remove_sensor) requires `sensor_id`; [`get_camera_info`](./sensor-ops.md#get_camera_info)
without `sensor_id` describes every camera on the robot instead of picking one.

## Concurrency and ordering

```mermaid
sequenceDiagram
    participant C as Client connection
    participant T as Connection thread
    participant G as Game thread
    C->>T: frame (Request seq=7)
    T->>T: verify, dispatch
    T->>G: enqueue instruction (if the op touches the world)
    G-->>T: done (next tick)
    T->>C: frame (Response seq=7)
    C->>T: next frame
```

- **One thread per connection.** Each connection is served by its own server thread, which reads one frame,
  runs the op to completion, writes the reply and only then reads the next frame. Requests on one connection
  are therefore executed **strictly in order**, and replies come back in request order. A client may pipeline
  (send several frames before reading replies); they are queued by TCP and answered in order. The maintained
  clients do not pipeline: each call waits for its reply.
- **Connections run in parallel.** A slow op on one connection (a [`step`](./sim-ops.md#step), a large
  [`get_distance_batch`](./sim-ops.md#get_distance_batch)) does not delay a [`ping`](./sim-ops.md#ping) on
  another. Use separate connections for independent streams (e.g. one per camera).
- **Game thread.** Unreal objects are only touched on the game thread. An op that reads or changes the world
  enqueues an instruction for the owning object (the game mode, the robot or the sensor), which runs it on its
  next tick, and the connection thread blocks until it has run. Such ops therefore take at least until the
  next rendered frame. Ops that read only thread-safe state answer immediately: `ping`, `get_info`,
  `get_time`, `get_fps`, `get_capture_mode`, `get_world_origin`, `get_class_map`, `list_worlds`, `list_robots`,
  `list_devices`, `get_state`, `get_collision`, `get_move_line_visible`, `list_sensors`, and reads served
  from a sensor's latest buffer.
- **Applied before the reply.** Unless noted otherwise on the op page, a mutating op has been applied when
  its reply arrives. The exceptions are documented per op:
  [`set_state`](./robot-ops.md#set_state) and [`set_states`](./robot-ops.md#set_states) with
  `wait_applied = false`, and [`set_trajectory`](./robot-ops.md#set_trajectory) (followed on later ticks).
- **Serialisation between connections.**
  - World-mutating simulator ops take turns on one lock: `set_time_dilation`, `set_fixed_timestep`,
    `set_lockstep`, `step`, `switch_world`, `spawn_objects_from_yaml`, `remove_spawned_object`,
    `move_spawned_object`, `load_library`, `spawn_robot`, `remove_robot`. While a `step` runs, these wait.
  - Each robot has a state lock taken by `set_state`, `set_states`, `set_trajectory`, `add_sensor`,
    `remove_sensor`, `add_device` and by default-sensor creation.
  - Each sensor has a request lock: two requests to the same sensor take turns, requests to different sensors
    run concurrently. A sensor removed while requests are queued on it fails those with `sensor N was removed`.
  - [`remove_robot`](./sim-ops.md#remove_robot) first stops the robot from accepting new requests (they fail
    with `no robot N`), then waits for the ones in flight to finish.

## Timeouts

The server enforces these limits; when one is hit the op fails with the error shown and the connection stays
usable.

| Limit | Value | Error |
|---|---|---|
| Game thread picks up an instruction | 30 s | `<Op>: the game thread did not take it within 30 s` |
| A [`step`](./sim-ops.md#step) finishes | 60 s | `the step did not finish within 60 s` |
| Models of a [`spawn_objects_from_yaml`](./sim-ops.md#spawn_objects_from_yaml) import | 300 s | `spawned nothing: the models did not import within 300 s` |
| A [`switch_world`](./sim-ops.md#switch_world) loads the new world | 30 min | `switch_world to P did not finish within 1800 s` |
| A camera produces a requested frame | about 2 s | `the <kind> camera has no frame yet` |

The 30 s limit is on the game thread *starting* the instruction; an instruction that has started is waited
for until it finishes, however long it runs (a large distance query can block the game thread for minutes).
An instruction that timed out is never run later.

There is no server-side limit on how long a client may take between requests. Choose a client-side receive
timeout above the slowest op you use: the maintained clients default to 10 s per call and use a longer one for
`step`. If your client gives up on a reply, the reply still arrives later; discard frames whose `seq` is not
the one you are waiting for, as the maintained clients do.

## Errors

Failures are reported in-band: `ok = false`, a message in `error`, `body_type = NONE`. Messages are meant for
people and may change between minor versions; do not parse them, with one exception: a world without a sky or
weather system answers weather and time-of-day ops with a message containing the phrase
`has no sky system`, which clients may match to tell "not supported in this world" from a failure.

Errors common to many ops:

| Error | Cause |
|---|---|
| `no world is loaded` | a sim op arrived while no world is attached (during startup or a world switch) |
| `<Op> needs a robot_id` | robot or sensor op without `robot_id` |
| `no robot N` | unknown, removed or currently being removed robot |
| `robot R has no sensor S that serves <Op>` | `sensor_id` unknown, or of a type the op does not serve |
| `robot R could not create a sensor for <Op>` | no `sensor_id`, no default sensor, and creating one failed |
| `sensor S is not the kind <Op> reads` | data op on a sensor of another type |
| `sensor S was removed` | the sensor was removed while the request waited for it |
| `<Op> failed: ...` | an exception in the handler |

Transport-level failures (oversized frame, a peer that stops reading) close the connection. Reconnecting is
always safe: the server keeps no per-connection state, so robots, sensors and settings survive a dropped
connection.

## Worked example

`get_state` for robot 0 with `seq = 7`, as produced by the Python FlatBuffers builder. FlatBuffers layout is
not canonical: another builder may order and pad the same message differently and still be valid, so never
compare frames byte for byte. Decode them through generated code.

Request frame, 56 bytes:

```text
30 00 00 00 00 00 00 00                            header: length 0x30 = 48, flags 0, reserved 0
14 00 00 00                                        [0]  root offset: Request table at 20
00 00                                              [4]  padding
0e 00 14 00 10 00 0c 00 00 00 0b 00 04 00          [6]  Request vtable: 14 bytes, table 20 bytes,
                                                        seq at +16, robot_id at +12, sensor_id absent,
                                                        body_type at +11, body at +4
0e 00 00 00                                        [20] Request table: vtable at 20 - 14 = 6
14 00 00 00                                        [24] body: offset 20 -> GetStateRequest at 44
00 00 00                                           [28] padding
22                                                 [31] body_type 0x22 = 34 = GetStateRequest
00 00 00 00                                        [32] robot_id = 0 (present, so not "absent")
07 00 00 00                                        [36] seq = 7
04 00 04 00                                        [40] GetStateRequest vtable: no fields
04 00 00 00                                        [44] GetStateRequest table: vtable at 40
```

A failed reply to it, 52 bytes:

```text
2c 00 00 00 00 00 00 00                            header: length 0x2c = 44
10 00 00 00                                        [0]  root offset: Response table at 16
00 00                                              [4]  padding
0a 00 0c 00 08 00 00 00 04 00                      [6]  Response vtable: seq at +8, ok absent (false),
                                                        error at +4; body_type and body absent (NONE)
0a 00 00 00                                        [16] Response table: vtable at 16 - 10 = 6
08 00 00 00                                        [20] error: offset 8 -> string at 28
07 00 00 00                                        [24] seq = 7
0a 00 00 00 6e 6f 20 72 6f 62 6f 74 20 33 00 00    [28] string, length 10: "no robot 3", NUL, pad
```

## Writing a client

Any language with a FlatBuffers runtime works. The recipe:

1. Get the five `.fbs` files from the plugin repository's `schema/` directory (same API major version as the
   simulator).
2. Generate bindings with `flatc`, passing **all five files** (generating only `flightforge.fbs` emits only the
   types declared in that file). Use `flatc` 25.12.19 and the matching runtime version where you can;
   FlatBuffers keeps the binary format compatible across versions, but generated code expects its own runtime.
3. Open a TCP connection, set `TCP_NODELAY` (request/reply traffic otherwise waits on delayed ACKs).
4. For each call: build the body table, then the `Request` around it with a fresh `seq`, `Finish` it without a
   file identifier, prepend the 8-byte header, send. Read 8 bytes, then `length` bytes, take the root
   `Response`, check `seq` and `ok`, and read the body table matching `body_type`.

```bash
cd schema
flatc --python -o ../gen common.fbs robot.fbs sensors.fbs sim.fbs flightforge.fbs   # gen/flightforge/wire/*.py
flatc --cpp --scoped-enums -o ../gen common.fbs robot.fbs sensors.fbs sim.fbs flightforge.fbs
flatc --rust -o ../gen common.fbs robot.fbs sensors.fbs sim.fbs flightforge.fbs
flatc --go   -o ../gen common.fbs robot.fbs sensors.fbs sim.fbs flightforge.fbs
flatc --ts   -o ../gen common.fbs robot.fbs sensors.fbs sim.fbs flightforge.fbs
```

### Minimal Python client

A complete client using only the `flatc`-generated module and the `flatbuffers` package
(`pip install flatbuffers==25.12.19`). Put the generated directory on `PYTHONPATH`; it creates the package
`flightforge.wire`, so do not run it in an environment where the maintained `flightforge` client is installed.

```python
import itertools
import socket
import struct

import flatbuffers

from flightforge.wire import GetInfoRequest, GetInfoResponse, GetStateRequest, GetStateResponse
from flightforge.wire import Request, Response, SpawnRobotRequest, SpawnRobotResponse
from flightforge.wire.Pose import CreatePose
from flightforge.wire.RequestBody import RequestBody
from flightforge.wire.ResponseBody import ResponseBody
from flightforge.wire.Vec3 import Vec3

HEADER = struct.Struct("<IB3x")  # u32 length, u8 flags, 3 reserved bytes, little-endian


class FlightForgeError(RuntimeError):
    pass


class Client:
    def __init__(self, host="127.0.0.1", port=8600, timeout=10.0):
        self.sock = socket.create_connection((host, port), timeout=timeout)
        self.sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        self.seq = itertools.count(1)

    def _recv_exact(self, n):
        buf = bytearray(n)
        view = memoryview(buf)
        got = 0
        while got < n:
            k = self.sock.recv_into(view[got:])
            if k == 0:
                raise ConnectionError("the simulator closed the connection")
            got += k
        return buf

    def call(self, body_type, build_body, robot_id=None, sensor_id=None, expect=None):
        b = flatbuffers.Builder(256)
        body = build_body(b)  # nested objects first: FlatBuffers builds bottom-up
        seq = next(self.seq)
        Request.RequestStart(b)
        Request.RequestAddSeq(b, seq)
        if robot_id is not None:
            Request.RequestAddRobotId(b, robot_id)
        if sensor_id is not None:
            Request.RequestAddSensorId(b, sensor_id)
        Request.RequestAddBodyType(b, body_type)
        Request.RequestAddBody(b, body)
        b.Finish(Request.RequestEnd(b))
        payload = b.Output()
        self.sock.sendall(HEADER.pack(len(payload), 0) + payload)

        length, _flags = HEADER.unpack(self._recv_exact(HEADER.size))
        frame = self._recv_exact(length)
        response = Response.Response.GetRootAs(frame, 0)
        if response.Seq() != seq:
            raise FlightForgeError(f"reply {response.Seq()} to request {seq}")
        if not response.Ok():
            raise FlightForgeError((response.Error() or b"").decode())
        if expect is None:
            return None
        if response.BodyType() != getattr(ResponseBody, expect.__name__):
            raise FlightForgeError(f"expected {expect.__name__}")
        table = response.Body()
        out = expect()
        out.Init(table.Bytes, table.Pos)
        return out


def empty(module, name):
    def build(b):
        getattr(module, name + "Start")(b)
        return getattr(module, name + "End")(b)
    return build


if __name__ == "__main__":
    sim = Client()

    info = sim.call(RequestBody.GetInfoRequest, empty(GetInfoRequest, "GetInfoRequest"),
                    expect=GetInfoResponse.GetInfoResponse)
    print("API", info.ApiMajor(), info.ApiMinor())

    def spawn(b):
        name = b.CreateString("x500")
        label = b.CreateString("uav1")
        SpawnRobotRequest.SpawnRobotRequestStart(b)
        SpawnRobotRequest.SpawnRobotRequestAddName(b, name)
        SpawnRobotRequest.SpawnRobotRequestAddLabel(b, label)
        # structs are written inline, while their table is open
        SpawnRobotRequest.SpawnRobotRequestAddPose(b, CreatePose(b, 0.0, 0.0, 2.0, 0.0, 0.0, 0.0, 1.0))
        return SpawnRobotRequest.SpawnRobotRequestEnd(b)

    robot = sim.call(RequestBody.SpawnRobotRequest, spawn, expect=SpawnRobotResponse.SpawnRobotResponse).RobotId()

    state = sim.call(RequestBody.GetStateRequest, empty(GetStateRequest, "GetStateRequest"), robot_id=robot,
                     expect=GetStateResponse.GetStateResponse)
    p = state.State().Base().Position(Vec3())
    print(f"robot {robot} at ({p.X():.2f}, {p.Y():.2f}, {p.Z():.2f}) m, t = {state.Stamp():.3f} s")
```

Points that trip up new clients:

- **Build bottom-up.** Strings, vectors and child tables must be created before the table that refers to them
  is started; structs (`Pose`, `Vec3`, `Quat`) are written inline while their table is open.
- **Set the orientation.** A `Pose` struct is fixed-size, so a zeroed one has `w = 0`. The server treats a
  zero quaternion as identity, but always write a unit quaternion. A *missing* `Pose` field means identity at
  the frame origin.
- **Optional ids.** Write `robot_id` and `sensor_id` only when you mean them (see [Envelope](#request)).
- **Configs are whole.** A `set_*_config` replaces every field; fields you leave out take their schema
  defaults, not the sensor's current values. Read the config, change it, write it back
  ([Sensor ops](./sensor-ops.md#configs-are-replaced-whole)).
- **Zero-copy bulk data.** Images, point clouds and event batches are vectors inside the reply; read them in
  place (Python: `...AsNumpy()`, C++: `->data()`), do not copy element by element.
- **Check the version first.** Call [`get_info`](./sim-ops.md#get_info) after connecting and refuse a
  different `api_major`; see [Versioning](./versioning.md).

For conventions of the values themselves (the ground frame, link frames, units, simulated time) see
[Frames and units](../guide/concepts/frames-and-units.md) and
[Time and lockstep](../guide/concepts/time-and-lockstep.md).
