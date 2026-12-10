---
title: Data types
sidebar_position: 4
---

Everything in `flight_forge_connector/data_types.h` lives in namespace `flightforge` and is already in the wire's
frame: the right-handed ground frame (x forward, y left, z up), metres, seconds of simulated time, radians.
Quaternions are unit quaternions in `(x, y, z, w)` order, body to parent. See
[Frames and units](../../guide/concepts/frames-and-units.md). The clients convert to and from the generated
`flightforge::wire::` FlatBuffers types for you; `wire_convert.h` holds those converters.

## Results

Simulator and robot request operations report failures with a `Status` or an `Expected<T>` rather than throwing. Lifecycle and accessor methods have ordinary return types: `Connect()` returns `bool`, `Disconnect()` and `SetStepTimeout()` return `void`, `SharedConnection()` returns a shared-pointer reference, and `RobotClient::Id()` returns `int`. See [Low-level transport and conversion](low-level.md) for the underlying API.

| Type | Members | Notes |
|---|---|---|
| `Status` | `bool ok`, `std::string error` | `explicit operator bool` is `ok`. `Status::Ok()` and `Status::Fail(message)` build one. |
| `Expected<T>` | derives from `Status`; `T value` | Holds a valid `value` only when `ok`. `*result` and `result->` access it. Converts implicitly from a `Status` (an error) or from a `T` (success). |

```cpp
const auto state = robot.GetState();
if (!state) {
  std::cerr << state.error << std::endl;
  return 1;
}
std::cout << state->stamp << " s" << std::endl;
```

## Geometry

