---
title: RobotClient
sidebar_position: 3
---

`flightforge::RobotClient` (header `flight_forge_connector/robot_client.h`) addresses one spawned robot: state,
trajectories, collisions, sensors, devices, sensor configs and sensor data. Poses are in the ground frame unless
stated otherwise; metres, quaternions `(x, y, z, w)`, rad/s. Every request operation returns a `Status` or `Expected<T>` ([Data types](data-types.md)); lifecycle and accessor methods use the ordinary types shown below.

```cpp
#include <flight_forge_connector/robot_client.h>
#include <flight_forge_connector/simulator_client.h>

using namespace flightforge;

SimulatorClient sim;
sim.Connect(10);
const auto id = sim.SpawnRobot("x500", Pose::At(0.0, 0.0, 2.0), "uav1");

RobotClient robot(sim.SharedConnection(), *id);
const auto moved = robot.SetPose(Pose::At(5.0, 0.0, 2.0), /*collide=*/true);
if (moved && moved->hit) {
  std::cout << "stopped at x = " << moved->base.position.x << std::endl;
}
```

## Construction

```cpp
RobotClient(std::shared_ptr<Connection> connection, int robot_id);
RobotClient(const std::string& address, uint16_t port, int robot_id);

bool Connect(int attempts = 1, std::chrono::milliseconds retry_delay = std::chrono::milliseconds(500));
void Disconnect();
const std::shared_ptr<Connection>& SharedConnection() const;
int  Id() const;
```

The first form shares an existing connection (typically `sim.SharedConnection()`). The second opens a connection
of its own, so this robot's requests run alongside other connections'; call `Connect` before use.

## Addressing sensors

Every sensor call takes `int sensor_id = -1`. `-1` addresses the robot's first sensor of the call's type and
creates one on first use. Pass the id returned by `AddSensor` or `AddDevice` to address a specific sensor.

## State

```cpp
Expected<StampedState>   GetState();
Expected<SetStateResult> SetState(const RobotState& state, bool collide = false);
Status                   SetStateAsync(const RobotState& state, bool collide = false);
Expected<SetStateResult> SetPose(const Pose& pose, bool collide = false);
Status                   SetPoseAsync(const Pose& pose, bool collide = false);
Status                   SetJointVelocities(const std::vector<double>& velocities);
Status                   SetTrajectory(const std::vector<TrajectorySample>& samples);

Expected<wire::GetDescriptionResponseT> GetDescription();
Expected<CollisionState>                GetCollision(bool clear = false);

Expected<bool> GetMoveLineVisible();
Status         SetMoveLineVisible(bool visible);
Status         SetPropellerColor(float r, float g, float b);
```

| Call | Notes |
|---|---|
| `GetState` | `StampedState{stamp, state}`, `stamp` in simulated s. |
| `SetState` | Returns once applied, with `SetStateResult{robot_id, base, hit, impact_point}`. Unset fields of `RobotState` leave that part of the robot as it is. |
| `SetStateAsync` | Returns before the state is applied; use it for pose streams. |
| `SetPose`, `SetPoseAsync` | Shorthand for a state with only `base` set. |
| `collide` | `true` sweeps the move and stops short of the first hit; `false` teleports. |
| `SetJointVelocities` | rad/s per revolute joint or m/s per prismatic joint, in `GetDescription().joint_names` order; empty restores the default (propeller) spin. Current built-in multirotors use revolute joints. |
| `SetTrajectory` | The base follows the samples (`t` in simulated s, ascending), interpolated each tick, and holds the last; empty releases it. |
| `GetDescription` | `name`, `kind`, `segmentation_class`, `links`, `joint_names`, `mounts`, `yaml`. See [Robot description](../../api/robot-description.md). |
| `SetPropellerColor` | Linear RGB, 0 to 1, for every propeller of the robot; default is yellow (1.0, 0.6, 0.0). API 1.10. |
| `GetCollision` | `CollisionState{collided, impact_point}`; `clear = true` makes the next read report only collisions after this one. |

