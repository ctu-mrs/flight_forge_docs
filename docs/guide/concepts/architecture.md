---
title: Architecture
sidebar_position: 1
---

This page explains what runs where when a client talks to FlightForge, how requests reach the engine, and how robots, sensors and devices are addressed. It is enough to reason about latency, concurrency and failure modes; the byte-level protocol is in the [API reference](../../api/protocol.md), and the plugin's internals in [Plugin architecture](../../development/plugin-architecture.md).

## The simulator process

FlightForge is an Unreal Engine 5.7 application with the FlightForge plugin. Inside the process:

- The **game thread** runs the engine's tick: it moves robots, runs collision sweeps, updates sensors and enqueues rendering. Mutations and nontrivial Unreal-object work are queued here; explicitly supported lightweight reads are exceptions that can run on connection threads.
- The **render thread** and the GPU render the main viewport and every camera. Camera frames are copied back from the GPU without stalling the game thread and stamped with the simulated time of the render that drew them.
- The **SimServer** is a TCP server that lives as long as the process, across world switches. It owns the listening socket and one thread per client connection.

The simulator has no dynamics of its own. Robots are posed by clients; the simulator sweeps their collision shapes, renders their sensors and reports collisions.

## One port, framed FlatBuffers

The SimServer listens on one TCP port, 8600 by default (see [Run the simulator](../getting-started/run-the-simulator.md#command-line-flags)). Every message, in both directions, is a frame:

| Bytes | Content |
|---|---|
| 0 to 3 | body length in bytes, unsigned 32-bit little-endian |
| 4 | flags, must be 0 |
| 5 to 7 | reserved, must be 0 |
| 8 onward | one FlatBuffer: a `Request` from the client, a `Response` from the simulator |

The schema, `schema/flightforge.fbs` in the plugin repository, is the single source of truth: the plugin, the C++ client and the Python client are all generated from it. A `Request` carries a sequence number `seq`, optional `robot_id` and `sensor_id`, and a `body` that is one member of the `RequestBody` union, one table per operation. The `Response` echoes `seq`, sets `ok`, carries an `error` string when `ok` is false, and a `body` from the `ResponseBody` union (`NONE` for operations that return nothing).

Bulk data (images, point clouds, event batches) travels as byte or struct vectors inside the response, written once from the sensor's buffer. The Python client reads them as numpy views without copying.

Every request gets exactly one response, in order, on the connection that sent it. The simulator verifies each request before routing it; a malformed frame gets a failed response ("the frame does not hold a valid flightforge.wire.Request"), and a frame whose length exceeds 256 MiB closes the connection.

See [Protocol](../../api/protocol.md) for the full framing rules and [Schema types](../../api/schema-types.md) for the shared types.

## Connection threads and the game thread

```mermaid
sequenceDiagram
  participant C as Client
  participant T as Connection thread
  participant Q as Instruction queue
  participant G as Game thread
  participant R as Render thread / GPU
  C->>T: frame: Request (seq, robot_id, sensor_id, body)
  T->>T: verify, route to handler
  alt read that needs no Unreal object
    T-->>C: frame: Response
  else touches the world
    T->>Q: enqueue instruction
    G->>Q: drain at the next tick
    G->>G: run it (spawn, move, sweep, configure)
    G-->>T: done
    T-->>C: frame: Response
  end
  Note over G,R: cameras render on the render thread,<br/>a sensor read waits for its frame's GPU readback
```

Each connection has its own thread that receives a request, runs the handler and sends the reply. Mutating or nontrivial Unreal-object work is wrapped in an instruction, put on the owner's queue (the game mode's for world operations, the robot's for robot and sensor operations) and run by the game thread at its next tick. The connection thread waits for it. Deliberately supported reads such as world time and `get_state` (actor transforms and propeller angles) are read directly on connection threads instead.

Consequences worth knowing:

- **Latency follows the frame rate.** An operation that needs the game thread waits for the next tick, so its round trip is at least part of a frame: a fraction of a millisecond at hundreds of frames per second, tens of milliseconds in a heavy world. Simple reads such as `ping`, `get_time` and a robot's state answer without waiting (a state read takes about 0.03 ms).
- **Connections have independent network threads, but not independent game threads.** A slow request does not stall unrelated socket threads, so `ping` and `get_time` can still answer. However, work such as a large world-mesh export, spawn or scene edit runs on and blocks the game thread, delaying ticks, camera captures and other requests queued there. Several connections can read different sensors concurrently where the sensor implementation permits it.
- **One connection is sequential.** Requests on one connection are answered one at a time. To read sensors in parallel, open more connections: in Python pass `own_connection=True` to `spawn_robot` or `Robot`; in C++ give a `RobotClient` its own `Connection`.
- **Locks.** Requests to the same sensor take turns; requests to different sensors run concurrently. State changes of one robot are serialised. Operations that change the world (spawning, removing, switching worlds, scene edits, lockstep and `step`) take one shared lock; read-only operations take none.
- **Timeouts.** If the game thread does not run an instruction within 30 s (the world is loading, or the engine is stuck), the request fails with "the game thread did not take it within 30 s", and the instruction is discarded rather than run later. A `step` that does not finish within 60 s fails as well.
- **Removal is safe.** Removing a robot, switching the world or shutting down waits for requests already in flight on that robot to finish; new requests to it fail.

## Addressing: robots, sensors and devices

Operations fall into three groups by what they address. The full list is in [Simulator ops](../../api/sim-ops.md), [Robot ops](../../api/robot-ops.md) and [Sensor ops](../../api/sensor-ops.md).

| Group | `robot_id` | `sensor_id` | Examples |
|---|---|---|---|
| Simulator | absent | absent | `GetInfo`, `GetTime`, `SwitchWorld`, `SpawnRobot`, `Step`, scene and world queries |
| Robot | required | absent | `GetState`, `SetState`, `AddSensor`, `AddDevice`, `GetCollision`, `RemoveRobot` |
| Sensor | required | optional | `GetRgbCameraData`, `SetLidarConfig`, `GetCameraInfo`, `RemoveSensor` |

**Robots.** `SpawnRobot` returns a `robot_id`, a small integer. Ids count up from 0 for the lifetime of the simulator process and are not reused. `ListRobots` returns each robot's id, description name, kind and the `label` you gave it at spawn (for example `uav1`). A world switch removes all robots.

**Sensors.** Each robot numbers its sensors from 0. `AddSensor` takes a sensor type and a pose relative to a link, plus reserved `link` and `mount` fields, and returns the `sensor_id`. In the current implementation every sensor must attach to `base_link` and no robot declares named mounts; other links and mount names are rejected. A sensor request without `sensor_id` addresses the robot's **default sensor** of the operation's type: the first one of that type, or, if the robot has none, a new one with default settings created on the spot. That is why reading an RGB image from a freshly spawned robot works.

**Devices.** A device is a preset of one or more sensors modelled on a real product, such as `realsense_d435i` (a stereo pair and an RGB camera) or `livox_mid360` (a lidar), with datasheet parameters and an optional housing mesh. `AddDevice` creates its sensors on the robot and returns their ids and types in creation order; from then on they are ordinary sensors. See [Devices](../sensors/devices.md).

```mermaid
flowchart TB
  sim["Simulator<br/>(one per process, one port)"]
  sim --> r0["robot_id 0<br/>label uav1, x500"]
  sim --> r1["robot_id 1<br/>label uav2"]
  r0 --> s0["sensor_id 0<br/>RGB_CAMERA on base_link"]
  r0 --> s1["sensor_id 1<br/>LIDAR on base_link"]
  r0 --> d["device realsense_d435i"]
  d --> s2["sensor_id 2<br/>STEREO_CAMERA"]
  d --> s3["sensor_id 3<br/>RGB_CAMERA"]
```

## Clients

The [Python](../../clients/python/install.md) and [C++](../../clients/cpp/build.md) clients wrap the protocol in a `Simulator`/`SimulatorClient` object for simulator operations and a `Robot`/`RobotClient` object per robot. Both reconnect on the next request after a connection drops, and match replies to requests by `seq`, discarding a late reply to a request that already timed out on the client side.

The [ROS 2 node](../../clients/ros/install.md) is itself a client: it runs the multirotor dynamics, sends every UAV's pose, reads every sensor through the same port and publishes the results as ROS messages.

## Versioning

`GetInfo` returns the API version (`api_major`, `api_minor`) and the compiled schema. A client works with any simulator of the same major version; a newer minor only adds operations and fields. The current version is **1.10**. See [Versioning](../../api/versioning.md).