| Type | Fields | Notes |
|---|---|---|
| `Vec3` | `double x, y, z` | m, or m/s, rad/s where used as a velocity. |
| `Quat` | `double x, y, z, w` (default identity) | Helpers: `Quat::FromRpy(roll, pitch, yaw)` (rad, applied yaw, then pitch, then roll about the parent's z, y, x), `Quat::FromYaw(yaw)`, `Yaw()`, `Rotate(Vec3)`, `Conjugate()`, `operator*` (Hamilton product). |
| `Pose` | `Vec3 position`, `Quat orientation` | `Pose::At(x, y, z, yaw = 0.0)` builds a level pose with a yaw in rad. |

## Robots

| Type | Fields | Notes |
|---|---|---|
| `RobotState` | `std::optional<Pose> base`, `std::vector<double> joint_positions`, `std::vector<double> joint_velocities`, `std::optional<Vec3> base_linear_velocity`, `std::optional<Vec3> base_angular_velocity` | An absent `base` leaves the base where it is. Joint values are rad or m in the order of `GetDescription`; velocities rad/s or m/s. Angular velocity is in the body frame, rad/s. |
| `StampedState` | `double stamp` (s, simulated), `RobotState state` | Returned by `RobotClient::GetState`. |
| `SetStateResult` | `int robot_id`, `Pose base`, `bool hit`, `Vec3 impact_point` | The pose the robot ended at; `hit` is true when a collision-checked move was stopped, at `impact_point`. |
| `TrajectorySample` | `double t` (s, simulated), `Pose base` | One sample of a trajectory for `SetTrajectory`. |
| `CollisionState` | `bool collided`, `Vec3 impact_point` | |
| `RobotInfo` | `int id`, `std::string name`, `wire::RobotKind kind`, `std::string label` | One entry of `ListRobots`. `name` is the robot description's name, `label` the one given at spawn. |

`wire::RobotKind` values: `GENERIC` (0), `MULTIROTOR` (1), `FIXED_WING` (2), `GROUND` (3), `SURFACE` (4),
`UNDERWATER` (5).

## Sensors

| Type | Fields | Notes |
|---|---|---|
| `SensorInfo` | `int id`, `wire::SensorType type`, `std::string link` | One entry of `ListSensors`; `link` is the robot link the sensor is mounted on. |
| `DeviceInfo` | `std::string name`, `std::string description` | One preset from `ListDevices`; see [Device presets](../../guide/sensors/devices.md). |
| `Image` | `double stamp`, `uint32_t width, height` (px), `wire::PixelFormat format`, `wire::Compression compression`, `std::vector<uint8_t> data` | `data` is the codec's output, or packed little-endian rows, top row first, in `format` when `compression` is `NONE`. The client does not decode JPEG or PNG. |
| `StereoImage` | `double stamp`, `Image left`, `Image right` | |
| `DepthImage` | `double stamp`, `uint32_t width, height`, `std::vector<uint16_t> mm` | Row-major millimetres. 0 is invalid or too close, 65535 is clamped. |
| `LidarScan` | `double stamp`, `Pose sensor_pose`, `uint32_t rows, cols`, `std::vector<std::array<float, 3>> points`, `std::vector<int32_t> intensity`, `std::vector<int32_t> class_id`, `std::vector<uint32_t> instance_id`, `wire::LidarBackend backend` | `sensor_pose` is the sensor in the ground frame at scan time. `points` are metres in the sensor frame, NaN where there was no return. `rows` and `cols` are 0 when the cloud is not organised. `intensity` is filled only with `with_intensity`, `class_id` and `instance_id` only with `with_labels`. `backend` is `CPU` or `GPU`, the one that traced the scan. |
| `RangefinderReading` | `double stamp`, `double range` | m, NaN for no return. |
| `CameraEvents` | `std::vector<uint32_t> xyp`, `std::vector<uint32_t> t_us`, `double base_stamp`, `double stamp`, `uint32_t dropped`, `uint32_t width, height` | Packed, time-sorted batch. `xyp` is `x` in bits 0-15, `y` in bits 16-30 and polarity in bit 31 (1 is brighter). `t_us` is microseconds after `base_stamp`. `stamp` is the time up to which the batch is complete; `dropped` counts events lost to the readout cap or a full buffer since the last drain. `size()`, `at(i)` and `unpack()` decode. |
| `CameraEvent` | `uint16_t x, y`, `int8_t polarity` (+1 brighter, -1 darker), `double stamp` | One decoded event. |

Sensor configurations and camera calibration are the generated `wire::...ConfigT` object-API structs
(`wire::RgbCameraConfigT`, `wire::LidarConfigT`, ...); their fields are listed under
[Sensor ops](../../api/sensor-ops.md) and the [schema types](../../api/schema-types.md).

`wire::SensorType` values: `RGB_CAMERA` (0), `LIDAR` (1), `RANGEFINDER` (2), `STEREO_CAMERA` (5), `EVENT_CAMERA` (6), `FISHEYE_CAMERA` (7), `INSTANCE_SEG_CAMERA` (8), `DEPTH_CAMERA` (9).

`wire::PixelFormat` values: `UNKNOWN` (0), `RGB8` (1), `RGBA8` (2), `BGR8` (3), `BGRA8` (4), `MONO8` (5),
`MONO16` (6). `wire::Compression` values: `NONE` (0), `JPEG` (1), `PNG` (2).

## Simulator

| Type | Fields | Notes |
|---|---|---|
| `ApiInfo` | `uint16_t major, minor`, `std::vector<uint8_t> schema` | `schema` is the simulator's compiled `flightforge.bfbs`. |
| `TimeInfo` | `double wall_time`, `double sim_time`, `double time_dilation` | Seconds; dilation 1 is real time. |
| `StepResult` | `double sim_time`, `uint64_t tick_count` | Returned by `Step`. |
| `DaytimeInfo` | `double hour`, `bool animated`, `std::string sky`, `wire::Weather weather` | `hour` is since midnight, NaN on a world lit by its own lights until `SetDaytime` is called. `sky` is `ultra_dynamic_sky`, `sun_sky` or `lights`. `animated` means the level advances the clock by itself, one per simulated second, and holds while paused. `weather` is the last `SetWeather`, `SUNNY` until then (API 1.9). |
| `WorldInfo` | `std::string name, package, display_name` | One map the build can open; `name` is what `SwitchWorld` takes. |
| `WorldList` | `std::vector<WorldInfo> worlds`, `std::string current`, `std::string loading` | `current` is the package of the world that has begun play, empty while none has; `loading` is the package a switch in progress is loading, else empty. |
| `SwitchWorldResult` | `std::string package`, `std::vector<int> removed_robots` | Returned by `SwitchWorld`; robots do not survive a switch. |
| `ViewportImage` | `Image image`, `double fov_deg` | Returned by `GetViewportImage`; `fov_deg` is horizontal. |
| `SpawnedObject` | `int id`, `std::string asset`, `int stencil`, `Pose pose`, `Vec3 scale` | An object placed by scene editing; `stencil` is its segmentation stencil value. |
| `AssetList` | `std::vector<std::string> assets`, `bool truncated` | |
| `LibraryPage` | `std::vector<wire::LibraryObjectT> objects`, `uint32_t total` | `total` counts all matches, not only this page. |
| `WorldMesh` | `std::vector<std::array<float, 3>> vertices`, `std::vector<uint32_t> indices`, `bool truncated`, `int source_count` | Triangle mesh in the ground frame, metres; three indices per triangle. |

## Name helpers

- `UavFrameType::KnownNames()` returns the robot names the simulator packs meshes for: `x500`, `t650`, `a300`,
  `robofly`, `wing`, `wing_2`, `gimbal`, `empty`, `drone10`, `drone20`. Any name that resolves to a packed mesh or
  an on-disk `.glb` works with `SpawnRobot`.
- World names come from `SimulatorClient::ListWorlds()`; the old `WorldName::Name2Level()` table is gone. See [Built-in worlds](../../guide/worlds/built-in-worlds.md).