```cpp
std::vector<TrajectorySample> samples;
const double t0 = sim.GetTime()->sim_time;
for (int i = 0; i <= 20; ++i) {
  const double t = 0.1 * i;
  samples.push_back(TrajectorySample{t0 + t, Pose::At(2.0 * t, 0.0, 2.0, 0.5 * t)});
}
robot.SetTrajectory(samples);
```

## Sensors and devices

```cpp
Expected<int> AddSensor(wire::SensorType type, const std::optional<Pose>& pose = std::nullopt,
                        const std::string& link = "", const std::string& mount = "");
Status        RemoveSensor(int sensor_id);
Expected<std::vector<SensorInfo>> ListSensors();

Expected<std::vector<SensorInfo>> AddDevice(const std::string& device_name, const std::optional<Pose>& pose = std::nullopt,
                                            bool show_mesh = false, const std::string& link = "", const std::string& mount = "");
Expected<std::vector<DeviceInfo>> ListDevices();

Expected<std::vector<wire::CameraInfoT>> GetCameraInfo(int sensor_id = -1);
```

| Call | Notes |
|---|---|
| `AddSensor` | `wire::SensorType::RGB_CAMERA`, `LIDAR`, `RANGEFINDER`, `STEREO_CAMERA`, `EVENT_CAMERA`, `FISHEYE_CAMERA`, `INSTANCE_SEG_CAMERA`, `DEPTH_CAMERA`. `pose` is relative to `link`; current robots support only empty/`base_link` and an empty `mount`, rejecting other links and named mounts. Returns the sensor id. |
| `ListSensors` | `SensorInfo{id, type, link}`. |
| `AddDevice` | Places a device preset from `ListDevices` (e.g. `livox_mid360`, `realsense_d435i`) and returns its sensors in creation order. `show_mesh` shows the housing. |
| `ListDevices` | `DeviceInfo{name, description}`. |
| `GetCameraInfo` | Calibration per camera eye: `sensor_id`, `sensor_type`, `eye`, `width`, `height`, `fx`, `fy`, `cx`, `cy`, `d`, `distortion_model`, `projection`, `fov`, `link`, `mount`, `baseline_m`, `readout_time`. `-1` lists every camera the robot has. |

See [Sensors overview](../../guide/sensors/overview.md) and [Devices](../../guide/sensors/devices.md).

## Configs

```cpp
Expected<wire::RgbCameraConfigT>     GetRgbCameraConfig(int sensor_id = -1);
Status                               SetRgbCameraConfig(const wire::RgbCameraConfigT& config, int sensor_id = -1);
Expected<wire::StereoCameraConfigT>  GetStereoCameraConfig(int sensor_id = -1);
Status                               SetStereoCameraConfig(const wire::StereoCameraConfigT& config, int sensor_id = -1);
Expected<wire::FisheyeCameraConfigT> GetFisheyeCameraConfig(int sensor_id = -1);
Status                               SetFisheyeCameraConfig(const wire::FisheyeCameraConfigT& config, int sensor_id = -1);
Expected<wire::EventCameraConfigT>   GetEventCameraConfig(int sensor_id = -1);
Status                               SetEventCameraConfig(const wire::EventCameraConfigT& config, int sensor_id = -1);
Expected<wire::LidarConfigT>         GetLidarConfig(int sensor_id = -1);
Status                               SetLidarConfig(const wire::LidarConfigT& config, int sensor_id = -1);
```

The configs are the FlatBuffers object-API types generated from the schema; their fields are listed in
[Sensor ops](../../api/sensor-ops.md). The RGB config also configures depth and instance segmentation
cameras. Read, modify, write back:

```cpp
if (auto config = robot.GetRgbCameraConfig(); config) {
  config->width        = 640;
  config->height       = 480;
  config->fov          = 90.0;          // deg, horizontal
  config->capture_rate = 30.0;          // Hz of simulated time, 0 every tick
  config->encoding              = std::make_unique<wire::ImageEncodingT>();
  config->encoding->compression = wire::Compression::NONE;
  robot.SetRgbCameraConfig(*config);
}
```

