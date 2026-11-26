---
title: Repositories and layout
sidebar_position: 1
---

FlightForge is three repositories that move together. A change to the wire protocol touches all three, and a mismatched pair fails at connect time when the client checks the API major version (see [Versioning](../api/versioning.md)).

| Repository | What it is | Language |
|---|---|---|
| [`ctu-mrs/flight_forge`](https://github.com/ctu-mrs/flight_forge) | The Unreal Engine 5.7 plugins: the simulator itself, the wire schema and the tools that generate code from it | C++ (Unreal), FlatBuffers schema |
| [`ctu-mrs/mrs_flight_forge_connector`](https://github.com/ctu-mrs/mrs_flight_forge_connector) | The client library: a C++ library and a pure-Python package, both speaking the 1.x wire | C++20, Python 3.8+ |
| [`ctu-mrs/mrs_uav_unreal_simulation`](https://github.com/ctu-mrs/mrs_uav_unreal_simulation) | The ROS 2 node (`mrs_uav_flightforge_simulator`) that drives the MRS UAV System against the simulator, built on the C++ connector | C++20, ROS 2 |

The plugin repository does not contain a playable project. It is dropped into a host Unreal project that holds the worlds and is compiled there; see [Build from source](./build-from-source.md).

```mermaid
flowchart LR
  subgraph plugin["flight_forge (plugin repo)"]
    schema["schema/*.fbs"]
    gen["tools/generate_wire.sh"]
    plug["FlightForgePlugin/"]
  end
  subgraph conn["mrs_flight_forge_connector"]
    cpp["C++ library"]
    py["Python package"]
  end
  subgraph ros["mrs_uav_unreal_simulation"]
    node["ROS 2 node"]
  end
  schema --> gen
  gen -->|"Generated/*.h, flightforge.bfbs"| plug
  gen -->|"include/.../wire, python/flightforge/wire"| conn
  cpp -->|"vendored via gitman"| node
  node -->|"TCP, port 8600"| plug
  py -->|"TCP, port 8600"| plug
  cpp -->|"TCP, port 8600"| plug
```

## The plugin repository

```text
flight_forge/
├── FlightForgePlugin/          the simulator plugin
│   ├── FlightForgePlugin.uplugin
│   ├── Config/                 CoreRedirects, segmentation class tree
│   ├── Content/                blueprints, lidar patterns, sensor housings, example configs
│   ├── Shaders/                .usf files mapped to /FlightForgePlugin
│   └── Source/
│       ├── FlightForgeCore/
│       ├── FlightForgeShaders/
│       ├── MessageSerialization/
│       ├── FlightForgePlugin/
│       └── ThirdParty/include/flatbuffers/
├── UnrealYAML/                 vendored plugin, yaml-cpp for Unreal
├── UINav3Plugin_5.4/           vendored UI Navigation plugin
├── glTFRuntime/                symlink to .gitman/glTFRuntime, fetched by gitman
├── schema/                     the FlatBuffers wire schema
├── tools/                      code generation, engine patch, world sweeps
├── patches/                    patches applied to fetched dependencies
└── docs/wire-1.0-ops.md        every request and reply of the wire, with notes
```

### Modules

`FlightForgePlugin.uplugin` declares four runtime modules and enables three plugins it depends on: `ProceduralMeshComponent` (engine), `glTFRuntime` and `UnrealYAML`.

| Module | Loading phase | Owns |
|---|---|---|
| `FlightForgeCore` | `Default` | Everything the simulator does: the TCP server (`Server/`), the game instance and game mode, `ARobotPawn`, all sensors (`Sensors/`), device presets (`Devices/`), the in-game scene editor (`SceneEdit/`), segmentation tagging (`Segmentation/`), world queries, spawning and coordinate conversion (`Utils/`), the instruction queue (`Instruction.h`), the clock flags (`SimClock.h`) and the plugin's automation tests (`Tests/`). |
| `FlightForgeShaders` | `PostConfigInit` | Render-thread code: the instance-segmentation mesh pass (`SegIdPass`), the GPU readback scene-view extension (`ReadbackPass`, `CameraReadback`) and the event-camera compute pass (`EventGen`). It maps the plugin's `Shaders/` directory to the virtual path `/FlightForgePlugin`, which is why it has to load before the engine compiles global shaders. |
| `MessageSerialization` | `Default` | The generated FlatBuffers bindings in `Public/Generated/` and `FlightForgeWire.h`, the one header the rest of the plugin includes to get them. The wrapper hides Unreal's `check` and `verify` macros from the FlatBuffers headers. |
| `FlightForgePlugin` | `Default` | A thin module with a Blueprint helper (`UBlueprintUtils`, CSV export of gate poses). Nothing in the simulator depends on it. |

See [Plugin architecture](./plugin-architecture.md) for how the pieces of `FlightForgeCore` fit together.

### Vendored plugins

| Plugin | Status |
|---|---|
| `UnrealYAML` | Required. `FlightForgeCore` links it privately for spawn configurations, scene YAML, device sidecars and the segmentation class tree. Checked in. |
| `glTFRuntime` | Required. Loads robot models, sensor housings and object-library meshes from `.glb` files at runtime, including in a packaged build. Not checked in: `.gitman.yml` pins an upstream revision and its post-install script applies `patches/gltfruntime-ue57.patch` (missing includes under UE 5.7's strict include order). Run `gitman install` in the repository root to fetch it. |
| `UINav3Plugin_5.4` | Optional. The `UINavigation` plugin (the descriptor targets engine 5.7.0 despite the directory name), used by host-project menus. `FlightForgeCore` has no C++ dependency on it. |

### schema/

The wire protocol's single source of truth: `flightforge.fbs` includes `common.fbs`, `robot.fbs`, `sensors.fbs` and `sim.fbs` and defines the `Request` and `Response` tables and the `RequestBody` and `ResponseBody` unions. The generated C++ (plugin and connector) and Python (connector) bindings are committed; [Adding an op](./adding-an-op.md) shows how to regenerate them.

### tools/

| Script | Purpose |
|---|---|
| `setup_unreal_project.py` | Sets up an existing UE 5.7 host project: plugin symlinks/copies, optional C++ scaffolding, server/render configuration, segmentation classes and cook rules. Supports `--dry-run`, `--install-deps` and `--build`; see [Set up an Unreal project](../guide/getting-started/unreal-project-setup.md). |
| `generate_wire.sh` | Builds a pinned `flatc` (FlatBuffers 25.12.19) into `~/.cache/flightforge-flatc`, regenerates every binding from `schema/` and copies them into the plugin and the connector. With `FF_WIRE_CHECK=1` it only reports drift. |
| `apply_engine_patch.py` | Patches a UE 5.7 source engine: Renderer exports for the Nanite id pass, Lumen view origins, a shared radiance cache and `r.Vulkan.GPUTimeoutSeconds`; see [Engine patch](./engine-patch.md). |
| `audit_worlds.sh`, `audit_worlds.tsv` | Runs the `FlightForge.Segmentation` automation tests (`ClassCoverage`, `TraceDiff`) on every world of a host project, one headless launch per map, and prints one summary line each. The table holds per-world exclusions, game mode, rig pose and collision stand-ins; see [Testing](./testing.md). |
| `bench_cameras.py` | Camera render cost per camera type and rig: GPU, render- and game-thread ms per frame, achieved Hz and lockstep real-time factor; also raw snapshots for image comparisons and a per-pass GPU breakdown. |
| `look_compare.py` | Compares every colour camera view (rgb, both stereo eyes, the five fisheye faces) with the main viewport put on the same pose, field of view and size, per scalability level and world. |
| `lumen_share.py` | Lumen memory and camera warm-up with per-camera Lumen scenes against the shared one. |
| `sweep_sky.py`, `sweep_world_names.py` | Sweeps against a running simulator, run with `PYTHONPATH=<connector>/python`: weather and time of day on every world, and that every world `list_worlds` names (or the names you give) opens its level, is reported as current and takes a robot. |
| `plan_folder_pass.py` | Proposes, from the latest class-audit CSVs, how to sort `/Game/Assets` into the folders the segmentation class tree derives classes from. Moves nothing. |

### patches/

Patches applied to fetched dependencies. Today only `gltfruntime-ue57.patch`, applied by gitman.

## The connector repository

```text
mrs_flight_forge_connector/
├── include/
│   ├── flight_forge_connector/   connection.h, simulator_client.h, robot_client.h,
│   │                             data_types.h, wire_convert.h, wire/ (generated)
│   └── flatbuffers/              vendored FlatBuffers runtime (generated copy)
├── src/                          connection.cpp, simulator_client.cpp, robot_client.cpp
├── examples/cli/                 command-line tools (capture, debug, ground-truth extraction, profiling)
├── tests/                        ctest suites
├── python/
│   ├── flightforge/              client.py, transport.py, messages.py, gym_envs/, mujoco_bridge.py, wire/ (generated)
│   ├── tests/                    pytest suites
│   └── examples/
├── CMakeLists.txt  build.sh  lint.sh  format.sh
└── .gitman.yml                   fetches fpng
```

The C++ library is `flightforge::Connection`, `SimulatorClient` and `RobotClient`; the Python package is `flightforge.Simulator` and `flightforge.Robot`, pure Python on top of the `flatbuffers` package. See [Clients overview](../clients/overview.md).

For development, clone the connector inside the plugin repository as `mrs_flight_forge_connector/` (the path is in the plugin's `.gitignore`). `tools/generate_wire.sh` writes there by default (`FF_CONNECTOR_DIR` overrides it), and the connector's mirror tests only run when they find the plugin one directory up.

## The ROS 2 node repository

```text
mrs_uav_unreal_simulation/
├── src/
│   ├── flightforge_simulator.cpp    the node: spawns robots, steps dynamics, publishes sensors
│   ├── hw_api_plugin.cpp            the mrs_uav_hw_api plugin
│   ├── sensor_config.cpp  sensor_conversions.cpp  sensor_scheduler.cpp  ground.cpp
│   └── flight_forge_connector/      symlinks into .gitman/mrs_flight_forge_connector/src
├── include/
│   ├── mrs_uav_flightforge_simulator/
│   ├── flight_forge_connector  ->   .gitman/mrs_flight_forge_connector/include/flight_forge_connector
│   └── flatbuffers             ->   .gitman/mrs_flight_forge_connector/include/flatbuffers
├── config/   launch/   msg/   srv/   tmux/   test/
└── .gitman.yaml                     pins the connector revision the node builds against
```

The package name is `mrs_uav_flightforge_simulator`. It compiles the connector's sources into its own `MrsUavFlightforgeSimulator_FlightforgeConnector` library, so the connector revision pinned in `.gitman.yaml` decides which API the node speaks. See [ROS install](../clients/ros/install.md).
