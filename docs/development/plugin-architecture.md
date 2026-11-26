---
title: Plugin architecture
sidebar_position: 4
---

This page describes how the plugin's code is organised and how a request travels from a client socket to an Unreal object and back. Paths are relative to `FlightForgePlugin/Source/`.

## Module graph

```mermaid
flowchart TD
  Core["FlightForgeCore"]
  Shaders["FlightForgeShaders<br/>(PostConfigInit)"]
  Ser["MessageSerialization"]
  Plug["FlightForgePlugin"]
  YAML["UnrealYAML plugin"]
  GLTF["glTFRuntime plugin"]
  Renderer["engine Renderer<br/>(private headers)"]
  FB["ThirdParty/include/flatbuffers"]

  Core -->|public| Shaders
  Core -->|public| GLTF
  Core -->|private| Ser
  Core -->|private| YAML
  Core -->|private| Renderer
  Shaders -->|private| Renderer
  Ser --> FB
  Plug -->|private| Ser
```

`FlightForgeCore` also depends on engine modules such as `Sockets`, `Networking`, `Landscape`, `Chaos`, `Slate` and `ImageWrapper`, and on `UnrealEd` in editor builds only (for the hit-proxy segmentation ground truth). `FlightForgeShaders` adds the engine's `Renderer/Private` and `Renderer/Internal` directories to its include path. That is what lets the segmentation pass reach `FViewInfo` and the Nanite raster code.

## Who owns what at runtime

```mermaid
flowchart LR
  GI["UFlightForgeGameInstance"] -->|owns| S["FSimServer<br/>one port, default 8600"]
  GM["AFlightForgeGameModeBase<br/>(one per loaded world)"] -->|AttachGameMode at BeginPlay| S
  GM -->|spawns, RegisterRobot| P["ARobotPawn<br/>(robot_id)"]
  P -->|owns| SN["USensor components<br/>(sensor_id)"]
  P -->|ReleaseRobot at EndPlay| S
```

- **`UFlightForgeGameInstance`** (`FlightForgeGameInstance.h`) creates the `FSimServer` in `Init()` and stops it in `Shutdown()`. The game instance outlives level changes, so the listening socket survives `switch_world`. It also applies `-FlightForgeLaptop` and `-FlightForgeMaxFps`.
- **`AFlightForgeGameModeBase`** (`FlightForgeGameModeBase.h`, header-only) attaches itself to the server at `BeginPlay` and detaches at `EndPlay`. It computes the ground origin from the `UAV` `PlayerStart`, keeps a pool of hidden pre-spawned pawns for fast `spawn_robot`, owns the clock controls (lockstep, step, fixed timestep), the object spawner, the object library and the world queries.
- **`ARobotPawn`** (`RobotPawn.h`) is one robot. The game mode assigns its `RobotId` from `FSimServer::AllocateRobotId()` and registers it with the server. It holds its sensors in `Sensors`, a map from sensor id to `USensor`.

## SimServer

`FSimServer` (`FlightForgeCore/Server/`) serves the whole wire on one port.

| File | Contents |
|---|---|
| `SimServer.h`, `SimServer.cpp` | Transport (accept loop, a thread per connection, framing), `Handle()` (verify and dispatch), leases on the game mode and robots, the dispatch table |
| `SimServerSim.cpp` | Simulator-level handlers: connection, time, world, scene and world queries. Also the API version (`ApiMajor`, `ApiMinor`). |
| `SimServerRobots.cpp` | Robot, sensor and device handlers, and `SensorOp` |
| `SimServerInternal.h` | `RunOnGameThread`, `PostToGameThread`, `WireName`, included by the handler files |
| `WireReply.h` | `FWireReply`, the reply under construction |

### Transport

- `Start()` opens a reusable listening socket on `-FlightForgeBindAddress` (default `127.0.0.1`) and `-FlightForgePort` (default 8600), and starts `AcceptLoop()` on its own `std::thread`.
- Each accepted connection gets an `FConnection` and its own thread running `ServeConnection()`: a blocking loop of receive one frame, `Handle()`, send one frame. A connection's socket is written only by its own thread.
- A frame is an 8-byte header (`u32` little-endian length, then a flags byte and three reserved bytes, all zero) followed by one FlatBuffer. A frame over `MaxRequestBytes` (256 MiB) closes the connection. Non-zero flags get an error reply.
- `Stop(Pump)` stops accepting, closes every connection and joins the threads, running `Pump` while it waits.

The full framing is specified in [Protocol](../api/protocol.md).

### Dispatch

`Handle()` runs `flatbuffers::Verifier` on every request (max depth 64), reads `Request.body_type()` and calls the member function registered for that `RequestBody` member. `Handlers()` builds the table once, as a `std::array` indexed by the union's type id:

