---
title: Versioning and changelog
sidebar_position: 2
---

The wire API has a version `major.minor`, reported by the simulator and checked by clients. The current version is **1.3**. This page explains how to read it, which compatibility promises the schema keeps, and what changed in each minor since 1.0.

## Reading the version

[`get_info`](./sim-ops.md#get_info) (`GetInfoRequest`) answers `GetInfoResponse`:

| Field | Type | Meaning |
|---|---|---|
| `api_major` | `ushort` | incremented for a breaking change |
| `api_minor` | `ushort` | incremented when ops, fields or enum values are added |
| `schema` | `[ubyte]` | the compiled schema (`flightforge.bfbs`, a FlatBuffers binary schema) of the simulator that answers |

`get_info` needs no world, so it works while a level is loading. The frame header carries no version; call `get_info` once after connecting. The maintained clients do this on connect and refuse a simulator with a different major.

The embedded `schema` is the schema the simulator was built from, in the form FlatBuffers tooling reads (`flatc --binary`, reflection APIs, `flatc --schema` consumers). A client can use it to discover fields, tables and union members of a simulator newer than the client's own bindings, or to verify that its generated code matches. It is empty, with a warning in the simulator's log, if the file was not packaged with the plugin.

## Compatibility rules

Within one major version:

- **Union members are append-only.** `RequestBody` and `ResponseBody` never reorder, remove or insert members, so the tag of an op never changes. See the [tag tables](./protocol.md#union-tags).
- **Enum values are stable.** Values are only appended; ids that were retired stay unused (`SensorType` 3).
- **Fields are added in minors** (`clear` in 1.1, `animate` in 1.2). FlatBuffers readers ignore fields they do not know, and a writer that omits a new field gets its default.
- **A default can change in a minor**; such changes are listed in the changelog (`capture_rate` in 1.3). Write a field explicitly if your code depends on its value.
- **Error messages are not part of the contract**, with one exception: `has no sky system` ([Errors](./protocol.md#errors)).

What this means for a client built against minor N:

- Against a simulator of minor N or higher, every op the client knows works.
- Against a simulator of a lower minor, an op added later fails with `no handler for request body N` (see [Framing](./protocol.md#framing)), and later-added fields of older ops are ignored. A client that wants to degrade gracefully compares `api_minor` with the version that introduced the op, listed below.
- A different `api_major` is not supported: the schema may have changed incompatibly. Refuse it.

The version of the C++ and Python clients and of the ROS node is independent of the wire version; see [Clients](../clients/overview.md).

## Changelog

### 1.3

- **Cameras capture at 30 Hz of simulated time by default.** `capture_rate` of `RgbCameraConfig`, `StereoCameraConfig` and `FisheyeCameraConfig` defaults to `30` (it was `0`, a render on every tick). `0` still asks for every tick. It applies to every camera the rgb config addresses (depth and segmentation cameras too) and to device cameras. Set a rate explicitly if you relied on the old default. See [`capture_rate`](./sensor-ops.md#capture_rate).
- **A raster lidar reuses its last scan** for reads that arrive within one period (`frequency`) of it, less a quarter period or the fixed timestep. The reply keeps the original `stamp` and `sensor_pose`. A client reading at the lidar's rate always gets a fresh scan, and `frequency = 0` scans on every read. See [scan reuse](./sensor-ops.md#lidar-scan-reuse).
- A removed sensor's captures and body are destroyed with it, and the GPU is idle before teardown.
- The simulator accepts `-FlightForgeLaptop` (a low-cost preset) and `-FlightForgeMaxFps=N` (a held frame cap). See [Performance](../guide/performance.md).

### 1.2

- New op [`get_daytime`](./sim-ops.md#get_daytime) (`GetDaytimeRequest`, `GetDaytimeResponse`): the sky's clock (`hour`, `animated`, `sky`).
- `SetDaytimeRequest` gains the optional `animate` field: absent keeps the level's setting, `true` runs the sky's own day cycle at the level's day length.
- Weather and time of day work on every world: a world without a sky system falls back to the level's own lights, and a world where neither a sky actor nor a changeable light exists refuses with `has no sky system`. The day clock advances per simulated second and holds while the world is paused.

### 1.1

- New op [`get_surface_height`](./sim-ops.md#get_surface_height) (`GetSurfaceHeightRequest`, `GetSurfaceHeightResponse`): the height of the first surface below each of up to 100 000 points, in one request.
- `GetCollisionRequest` gains `clear`: reading with `clear = true` resets the collision flag, so the next read reports only later collisions.

### 1.0

The first release of the FlatBuffers wire API; it replaces the 0.x protocol completely. See [Migrating from 0.x](../guide/migrating-from-0x.md).

- One TCP port (default 8600) and one connection for the whole simulator, replacing the game-mode port and one port per drone. Robots and sensors are addressed by `robot_id` and `sensor_id` in the request envelope.
- FlatBuffers messages in 8-byte-framed frames, with a `seq` echoed in every reply, replacing cereal serialisation. See [Wire protocol](./protocol.md).
- One ground frame, metres and quaternions for everything; the Unreal frame and centimetres remain only in `get_world_origin`.
- Robots instead of drones: `RobotState` (base pose, joint values, velocities), `get_description`, `set_states`, `set_trajectory`, labels at spawn.
- Sensors: `LIDAR_LIVOX` is no longer a sensor type (Livox is `LidarConfig.livox`); one `get_lidar_scan` with optional intensity and label channels replaces the three lidar reads; a rangefinder reports metres and `NaN` instead of centimetres and -1; `get_depth_camera_data` returns `MONO16` millimetres; images carry their pixel format and compression.
- `get_info` returns the version and the compiled schema, replacing the per-op hash catalogue.
- Camera frames are stamped with the simulated time of the render that drew them; the rangefinder does not hit its own robot; a robot spawned on the floor rests on it instead of inside it.
- `spawn_objects_from_yaml` is all or nothing: if any entry cannot be placed, nothing is spawned and the error names the entries.
- Every wait on the game thread is bounded (see [Timeouts](./protocol.md#timeouts)); the instruction queues are safe for any number of connections.
- Simulator command line: `-FlightForgePort`, `-FlightForgeBindAddress`; `-FlightForgeDroneStartPort` is ignored.

## Op index by version

| Added in | Ops |
|---|---|
| 1.0 | every op listed on [Simulator ops](./sim-ops.md), [Robot ops](./robot-ops.md) and [Sensor ops](./sensor-ops.md) except the ones below |
| 1.1 | `get_surface_height`; `clear` in `get_collision` |
| 1.2 | `get_daytime`; `animate` in `set_daytime` |
| 1.3 | none (behaviour changes only) |
