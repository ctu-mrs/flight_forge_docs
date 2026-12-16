---
title: Choosing a client
sidebar_position: 1
---

FlightForge is driven entirely over one TCP port (8600 by default). Every request and reply is a
[FlatBuffers](https://flatbuffers.dev) message defined by the simulator's schema, so any language with a
FlatBuffers runtime can talk to it. Three clients are maintained:

| Client | What it is | Pick it when |
|---|---|---|
| **Python** (`flightforge`) | Pure-Python package; needs only `numpy` and `flatbuffers`. Ships Gymnasium environments and a MuJoCo bridge. | Scripting experiments, dataset generation, reinforcement learning, notebooks, your own dynamics in MuJoCo. |
| **C++** (`flight_forge_connector`) | C++20 library: `flightforge::SimulatorClient` and `flightforge::RobotClient`, no dependencies beyond the bundled FlatBuffers headers. | Embedding the simulator in a C++ autonomy stack or a custom simulator loop, low per-call overhead. |
| **ROS 2** (`mrs_uav_flightforge_simulator`) | A ROS 2 node built on the C++ library. Runs multirotor dynamics, publishes `/clock`, sensors as standard ROS messages and TF, and plugs into the [MRS UAV System](https://github.com/ctu-mrs/mrs_uav_system) as its hardware API. | Flying UAVs with the MRS UAV System, or any ROS 2 pipeline that wants images, point clouds and odometry on topics. |

The Python and C++ clients are libraries: you decide what moves, when time advances and which sensors to read.
The ROS 2 node is an application: it owns the clock, integrates the UAV dynamics itself and only uses FlightForge
to render and sense.

## How they relate

```mermaid
flowchart LR
  subgraph Simulator["FlightForge (Unreal Engine)"]
    S[TCP server, port 8600]
  end
  PY[Python flightforge] -- FlatBuffers over TCP --> S
  CPP[C++ flight_forge_connector] -- FlatBuffers over TCP --> S
  ROS[ROS 2 node mrs_uav_flightforge_simulator] -->|links| CPP
  MRS[MRS UAV System] <-->|hw_api plugin, topics| ROS
```

All three speak the same wire (see [Protocol](../api/protocol.md)): an 8-byte little-endian frame header
followed by a `Request` or `Response` table. A request names its robot with `robot_id` and its sensor with
`sensor_id`; replies are matched to requests by a sequence number. The simulator serves every connection on its
own thread, so several clients, or one client with several connections, can run side by side against one
simulator.

Python checks the API major while constructing `Simulator` and raises on a mismatch. C++ exposes `GetInfo()` and `SimulatorClient::kApiMajor`, but the application must compare them itself, as the quickstarts and `debug_game_mode_cli` demonstrate. The ROS node checks the major at startup. The current clients speak API 1.10 (see [Versioning](../api/versioning.md)).

## Conventions shared by every client

- **One frame, the ground frame**: right-handed, x forward, y left, z up, origin on the floor under the level's
  `UAV` PlayerStart. See [Frames and units](../guide/concepts/frames-and-units.md).
- **Units**: metres, seconds of simulated time, radians and rad/s. Camera field-of-view angles stay in degrees.
- **Quaternions** are unit quaternions in `(x, y, z, w)` order, body to parent.
- **Depth images** are `uint16` millimetres; 0 means invalid or too close, 65535 clamped.
- **Stamps** are simulated seconds since the level began.

The ROS 2 node keeps the same frame and units on its topics; its spawn positions and scene files use the ground
frame, and sensor mounts are given relative to `<uav>/fcu`.

## Feature parity

| Feature | Python | C++ | ROS 2 node |
|---|---|---|---|
| Spawn, list, remove robots | yes | yes | spawns the UAVs in `uav_names` |
| Spawn from an inline description YAML | field exists, but the current simulator rejects it | no | no |
| Get and set state, async pose streams | yes | yes | streams each UAV's pose |
| Joint positions and velocities | velocity supported; position field rejected by the current simulator | velocities via `SetJointVelocities`, both fields via `SetState`; position rejected by the simulator | no |
| Per-link poses in a state | `RobotState.link_poses` exists, but is rejected by the current simulator | field rejected by the current simulator | no |
| Many robots in one message (`SetStates`) | yes | yes | used with more than one UAV |
| Trajectories (`SetTrajectory`) | yes | yes | no |
| Collisions | yes | yes | crash detection; a crashed UAV falls to the ground and stays there |
| Sensors and devices (add, list, remove) | yes | yes | from config |
| All sensor data and configs | yes | yes | published as topics |
| Time dilation, fixed timestep, lockstep `Step` | yes | yes | `time_model` |
| Weather, daytime, graphics, worlds (`list_worlds`, `switch_world`) | yes | yes | from config at start-up |
| Main viewport image (`viewport_image`) | yes | yes | no |
| Scene editing and object libraries | yes | yes | `scene_files`, `libraries` at start-up |
| World mesh, distance and surface-height queries | yes | yes | surface height for the ground |
| Gymnasium environments | yes | no | no |
| MuJoCo bridge | yes | no | no |
| Multirotor dynamics | bring your own | bring your own | built in (MRS multirotor model) |

The Python package and generated C++ types expose the whole 1.x schema, so the presence of a method or field does not imply that the current simulator implements it. In particular, custom inline descriptions, named mounts, non-base links, `joint_positions` and `link_poses` are reserved but rejected server-side. See [Robots](../guide/concepts/robots.md) and [Mutual visibility](../guide/concepts/robots.md#mutual-visibility) for implementation limits.

## Where to go next

- Python: [Install](python/install.md), then [Simulator](python/simulator.md) and [Robots](python/robots.md).
- C++: [Build and link](cpp/build.md), then [SimulatorClient](cpp/simulator-client.md).
- ROS 2: [Install](ros/install.md), then [Launch and sessions](ros/launch.md).
- The exact messages behind every call: [Simulation ops](../api/sim-ops.md), [Robot ops](../api/robot-ops.md),
  [Sensor ops](../api/sensor-ops.md).
