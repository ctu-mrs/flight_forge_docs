---
title: Migrating from 0.x
sidebar_position: 8
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

API 1.0 replaces the 0.x protocol and clients. The simulator you run is a 1.x simulator, and it does **not** answer 0.x clients: the wire format, the port and the units all changed. This page maps what you know from 0.x (up to API 0.25) to 1.x. Everything else in this documentation describes 1.x only.

## What changed

| | 0.x | 1.x |
|---|---|---|
| Serialization | cereal binary, messages ending in `$` | FlatBuffers tables in length-prefixed frames ([Wire protocol](../api/protocol.md)) |
| Ports | game-mode server on **8551**; one extra port per drone, starting at 1235 | **one port, 8600**, for the simulator and every robot |
| Addressing a robot | connect to its port | `robot_id` in each request; many robots share one connection |
| Units | Unreal values: positions in **cm**, lidar `BeamLength` and rangefinder readings in **cm** | **metres** everywhere on the wire |
| Frame | Unreal's left-handed world frame for drones; scene objects relative to the PlayerStart | one right-handed [ground frame](./concepts/frames-and-units.md#the-ground-frame), z = 0 on the floor |
| Orientation | `Rotation` as pitch, yaw, roll in degrees (Unreal rotator) | unit quaternion `(x, y, z, w)` |
| No return | rangefinder `-1` | rangefinder and lidar points are **NaN** |
| Errors | boolean status | `Response.ok` and an `error` string; Python raises `FlightForgeError` |
| Version check | `get_api_version`, `get_meta` with a per-op hash catalogue | `get_info`: `api_major`, `api_minor` and the compiled schema; clients require the same major |
| Python client | pybind11 modules (`DroneController`, `GameModeController`) built from the C++ client | pure-Python package `flightforge` (`Simulator`, `Robot`), nothing to compile ([Python install](../clients/python/install.md)) |
| C++ client | `SimulatorClient` and `RobotClient` over `SocketClient`, results as `std::pair<bool, T>` and tuples | `SimulatorClient` and `RobotClient` over `Connection`, results as `Status` and `Expected<T>` ([C++ client](../clients/cpp/simulator-client.md)) |
| ROS 2 node | `simulator_port: 8551` | `simulator_port: 8600` ([ROS configuration](../clients/ros/configuration.md)) |

A 0.x client cannot talk to a 1.x simulator, and a 1.x client cannot talk to a 0.x one. Upgrade both sides together.

## Migration steps

