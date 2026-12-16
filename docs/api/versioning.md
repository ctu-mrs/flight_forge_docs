---
title: Versioning and changelog
sidebar_position: 2
---

The wire API has a version `major.minor`, reported by the simulator and checked by clients. The current version is **1.10**. This page explains how to read it, which compatibility promises the schema keeps, and what changed in each minor since 1.0.

## Reading the version

[`get_info`](./sim-ops.md#get_info) (`GetInfoRequest`) answers `GetInfoResponse`:

| Field | Type | Meaning |
|---|---|---|
| `api_major` | `ushort` | incremented for a breaking change |
| `api_minor` | `ushort` | incremented when ops, fields or enum values are added |
| `schema` | `[ubyte]` | the compiled schema (`flightforge.bfbs`, a FlatBuffers binary schema) of the simulator that answers |

`get_info` needs no world, so it works while a level is loading. The frame header carries no version; call `get_info` once after connecting. Python does this in the `Simulator` constructor and raises on a different major. C++ exposes `GetInfo()` and `SimulatorClient::kApiMajor` but does not check automatically; applications must compare them. The ROS node checks at startup and exits on a major mismatch.

The embedded `schema` is the schema the simulator was built from, in the form FlatBuffers tooling reads (`flatc --binary`, reflection APIs, `flatc --schema` consumers). A client can use it to discover fields, tables and union members of a simulator newer than the client's own bindings, or to verify that its generated code matches. It is empty, with a warning in the simulator's log, if the file was not packaged with the plugin.

## Compatibility rules

Within one major version:

- **Union members are append-only.** `RequestBody` and `ResponseBody` never reorder, remove or insert members, so the tag of an op never changes. An op that is removed keeps its slot as a `Retired...` table, which the simulator refuses (1.5). See the [tag tables](./protocol.md#union-tags).
- **Enum values are stable.** Values are only appended; ids that were retired stay unused (`SensorType` 3 and 4).
- **Fields are added in minors** (`clear` in 1.1, `animate` in 1.2, `backend` in 1.4, `robot_ids` in 1.8, `environment` in 1.9, `propeller_color` in 1.10). FlatBuffers readers ignore fields they do not know, and a writer that omits a new field gets its default.
- **A default can change in a minor**; such changes are listed in the changelog (`capture_rate` in 1.3, the lens effect fields in 1.6, the lidar environment effects in 1.9). Write a field explicitly if your code depends on its value.
- **Error messages are not part of the contract**, with one exception: `has no sky system` ([Errors](./protocol.md#errors)).

What this means for a client built against minor N:

- Against a simulator of minor N or higher, every op the client knows works.
- Against a simulator of a lower minor, an op added later fails with `no handler for request body N` (see [Framing](./protocol.md#framing)), and later-added fields of older ops are ignored. A client that wants to degrade gracefully compares `api_minor` with the version that introduced the op, listed below.
- A different `api_major` is not supported: the schema may have changed incompatibly. Refuse it.

The version of the C++ and Python clients and of the ROS node is independent of the wire version; see [Clients](../clients/overview.md).

## Changelog

### 1.10

- New op [`set_propeller_color`](./robot-ops.md#set_propeller_color) (`SetPropellerColorRequest`, tag 71): linear RGB for every propeller of a robot. `SpawnRobotRequest` gains `propeller_color`. See [`spawn_robot`](./sim-ops.md#spawn_robot).
- **Propellers are now bright yellow by default** (linear 1.0, 0.6, 0.0) instead of black. They stand out against the ground but much less against a bright sky (see [`set_propeller_color`](./robot-ops.md#set_propeller_color)). Set a colour explicitly if your images depend on the old look. Segmentation ids are unchanged.

### 1.9

- `LidarConfig` gains `environment` (`LidarEnvironment`: `weather`, `sun`, `seed`, `visibility_m`, `clutter_scale`, `sun_scale`). Lidar returns respond to the sim's weather (extinction, particle returns, range jitter) and to the sun (background noise, glare, blinding, solar floaters), on both backends. **The effects are on by default, so scans in rain, snow, fog, dust or sunlight differ from 1.8**; clear weather without sun is unchanged. Weather returns are labelled 250 and solar floaters 251. See [Weather and sun](../guide/sensors/lidar.md#weather-and-sun) and [`set_lidar_config`](./sensor-ops.md#set_lidar_config).
- `GetDaytimeResponse` gains `weather`, the last `set_weather` (`SUNNY` until then). See [`get_daytime`](./sim-ops.md#get_daytime).

### 1.8

- `GetSurfaceHeightRequest` gains `robot_ids`: one robot id per point (`-1` for none). Each point's trace then leaves out only its own robot and counts every other robot as surface, overriding `ignore_robots`. An unknown id, or a count that does not match `points`, fails the request. See [`get_surface_height`](./sim-ops.md#get_surface_height).

### 1.7

- New op [`list_worlds`](./sim-ops.md#list_worlds) (`ListWorldsRequest`, `ListWorldsResponse`, `WorldInfo`): the maps this build can open, the current world and the one being loaded.
- [`switch_world`](./sim-ops.md#switch_world) answers `SwitchWorldResponse` (`package`, `removed_robots`) and **now replies once the new world ticks**, where it used to reply when the switch was queued. `level` takes a `list_worlds` name, a package path, or a short name that is unique ignoring case; anything else fails without leaving the current world. Robots do not survive a switch, and an op on a removed robot names the switch. The simulator gives up after 30 minutes. A client that polled `get_fps` after the reply can drop the poll; a client with a short socket timeout must raise it.

### 1.6

- New op [`get_viewport_image`](./sim-ops.md#get_viewport_image) (`GetViewportImageRequest`, `ViewportImageResponse`): the main viewport's next frame, optionally put first on a camera's pose, field of view and image size.
- `vignette_intensity`, `chromatic_aberration`, `bloom_intensity` and `lens_flare_intensity` of `CameraLensEffects` default to `-1`, and a negative value keeps the world's own, as the main viewport shows it. They were `0`. Write them explicitly if your images depend on the old values.
- Colour cameras (rgb, stereo, fisheye) now render with the viewport's look: its post-process chain, Lumen and screen percentage, at every scalability level.

### 1.5

- **The legacy stencil segmentation camera is removed.** `RGB_SEG_CAMERA` (`SensorType` 4) is retired and its id stays reserved. `GetRgbSegCameraDataRequest` and `RgbSegCameraDataResponse` keep their union slots (tags 61 and 41) as empty `RetiredGetRgbSegCameraDataRequest` and `RetiredRgbSegCameraDataResponse` tables; the simulator answers a request in the retired slot with `get_rgb_seg_camera_data was removed in API 1.5; use the instance segmentation camera`. The rgb config ops no longer address a segmentation camera. Use the instance segmentation camera; see [Segmentation](../guide/sensors/segmentation.md).

### 1.4

- New enum `LidarBackend` (`AUTO`, `CPU`, `GPU`) and field `LidarConfig.backend`; `LidarScanResponse.backend` reports the one that traced the scan. `GPU` traces the visible scene geometry on the GPU and needs hardware ray tracing; `AUTO` (the default) picks it when the renderer has it and the CPU otherwise. See [`LidarBackend`](./sensor-ops.md#lidar-backend).

### 1.3

- **Cameras capture at 30 Hz of simulated time by default.** `capture_rate` of `RgbCameraConfig`, `StereoCameraConfig` and `FisheyeCameraConfig` defaults to `30` (it was `0`, a render on every tick). `0` still asks for every tick. It applies to every camera the rgb config addresses (depth and segmentation cameras too) and to device cameras. Set a rate explicitly if you relied on the old default. See [`capture_rate`](./sensor-ops.md#capture_rate).
- **A raster lidar reuses its last scan** for reads that arrive within one period (`frequency`) of it, less a quarter period or the fixed timestep. The reply keeps the original `stamp` and `sensor_pose`. A client reading at the lidar's rate always gets a fresh scan, and `frequency = 0` scans on every read. See [scan reuse](./sensor-ops.md#lidar-scan-reuse).
- A removed sensor's captures and body are destroyed with it, and the GPU is idle before teardown.
- The simulator accepts `-FlightForgeLaptop` (a low-cost preset) and `-FlightForgeMaxFps=N` (a held frame cap). See [Performance](../guide/performance.md).

### 1.2

- New op [`get_daytime`](./sim-ops.md#get_daytime) (`GetDaytimeRequest`, `GetDaytimeResponse`): the sky's clock (`hour`, `animated`, `sky`).
- `SetDaytimeRequest` gains the optional `animate` field: absent keeps the level's setting, `true` runs the sky's own day cycle at the level's day length.
- Time-of-day support was extended across worlds: in the absence of Ultra Dynamic Sky or SunSky, `set_daytime` falls back to the level's own visible, non-static directional and sky lights; with none, daytime and `get_daytime` refuse with `has no sky system`. **Weather has no lights fallback**: `set_weather` still requires an Ultra Dynamic Weather actor. The day clock advances per simulated second and holds while the world is paused.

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
| 1.4 | `backend` in `LidarConfig` and `LidarScanResponse` |
| 1.5 | `get_rgb_seg_camera_data` removed |
| 1.6 | `get_viewport_image` |
| 1.7 | `list_worlds`; `switch_world` answers `SwitchWorldResponse` |
| 1.8 | `robot_ids` in `get_surface_height` |
