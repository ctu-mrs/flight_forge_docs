---
title: What is FlightForge
sidebar_position: 1
slug: /guide
---

FlightForge is a sensor simulator for aerial and ground robotics research, built on Unreal Engine 5.7 by the Multi-robot Systems group at the Czech Technical University in Prague. It renders photorealistic and procedurally generated worlds, places robots in them and returns what their sensors see: camera images, depth, segmentation, events, lidar scans and ranges.

![An x500 UAV hovering above sand dunes and palms in golden light.](/img/shots/hero.jpg)

*Third-person view of an x500 hovering over the lake in dead_spruce_forest at 17:15, CINEMATIC quality, shot by a second x500 with a 1600x900, 40 degree RGB camera about 13 m away.*

FlightForge does not simulate vehicle dynamics. Your code, a dynamics model (for example the MRS multirotor simulator or MuJoCo) or a recorded trajectory decides where each robot is; FlightForge places it there, checks for collisions and renders its sensors at that pose. This keeps the simulator usable with any controller, any vehicle model and any time base, including fully deterministic lockstep simulation.

The method and the original evaluation are described in the ICRA 2025 paper [FlightForge: Advancing UAV Research with Procedural Generation of High-Fidelity Simulation and Integrated Autonomy](https://arxiv.org/abs/2502.05038).

## Features

**Sensors** (see [Sensors overview](./sensors/overview.md))

- [RGB camera](./sensors/rgb-camera.md) with custom intrinsics, Brown-Conrady distortion, noise, rolling shutter, exposure and lens effects.
- [Depth camera](./sensors/depth-camera.md), uint16 millimetres.
- [Stereo camera](./sensors/stereo-camera.md) with a configurable baseline.
- [Fisheye camera](./sensors/fisheye-camera.md): equidistant, equisolid, stereographic and Kannala-Brandt lenses, up to 220° full image-circle field of view (fitted to the image's short side by default, or its diagonal with `full_frame = true`).
- [Event camera](./sensors/event-camera.md) with a per-pixel model running on the GPU.
- [Segmentation](./sensors/segmentation.md): per-pixel instance ids with a class id per pixel, plus a hierarchical class map.
- [Lidar](./sensors/lidar.md): raster (Ouster-style) and non-repetitive Livox scan patterns, with intensity, class and instance channels.
- [Rangefinder](./sensors/rangefinder.md).
- [Device presets](./sensors/devices.md) with datasheet parameters and housing meshes, such as `realsense_d435i`, `ouster_os1_64`, `livox_mid360` and `davis346`.

**Robots** use built-in quadrotor frames or external glTF models. The generic robot API describes the root link and propeller joints returned by `get_description`; in the current 1.x implementation, sensors attach to `base_link` only, and custom multi-link descriptions and named mounts are reserved wire fields rather than supported input. See [Robots](./concepts/robots.md) and the [robot description reference](../api/robot-description.md).

**Worlds** include forests, a valley, a warehouse, a cave, an airbase and race tracks, plus an [infinite procedural forest](./worlds/procedural-forest.md) with adjustable density and hilliness, [weather and time of day](./worlds/weather-and-daytime.md), and support for [Gaussian-splat scenes](./worlds/gaussian-splats.md). See [Built-in worlds](./worlds/built-in-worlds.md).

**Scene editing**: spawn, move and remove objects from YAML at runtime, load [object libraries](./worlds/object-library.md) of glTF models, and export the result so the same scene can be recreated exactly. See [Scene editing](./worlds/scene-editing.md).

**Ground truth queries**: the world's triangle mesh, exact distances to the nearest geometry and the surface height under any point. See [World queries](./worlds/world-queries.md).

**Time control**: time dilation, a fixed timestep and lockstep stepping in which every camera frame belongs to a known step. See [Time, lockstep and capture rates](./concepts/time-and-lockstep.md).

## How the pieces fit

The simulator is one process that listens on **one TCP port** (8600 by default). Every client, whether Python, C++ or the ROS 2 node, talks to it with the same request/response protocol: framed [FlatBuffers](https://flatbuffers.dev) messages defined by a single schema. Robots and sensors are addressed by small integer ids inside the messages, not by separate ports.

```mermaid
flowchart LR
  subgraph clients [Clients]
    py["Python package<br/>flightforge"]
    cpp["C++ library<br/>flight_forge_connector"]
    ros["ROS 2 node<br/>mrs_uav_flightforge_simulator"]
  end
  sim["FlightForge simulator<br/>(Unreal Engine 5.7)"]
  py -- "TCP :8600<br/>FlatBuffers" --> sim
  cpp -- "TCP :8600" --> sim
  ros -- "TCP :8600" --> sim
  ros -. "topics, TF, /clock" .-> mrs["MRS UAV System<br/>or your ROS 2 stack"]
```

Several clients can be connected at once; each connection is served by its own thread. See [Architecture](./concepts/architecture.md) for what happens inside the simulator.

All quantities on the wire use one convention: metres, seconds, radians per second and unit quaternions in a right-handed, z-up **ground frame**. Clients never convert units or handedness. See [Frames and units](./concepts/frames-and-units.md).

## The three repositories

| Repository | What it contains |
|---|---|
| [ctu-mrs/flight_forge](https://github.com/ctu-mrs/flight_forge) | The Unreal Engine plugin (`FlightForgePlugin`), the wire schema (`schema/*.fbs`), the engine patch script and tools. Needed only to [build the simulator from source](../development/build-from-source.md) or to [extend it](../development/overview.md). |
| [ctu-mrs/mrs_flight_forge_connector](https://github.com/ctu-mrs/mrs_flight_forge_connector) | The client libraries: a C++ library (`SimulatorClient`, `RobotClient`) and the pure-Python package `flightforge` with Gymnasium environments and a MuJoCo bridge. See [Clients overview](../clients/overview.md). |
| [ctu-mrs/mrs_uav_unreal_simulation](https://github.com/ctu-mrs/mrs_uav_unreal_simulation) | The ROS 2 package `mrs_uav_flightforge_simulator`, which runs the multirotor dynamics, publishes sensors as ROS topics and integrates with the [MRS UAV System](https://github.com/ctu-mrs/mrs_uav_system). See [ROS 2 client](../clients/ros/install.md). |

Most users only need a packaged simulator binary and one client. The packaged binary requires no Unreal Engine installation.

:::warning API 1.x release status
This site describes the API 1.x development branches. As of 2026-11-13, the public repositories do not publish their `v1.0` branches, a 1.x simulator package, or the `flightforge` Python package on PyPI. Source-install commands therefore require access to those development branches; the public V0.11 releases use the incompatible 0.x API. See [Run the simulator](./getting-started/run-the-simulator.md) and [Migrating from 0.x](./migrating-from-0x.md).
:::

## Where to go next

1. Check the [requirements](./getting-started/requirements.md).
2. [Run the simulator](./getting-started/run-the-simulator.md).
3. Fly a first robot from [Python](./getting-started/first-flight-python.md), [C++](./getting-started/first-flight-cpp.md) or [ROS 2](./getting-started/first-flight-ros.md).

Coming from an API 0.x release? Read [Migrating from 0.x](./migrating-from-0x.md).

## Citing FlightForge

If you use FlightForge in your research, please cite:

```bibtex
@inproceedings{capek2025flightforge,
  title     = {FlightForge: Advancing UAV Research with Procedural Generation of High-Fidelity Simulation and Integrated Autonomy},
  author    = {David \v{C}apek and Jan Hrn\v{c}\'{i}\v{r} and Tom\'{a}\v{s} B\'{a}\v{c}a and Jakub Jirkal and Vojt\v{e}ch Von\'{a}sek and Robert P\v{e}ni\v{c}ka and Martin Saska},
  year      = {2025},
  booktitle = {IEEE International Conference on Robotics and Automation (ICRA)},
}
```