1. **Replace the simulator** with a 1.x build ([Run the simulator](./getting-started/run-the-simulator.md)). `-FlightForgePort` replaces `-FlightForgeGameModePort` (the old spelling is still accepted); `-FlightForgeDroneStartPort` is ignored with a warning. Anything that opened per-drone ports in a firewall or an SSH tunnel needs only the one port now.
2. **Replace the clients**: install the `flightforge` Python package, rebuild the C++ library, and use the 1.x ROS node.
3. **Drop port bookkeeping.** `spawn_drone` returned a port that you connected a drone client to. `spawn_robot` returns a `robot_id` (Python: a `Robot` object on the same connection).
4. **Convert units and frames.** Positions in cm become metres; Unreal-frame positions become ground-frame positions; rotators become quaternions. See [the table below](#values-that-changed).
5. **Replace removed ops** with their replacements ([removed ops](#removed-ops)).
6. **Check error handling**: a failed request is no longer `False`; it is an exception in Python and a `Status` with `ok == false` and `error` in C++.

## Example

A tour of one spawn, one pose and one sensor read, 0.x and 1.x:

<Tabs groupId="client">
<TabItem value="py0" label="Python 0.x">

```python
game_mode = GameModeController("127.0.0.1", 8551)
game_mode.ConnectSimple()

ok, port = game_mode.SpawnDroneAtLocation(Coordinates(0, 0, 200), "x500")   # Unreal cm
drone = DroneController("127.0.0.1", port)
drone.ConnectSimple()

drone.SetLocationAndRotation(Coordinates(500, 0, 200), Rotation(0, 90, 0), False)
ok, range_cm = drone.GetRangefinderData()         # cm, -1 for no return
```

</TabItem>
<TabItem value="py1" label="Python 1.x">

```python
import math
from flightforge import Simulator, Pose

sim = Simulator("127.0.0.1", 8600)

uav = sim.spawn_robot((0.0, 0.0, 2.0), "x500")     # ground frame, m; returns a Robot

uav.set_pose(Pose.at(5.0, 0.0, 2.0, yaw=math.pi / 2))     # m, radians
range_m, stamp = uav.rangefinder()                 # m, NaN for no return
```

</TabItem>
<TabItem value="cpp1" label="C++ 1.x">

```cpp
flightforge::SimulatorClient sim("127.0.0.1", 8600);
sim.Connect();

const auto id = sim.SpawnRobot("x500", flightforge::Pose::At(0.0, 0.0, 2.0, 0.0));   // Expected<int>
flightforge::RobotClient uav(sim.SharedConnection(), *id);

uav.SetPose(flightforge::Pose::At(5.0, 0.0, 2.0, M_PI / 2));
const auto range = uav.GetRangefinderData();       // Expected<RangefinderReading>: m, NaN for no return
```

</TabItem>
</Tabs>

## Values that changed

| What | 0.x | 1.x |
|---|---|---|
| Robot position | Unreal cm | ground frame, m |
| Robot orientation | `Rotation(pitch, yaw, roll)`, degrees | quaternion; helpers `quat_from_rpy` (Python), `Quat::FromRpy` (C++), `Pose.at(x, y, z, yaw)` |
| Rangefinder | cm, `-1` for no return | m, NaN |
| Lidar range | `BeamLength` in cm | `range_m` in m |
| Lidar points without a return | | NaN, with the scan grid kept (`rows`, `cols`) |
| Sensor mount | an offset and an orientation | `mount`, a pose in m relative to a link |
| Collision flag on a pose | `checkCollisions`, `should_collide` | `collide` |
| Scene object pose | position and roll, pitch, yaw in degrees | a `Pose` (position in m, quaternion) |
| Scene and spawn frame | relative to the PlayerStart | ground frame; a scene file can still say `frame: unreal` ([Scene YAML](../api/scene-yaml.md)) |
| `get_time` | `time` | `wall_time` |
| Camera `capture_rate` default | 0 (every tick) | 30 Hz of simulated time since 1.3 |
| `get_world_mesh`, `get_distance_batch` | relative to the PlayerStart | ground frame |
| Robot type to spawn | `MeshName` | `name`; `description_yaml` exists in the schema but is **rejected by the current 1.x simulator** |

`get_world_origin` still returns Unreal centimetres. It is the only Unreal-space value left.

The name tables of the 0.x clients are gone. A `switch_world` name now comes from `list_worlds`, and the level names behind some worlds changed: for example `cave` now opens level `cave` (was `CaveTunnel`), `infinite_forest` opens `infinite_forest` (was `InfinityForest`), `erding_airbase` opens `erding_airbase` (was `ErdingAirBase`) and `service_tunnel` opens `service_tunnel` (was `ServiceTunnel`). A name the build does not have is refused, and the ROS `world_name` takes the same names. See [Built-in worlds](./worlds/built-in-worlds.md).

## Op mapping

Where a 0.x op has a different name, shape or meaning in 1.x. Ops not listed kept their name apart from the `Request`/`Response` naming (for example `get_rgb_camera_data` is `GetRgbCameraDataRequest`, answered with `RgbCameraDataResponse`). Addressing: **sim** ops carry no `robot_id`; **robot** and **sensor** ops do (sensor ops optionally a `sensor_id`).

### Game mode ops (now sim ops)

| 0.x | 1.x request | Notes |
|---|---|---|
| `get_drones` | `ListRobotsRequest` | Ids, names, labels and kinds instead of ports. |
| `spawn_drone`, `spawn_drone_at_location` | `SpawnRobotRequest` | Returns a `robot_id`, not a port. `pose` is in the ground frame; `MeshName` becomes `name`; `label` names the instance. `description_yaml` is reserved but currently rejected. |
| `remove_drone` | `RemoveRobotRequest` | Robot op, by `robot_id`. |
| `get_api_version` | `GetInfoRequest` | `api_major`, `api_minor`. |
| `get_meta` | `GetInfoRequest` | Also returns the compiled schema (`flightforge.bfbs`); the per-op hash catalogue is gone. |
| `switch_world_level` | `SwitchWorldRequest` | Python and C++: `switch_world`, `SwitchWorld`. Since 1.7 it refuses unknown names, answers once the new world ticks, and its reply lists the `removed_robots`; list the maps with `list_worlds`. |
| `get_camera_capture_mode`, `set_camera_capture_mode` | `GetCaptureModeRequest`, `SetCaptureModeRequest` | |
| `set_daytime` | `SetDaytimeRequest` | Optional `animate` since 1.2; read the clock with `GetDaytimeRequest`. |
| `set_weather` | `SetWeatherRequest` | `Weather` enum, same ids as before. |
| `set_graphics_settings` | `SetGraphicsSettingsRequest` | `GraphicsQuality` enum. |
| `set_mutual_visibility` | `SetMutualVisibilityRequest` | Field `enabled` replaces `mutual_visibiliti_enabled`. |
| `spawn_objects_from_yaml`, `load_library` | same names | The `error` string moves to the response envelope. |
| `move_spawned_object` | `MoveSpawnedObjectRequest` | `Pose` replaces position and rotation in degrees. |
| `list_library` | `ListLibraryRequest` | `cls` becomes `object_class`. |

### Drone ops (now robot and sensor ops)

| 0.x | 1.x | Notes |
|---|---|---|
| `get_location`, `get_rotation` | `GetStateRequest` | `state.base.position` and `state.base.orientation`; one call gets both. |
| `set_location`, `set_rotation`, `set_location_and_rotation` | `SetStateRequest` | Waits until applied (`wait_applied`, default true); the reply carries `base`, `hit`, `impact_point`. |
| `set_location_and_rotation_async` | `SetStateRequest` with `wait_applied = false` | |
| `get_crash_state` | `GetCollisionRequest` | `collided` and `impact_point`; `clear` (since 1.1) makes the next read report only later collisions. |
| `set_pose_trajectory` | `SetTrajectoryRequest` | Samples are a time `t` and a `RobotState`. |
| `set_propeller_speeds` | `SetStateRequest` | `state.joint_velocities`, rad/s; the number of propellers is in the robot description's `joint_names`. |
| `get_lidar_config`, `set_lidar_config` | same names | `range_m` (m) replaces `BeamLength` (cm); `mount` replaces offset and orientation. |
| `add_sensor` | `AddSensorRequest` | Optional `link` or `mount`, and `pose`. `LIDAR_LIVOX` is no longer a type: a Livox is a lidar whose config has `livox`. |
| `add_device` | `AddDeviceRequest` | `link` or `mount`, and `pose`. |
| `remove_sensor` | `RemoveSensorRequest` | `sensor_id` is required. |
| `list_sensors` | `ListSensorsRequest` | One `SensorInfo` per sensor, with its link. |
| `get_fisheye_camera_config` | same | A `lens` enum replaces the integer `lens_model_`. |
| `get_stereo_camera_config` | same | `mount_left`, `mount_right`. |
| `get_instance_seg_data` | same | The vector has a length; the separate `size_` field is gone. |
| `get_camera_info` | same | Without `sensor_id`: every camera on the robot. |

### Removed ops

| 0.x | Replacement |
|---|---|
| `get_lidar_data` | `get_lidar_scan` (`GetLidarScanRequest`): float32 xyz in metres in the sensor frame, NaN for no return, with `rows`, `cols` and `sensor_pose`. |
| `get_lidar_seg` | `get_lidar_scan` with `with_labels`: adds `class_id` and `instance_id`. |
| `get_lidar_int` | `get_lidar_scan` with `with_intensity`. |
| `get_rgb_seg_camera_data` | Retired in 1.5 with `SensorType.RGB_SEG_CAMERA` (id 4); the instance segmentation camera replaces it ([Segmentation](./sensors/segmentation.md)). |

Python: `uav.lidar_scan(intensity=True, labels=True)`. C++: `uav.GetLidarScan(with_intensity, with_labels)`.

### New in 1.x

| Op | Purpose |
|---|---|
| `get_description` | Links, joints, mounts and the description YAML of a robot ([Robot description](../api/robot-description.md)). |
| `set_states` | Many robots' states in one message (`robot_id` per entry). |
| `get_surface_height` | Height of the ground under points (1.1; `robot_ids` since 1.8). See [World queries](./worlds/world-queries.md#surface-height). |
| `get_daytime` | The sky's clock and day cycle (1.2). |
| `list_worlds` | The maps the build can open, the loaded one and the one loading (1.7). See [Built-in worlds](./worlds/built-in-worlds.md#switching-worlds). |
| `get_viewport_image` | The main viewport's frame, optionally from a camera's pose (1.6). See [RGB camera](./sensors/rgb-camera.md#look). |

The full table of every op is in [Simulator ops](../api/sim-ops.md), [Robot ops](../api/robot-ops.md) and [Sensor ops](../api/sensor-ops.md).

## Client class and function names

| 0.x | 1.x |
|---|---|
| Python `GameModeController(address, port)` | `Simulator(address, port)` |
| Python `DroneController(address, port)` | `Robot`, from `sim.spawn_robot(...)` or `sim.robot(robot_id)` |
| Python `ConnectSimple()` | the `Simulator` constructor connects (`connect_attempts` and `retry_delay` retry) |
| Python `Coordinates`, `Rotation` | NumPy 3-vectors, `Pose`, quaternions |
| Python `[ok, value] = ...` returns | return values; errors raise `FlightForgeError` or `FlightForgeConnectionError` |
| C++ `SocketClient` | `Connection` |
| C++ `std::pair<bool, T>`, `std::tuple<bool, ...>` | `Expected<T>`, `Status` (`if (!result)` checks it; `*result` or `result->` reads the value) |
| C++ `Coordinates`, `Rotation` | `Vec3`, `Quat`, `Pose` |
| C++ `GetDrones()`, `SpawnDrone()`, `RemoveDrone(port)` | `ListRobots()`, `SpawnRobot(name, pose)`, `RemoveRobot(robot_id)` |
| C++ `GetApiVersion()` | `GetInfo()` |
| C++ `SetDatetime(hour, minute)` | `SetDaytime(hour, minute, animate)` |
| C++ `GetLidarData`, `GetLidarSegData`, `GetLidarIntData` | `GetLidarScan` |
| C++ `RobotClient(address, drone_port)` | `RobotClient(connection, robot_id)` |
| Environment `FLIGHTFORGE_GAMEMODE_PORT` | `FLIGHTFORGE_PORT` (Python) |
| ROS `simulator_port: 8551` | `simulator_port: 8600` |

## Things that are the same

- The weather and graphics enums, and the sensor ids (`-1` still means the robot's default sensor).
- The scene-editor operations and the object library remain (see [Scene editing](./worlds/scene-editing.md)). The YAML payload is **not** unchanged: use the new position/orientation and frame conventions in [Values that changed](#values-that-changed) and [Scene YAML](../api/scene-yaml.md).
- The sensor types and their behaviour, apart from the units above and the retired legacy segmentation camera. The lidar gained a GPU backend (1.4). See [Sensors](./sensors/overview.md).
- Lockstep and fixed-timestep control. See [Time and lockstep](./concepts/time-and-lockstep.md).