`wire::LidarConfigT::backend` is a `wire::LidarBackend`: `AUTO` (0, GPU when the renderer has hardware ray tracing, else CPU), `CPU` (1, traces simple collision) or `GPU` (2, ray traces visible geometry). `GetLidarScan` reports the backend that traced the scan. See [`SetLidarConfigRequest`](../../api/sensor-ops.md#set_lidar_config). `wire::LidarConfigT::environment` (a `std::unique_ptr<wire::LidarEnvironmentT>`, API 1.9) sets the weather and sun effects; see [Weather and sun](../../guide/sensors/lidar.md#weather-and-sun).

Nested tables (`mount`, `encoding`, `intrinsics`, ...) are `std::unique_ptr`s; build poses with
`std::make_unique<wire::Pose>(ToWire(pose))` from `wire_convert.h`.

## Data

```cpp
Expected<Image>       GetRgbCameraData(int sensor_id = -1);
Expected<StereoImage> GetStereoCameraData(int sensor_id = -1);
Expected<Image>       GetFisheyeCameraData(int sensor_id = -1);
Expected<DepthImage>  GetDepthCameraData(int sensor_id = -1);

Expected<Image>                                GetInstanceSegData(int sensor_id = -1);
Expected<std::vector<wire::InstanceSegEntryT>> GetInstanceSegMap(int sensor_id = -1);

Expected<CameraEvents>       GetEventCameraData(int sensor_id = -1);
Expected<LidarScan>          GetLidarScan(bool with_intensity = false, bool with_labels = false, int sensor_id = -1);
Expected<RangefinderReading> GetRangefinderData(int sensor_id = -1);
```

| Call | Returns |
|---|---|
| `GetRgbCameraData`, `GetFisheyeCameraData` | `Image`: JPEG by default; with `Compression::NONE`, packed rows in `format` (colour frames arrive `BGRA8`). |
| `GetStereoCameraData` | `StereoImage{stamp, left, right}`. |
| `GetDepthCameraData` | `DepthImage{stamp, width, height, mm}`, `uint16` millimetres; 0 invalid or too close, 65535 clamped. |
| `GetInstanceSegData` | PNG-compressed `RGBA8`; decode it before reading pixels. Instance id = `R + (G << 8) + (B << 16)`, 0 background; A is the class id. |
| `GetInstanceSegMap` | `wire::InstanceSegEntryT{id, actor, class_id}` from the latest bookkeeping. Not atomic with the latest completed image: a map may describe an upcoming frame while its capture is in flight. |
| `GetEventCameraData` | `CameraEvents`, the events since the previous call. |
| `GetLidarScan` | `LidarScan`; `with_intensity` fills `intensity`, `with_labels` fills `class_id` and `instance_id`; `backend` is the `wire::LidarBackend` that traced the scan. |
| `GetRangefinderData` | `RangefinderReading{stamp, range}`, m, NaN for no return. |

The client does not decode JPEG or PNG; use your own codec (the [capture_all](cli.md#capture_all) tool uses
`stb_image`). Field-level details are in [Data types](data-types.md).

```cpp
const auto scan = robot.GetLidarScan(/*with_intensity=*/false, /*with_labels=*/true);
if (scan) {
  size_t returns = 0;
  for (const auto& p : scan->points) {
    returns += std::isfinite(p[0]) ? 1 : 0;      // NaN for no return
  }
  std::cout << returns << " of " << scan->points.size() << " beams hit, stamp " << scan->stamp << " s" << std::endl;
}

const auto events = robot.GetEventCameraData();
if (events) {
  for (size_t i = 0; i < events->size(); ++i) {
    const CameraEvent e = events->at(i);       // x, y px; polarity +1 or -1; stamp s
  }
}
```