```cpp
Add(B::GetSurfaceHeightRequest, &FSimServer::GetSurfaceHeight);
```

All sensor config and data requests map to one handler, `SensorOp`, which resolves the sensor and calls its virtual `GetConfig`, `SetConfig` or `GetData`. An unregistered body type gets the error reply `no handler for request body N`. The `FlightForge.Api.Handlers` automation test fails if any `RequestBody` member lacks a handler.

A handler has the signature `void (const flightforge::wire::Request&, FWireReply&)`. It reads its body with `Request.body_as_XRequest()` and answers through the `FWireReply`:

- `Reply.Set(ffw::CreateXResponse(Reply.Builder, ...))` sets the response body;
- `Reply.Fail(message)` sets `ok = false` and `error`;
- `Reply.CopyVector()` and `Reply.CopyStructs()` write bulk arrays with one copy (`CreateUninitializedVector`), and `Reply.String()` converts an `FString`.

Exceptions thrown by a handler become an error reply naming the op. After the handler returns, `FinishReply()` wraps the body in a `Response` carrying the request's `seq`.

### Leases and locks

Handlers never hold a raw pointer that the game thread could destroy under them:

- **`LeaseGameMode(Reply)`** returns an `FGameModeLease`, or fails the reply with `no world is loaded`. While any lease is alive, `DetachGameMode` (called from the game mode's `EndPlay`) waits, pumping the game mode's instruction queue so the waiting handlers can finish.
- **`LeaseRobot(Request, Reply)`** does the same for the robot named by `Request.robot_id`, through an `FRobotSync` shared with the pawn. `remove_robot` and the pawn's `EndPlay` mark the robot closing (so it takes no new requests) and wait out the ones in flight.
- **`WorldMutex`** serialises the world-mutating ops: spawn, remove, world switch, scene edits and clock control. Read-only ops take no lock, so `get_time` doesn't wait behind a spawn.
- **`FRobotSync::StateMutex`** guards a robot's state and adding or removing sensors.
- **`FSensorSlot::RequestMutex`** serialises requests to one sensor. Two clients reading the same camera take turns, while different sensors run concurrently. The slot outlives the sensor, so a request queued behind a `remove_sensor` sees `bRemoved` and fails cleanly.

## Game-thread execution

Server handlers run on connection threads. Anything that touches a `UObject` (actors, components, render targets, physics state) must run on the game thread. The plugin does this with instruction queues (`FlightForgeCore/Instruction.h`):

- `FInstruction<T>` wraps a `std::function<void(T&)>` and an atomic `Finished` flag.
- `TInstructionQueue<T>` is a multi-producer, single-consumer `TQueue` of shared instruction pointers. Every connection thread may enqueue, and only the owner's game thread dequeues.
- Owners: `AFlightForgeGameModeBase`, `ARobotPawn`, and each camera class (`URgbCamera`, `UDepthCamera`, `UStereoCamera`, `UFisheyeCamera`, `UEventCamera`, `USegIdCamera`).
- The owners drain their queues every tick: the game mode in `Tick()` via `PumpInstructions()`, the pawn in `DrainInstructions()` (which also drains every sensor's queue), each camera at the start of `TickComponent()`.

`SimServerInternal.h` gives handlers two helpers:

```cpp
// enqueue and block until the game thread has run it
RunOnGameThread(*GameMode.GameMode, [&](AFlightForgeGameModeBase& Mode) { /* game thread */ });

// enqueue and return immediately
PostToGameThread(*Robot.Pawn, [](ARobotPawn& Pawn) { /* game thread */ });
```

Sensors use `RunOnSensorQueue(Sensor, ...)` from `Sensors/SensorWire.h` in the same way.

```mermaid
sequenceDiagram
  participant C as Client
  participant T as Connection thread
  participant Q as InstructionQueue
  participant G as Game thread (Tick)
  C->>T: frame (Request)
  T->>T: Verify, Handlers()[body_type]
  T->>T: LeaseGameMode / LeaseRobot
  T->>Q: Enqueue(FInstruction)
  T->>T: Instruction->Wait()
  G->>Q: Dequeue
  G->>G: Instruction->Run(owner)
  G-->>T: Finished = true
  T->>T: Reply.Set(...), FinishReply(seq)
  T->>C: frame (Response)
```

`FInstruction::Wait()` gives up after 30 s (`TimeoutSeconds`) if the game thread hasn't started the instruction. It then claims the instruction so that it never runs, which makes it safe for the lambda to capture the waiter's stack, and sets `GInstructionTimedOut`. `Handle()` turns that flag into the error `the game thread did not take it within 30 s`.

Some work deliberately runs on the connection thread instead: plain reads of values the game thread publishes (`get_time` reads the world clock), lidar and rangefinder traces, and waiting for a GPU readback. Only do this for state that is safe to read off the game thread.

## SimClock

`FFlightForgeSimClock` (`SimClock.h`) is three static atomics that the game mode writes and sensors read from any thread:

| Field | Meaning |
|---|---|
| `bLockstep` | The world advances only on `step`. |
| `FixedDt` | The fixed timestep in seconds, 0 for variable. |
| `AdaptiveMinDt` | The adaptive timestep's floor, 0 for none. |

The logic lives in the game mode. `SetLockstep()` pauses the world. `RequestStep(Ticks)` unpauses it for a tick budget, and `Tick()` counts the budget down, re-pauses, drains the sensors' in-flight frames and marks the step done. The `Step` handler polls `IsStepDone()` for up to 60 s. Cameras use `bLockstep` to decide whether a stream is still wanted between steps. See [Time and lockstep](../guide/concepts/time-and-lockstep.md).

## RobotPawn, links and joints

`ARobotPawn` is a pawn with a root static mesh (`RootMeshComponent`), propeller mesh components and a third-person camera. Its frame comes from a built-in drone frame (X500, T650, Agile, Robofly, with propeller transforms in `RobotPawn.h`) or an external `.glb` model with a propeller sidecar (`Utils/ExternalModelConfig.h`).

On the wire, the robot is described as links and joints (`get_description`, see [Robot description](../api/robot-description.md)):

- one link `base_link` for the root mesh;
- one `CONTINUOUS` joint about +z per propeller, named `prop_rl`, `prop_rr`, `prop_fl`, `prop_fr` for the frame's propellers, followed by an external model's own propellers (`PropellerLinkNames()`).

Joint velocities set through `set_state` become `PropellerSpeeds` (rad/s, counterclockwise about +z), which `Tick()` applies. Sensors attach to `base_link` only for now. `add_sensor` with another link or a named mount is refused.

All poses cross the wire through `FWireFrame` (`Utils/WireFrame.h`), the only place that converts between Unreal (left-handed, cm) and the right-handed ground frame in metres. See [Frames and units](../guide/concepts/frames-and-units.md).

## Sensors

```mermaid
classDiagram
  USceneComponent <|-- USensor
  USensor <|-- UCamera
  USensor <|-- ULidar
  USensor <|-- URangeFinder
  ULidar <|-- ULidarLivox
  UCamera <|-- URgbCamera
  UCamera <|-- UDepthCamera
  UCamera <|-- UStereoCamera
  UCamera <|-- UFisheyeCamera
  UCamera <|-- UEventCamera
  UCamera <|-- USegIdCamera
  class USensor {
    +GetData(Request, Reply)
    +GetConfig(Reply)
    +SetConfig(Request, Reply)
    +SetMount(OffsetCm, Rotation)
    +DrainInstructions()
    #SensorType SensorType
  }
```

- **`USensor`** (`Sensors/Sensor.h`) is the base: an id, a `SensorType`, the owning pawn, an optional visible housing (`UpdateSensorBody`) and the three wire entry points. The defaults fail the request.
- **`UCamera`** (`Sensors/Camera.h`) is the shared camera machinery: a `USceneCaptureComponent2D` and render target, capture modes (`CAPTURE_ALL_FRAMES`, `CAPTURE_ON_MOVEMENT`, `CAPTURE_ON_DEMAND`), the capture rate (30 Hz of simulated time by default), pinhole intrinsics and Brown-Conrady distortion, noise and rolling shutter, compression (JPEG, PNG, raw), and the GPU readback ring.
- **Lidar**: `ULidar` traces a raster or a Livox pattern. `ULidarLivox` only pins the Livox flag. On the wire, Livox is `LidarConfig.livox` on a `LIDAR`, not a separate type.
- **`URangeFinder`** is one trace along the mount's -Z.
- The sensor type enum (`SensorType` in `Sensor.h`) uses the same integer values as `flightforge.wire.SensorType`, except that 3 (`LIDAR_LIVOX`) exists only in the plugin. `ARobotPawn::AddSensor()` maps each value to its class.

**`FSensorWire`** (`Sensors/SensorWire.h`) holds the conversions between the plugin's config structs and the wire tables: mounts, intrinsics (shifting between Unreal's pixel-centre convention and OpenCV's), distortion, noise, rolling shutter, exposure, lens effects, encoding, the shared RGB config table (used by the RGB, depth and both segmentation cameras) and the `Image` table for frames.

## Devices

`Devices/SensorDeviceLibrary` is a registry of real sensor devices, such as `realsense_d435i`, `ouster_os0_32`, `livox_mid360`, `davis346` and `fisheye_220`. Each `FSensorDeviceSpec` lists the sensors it creates, their poses inside the housing, and a `Configure` callback that applies datasheet values. `add_device` instantiates one by name. Adding a device is one entry in `BuildRegistry()`. `DeviceMeshLibrary` imports the housing `.glb` files from `Content/Meshes/Sensors` once per session through glTFRuntime and shares them between robots. See [Devices](../guide/sensors/devices.md).

## SceneEdit

`SceneEdit/` is the in-game scene editor that ships in the packaged binary: `USceneEditor` (a `UWorldSubsystem`), the object browser `SObjectBrowser` and the placement gizmo `SSceneGizmo`, both runtime Slate. It has no editor-only dependencies. Tab opens the object library, a picked object follows the cursor until a click drops it, and placed objects can be moved, turned, removed and the edits undone. It places objects through the same `UWorldObjectSpawner` as the `spawn_objects_from_yaml` op. See [Scene editing](../guide/worlds/scene-editing.md).

## Segmentation

- `USegmentationTagger` (a `UWorldSubsystem`) assigns segmentation class ids from rules instead of per-mesh clicks. The rules come from `USegmentationTaggerSettings` (Project Settings, Plugins, FlightForge Segmentation) and from the class tree in `<Project>/Config/FlightForgeClasses.yaml`. It tags the whole world at `BeginPlay` and every actor spawned later, and it builds the per-camera instance lists for the id pass.
- `SegmentationAudit` writes the class coverage of a world to `Saved/FlightForge/classes_<map>.csv`. It is used by the `FlightForge.Segmentation.ClassCoverage` test.
- `SegmentationGroundTruth.cpp` is an editor-only tool that renders a per-actor mask through the hit-proxy pass, for validating the id pass. It isn't a wire-facing sensor.

## Utils

| File | Role |
|---|---|
| `WireFrame.h` | Unreal and ground-frame conversion of vectors, quaternions and poses |
| `AssetResolver` | Resolves an asset name to a cooked Blueprint, a cooked mesh, or an on-disk glTF imported at runtime, in that order |
| `ObjectLibrary` | The placeable-object catalogue: project assets plus runtime libraries (manifests or directories of `.glb`) |
| `WorldObjectSpawner`, `SpawnConfig` | Places objects from a spawn configuration, keeps handles for remove, move and export |
| `SpawningObjectManager` | A level actor that applies a spawn configuration from disk at `BeginPlay` |
| `SkyControl` | Time of day and weather through Ultra Dynamic Sky, SunSky, or the level's own lights (a `UWorldSubsystem`, game thread only) |
| `WorldMeshExtractor` | The world's static geometry as a triangle soup, for `get_world_mesh` |
| `DistanceFieldQuery` | Exact distance to the nearest collision surface, for `get_distance_batch` |
| `SurfaceHeightQuery` | Downward traces, for `get_surface_height`; with `robot_ids`, each point leaves out only its own robot |
| `WorldCatalog` | The maps under `/Game` that this build can open, scanned once, for `list_worlds` and for resolving the `level` of `switch_world` |
| `ExternalModelConfig` | Reads a user model's propeller sidecar |

Rendering helpers in the module: `UViewportMatch` puts the main viewport on a camera's pose, field of view and image size for [`get_viewport_image`](../api/sim-ops.md#get_viewport_image); `FViewportMode` implements `FlightForge.NoViewport`; `GpuWatchdog` exits the simulator when the render thread stops taking commands. Their variables are in [Console variables](./cvars.md).

`LivoxPattern` (in the module root) loads the Livox scan patterns from `Content/Lidar/*.ffpat` once per process.

## FlightForgeShaders

| Class | Role |
|---|---|
| `FReadbackViewExtension` (`ReadbackPass`) | Copies a scene capture's target into a readback slot inside the frame that renders it, so an on-demand request pays only for its own capture |
| `FCameraReadback` | One in-flight GPU readback: 8-bit, half-float or luminance pixels, with the stamp of the render that produced them |
| `FSegIdViewExtension` (`SegIdPass`) | The instance-id mesh pass: draws each primitive's id into an 8-bit target at `PrePostProcessPass`, depth-tested against scene depth, and resolves Nanite through the stencil fallback or, with the [engine patch](./engine-patch.md), the Nanite raster |
| `EventGen` | The event camera's GPU pixel model (`Shaders/EventGen.usf`) |
| `FLidarRayTraceViewExtension` (`LidarRayTrace`) | The GPU lidar backend: traces the rays against the scene's ray-tracing acceleration structure from inside a scene capture's frame |
| `LumenViewOrigins` | Keeps Lumen cards around every view that rendered recently and, on a patched engine, shares a robot's radiance cache; see [Console variables](./cvars.md#lumen) |
| `MultiViewRender` | Copies each tile of a multi-view atlas (a stereo or fisheye camera's views, or a robot's batched rgb cameras) to its own render target |

Shader sources live in `FlightForgePlugin/Shaders/` and are addressed as `/FlightForgePlugin/<file>.usf`.
