---
title: Schema types
sidebar_position: 6
---

The shared structs, tables and enums of the wire schema (namespace `flightforge.wire`, files `common.fbs`, `robot.fbs`, `sensors.fbs`, `sim.fbs`). Request and response tables are specified with their ops on [Simulator ops](./sim-ops.md), [Robot ops](./robot-ops.md) and [Sensor ops](./sensor-ops.md); this page covers the types those ops share. The envelope (`Request`, `Response`, the two unions) is on [Wire protocol](./protocol.md#envelope).

Rules that apply everywhere:

- Poses and positions are in the **ground frame**, metres, unless a field says otherwise; angles are radians unless a field says degrees. See [Frames and units](../guide/concepts/frames-and-units.md).
- Enum values are stable and append-only. A reader should treat an unknown value as "unsupported", not as an error in the stream.
- In a table, an absent scalar field reads as its default (`0`, `false`, or the default shown below). An absent struct field (`Pose`, `Vec3` inside a table) means "not given": for a `Pose` that is identity at the frame origin.
- Structs (`Vec3`, `Vec3f`, `Quat`, `Pose`) are fixed-size and written inline.

## Math structs

### Vec3

Three `double` values `x`, `y`, `z`. Used for positions (m), velocities (m/s or rad/s, per field), axes and scales.

### Vec3f

Three `float` values `x`, `y`, `z`. Used where volume matters: mesh vertices, lidar points and distance-query points (m).

### Quat

A unit quaternion `x`, `y`, `z`, `w` (`double`), rotating from the body (or child) frame to its parent frame.

### Pose

| Field | Type | Meaning |
|---|---|---|
| `position` | `Vec3` | m |
| `orientation` | `Quat` | rotation from the body frame to the parent frame |

A zeroed `Pose` has `w = 0`, which is not a rotation. Writers must always set the orientation. The simulator treats a zero quaternion as identity, but do not rely on it. A table field of type `Pose` that is absent means identity at the origin.

## Images

### Image

| Field | Type | Meaning |
|---|---|---|
| `width` | `uint` | px |
| `height` | `uint` | px |
| `format` | `PixelFormat` | the pixel layout once decompressed |
| `compression` | `Compression` | how `data` is encoded |
| `data` | `[ubyte]` | the pixels. Raw rows are packed, little-endian, top row first |

### PixelFormat

| Value | Name | Meaning |
|---|---|---|
| 0 | `UNKNOWN` | |
| 1 | `RGB8` | 3 channels, 8 bits |
| 2 | `RGBA8` | 4 channels, 8 bits |
| 3 | `BGR8` | 3 channels, blue first |
| 4 | `BGRA8` | 4 channels, blue first |
| 5 | `MONO8` | 1 channel, 8 bits |
| 6 | `MONO16` | 1 channel, 16 bits, little-endian |

### Compression

| Value | Name | Meaning |
|---|---|---|
| 0 | `NONE` | raw pixels |
| 1 | `JPEG` | lossy; the `quality` of `ImageEncoding` applies |
| 2 | `PNG` | lossless |

Value 3 is reserved for LZ4. Which format a sensor reports is listed with its data op on [Sensor ops](./sensor-ops.md): ordinary colour cameras use `RGB8` for JPEG, `RGBA8` for PNG and `BGRA8` for raw; instance segmentation is PNG-compressed `RGBA8`; legacy segmentation is uncompressed `BGR8`; depth is uncompressed `MONO16`.

### ImageEncoding

| Field | Type | Default | Meaning |
|---|---|---|---|
| `compression` | `Compression` | `JPEG` | codec of the frames a camera returns |
| `quality` | `ubyte` | `90` | 1 to 100, JPEG only |

## Robots

### RobotKind

| Value | Name |
|---|---|
| 0 | `GENERIC` |
| 1 | `MULTIROTOR` |
| 2 | `FIXED_WING` |
| 3 | `GROUND` |
| 4 | `SURFACE` |
| 5 | `UNDERWATER` |

### JointType

| Value | Name |
|---|---|
| 0 | `FIXED` |
| 1 | `REVOLUTE` |
| 2 | `CONTINUOUS` |
| 3 | `PRISMATIC` |
| 4 | `FLOATING` |

### RobotState

| Field | Type | Unit, frame | Meaning |
|---|---|---|---|
| `base` | `Pose` | ground frame | the base link's pose |
| `joint_positions` | `[double]` | rad or m | joint values in `GetDescriptionResponse.joint_names` order; empty leaves joints alone |
| `joint_velocities` | `[double]` | rad/s or m/s | joint rates in the same order; they animate continuous joints between updates (propeller speeds) |
| `link_poses` | `[Pose]` | ground frame | every link in description order, or empty; when present it wins over the joints |
| `base_linear_velocity` | `Vec3` | m/s, ground frame | |
| `base_angular_velocity` | `Vec3` | rad/s, body frame | |

What a given robot accepts on write is listed under [`set_state`](./robot-ops.md#set_state).

### RobotStateEntry

| Field | Type | Meaning |
|---|---|---|
| `robot_id` | `int` | the robot |
| `state` | `RobotState` | its new state |

### TrajectorySample

| Field | Type | Meaning |
|---|---|---|
| `t` | `double` | s, simulated time, nondecreasing; equal adjacent timestamps are accepted |
| `state` | `RobotState` | the state at `t`; trajectories retain the base pose, require joint fields to be empty, and discard base velocity fields |

### RobotInfo

| Field | Type | Meaning |
|---|---|---|
| `id` | `int` | the robot id |
| `name` | `string` | the robot's name |
| `kind` | `RobotKind` | |
| `label` | `string` | the client's instance name given at spawn |

### LinkInfo

| Field | Type | Meaning |
|---|---|---|
| `name` | `string` | link name |
| `parent` | `string` | parent link; empty for the base link |
| `joint_type` | `JointType` | the joint to the parent |
| `joint_axis` | `Vec3` | unit axis in the link frame |
| `origin` | `Pose` | relative to the parent at joint zero |
| `mesh` | `string` | the link's mesh asset |

### MountInfo

| Field | Type | Meaning |
|---|---|---|
| `name` | `string` | mount name |
| `link` | `string` | the link it is on |
| `pose` | `Pose` | relative to the link |

## Simulator enums and tables

### Weather

| Value | Name | Value | Name |
|---|---|---|---|
| 0 | `SUNNY` | 6 | `SAND_DUST_CALM` |
| 1 | `CLOUDY` | 7 | `SAND_DUST_STORM` |
| 2 | `FOGGY` | 8 | `SNOW` |
| 3 | `RAIN` | 9 | `SNOW_BLIZZARDS` |
| 4 | `RAIN_LIGHT` | 10 | `OVERCAST` |
| 5 | `RAIN_THUNDERSTORM` | | |

The ids are the ones of the clients' `WeatherType`. What each value looks like per world is on [Weather and daytime](../guide/worlds/weather-and-daytime.md).

### GraphicsQuality

| Value | Name |
|---|---|
| 0 | `LOW` |
| 1 | `MEDIUM` |
| 2 | `HIGH` |
| 3 | `EPIC` |
| 4 | `CINEMATIC` |

### CaptureMode

| Value | Name |
|---|---|
| 0 | `ALL_FRAMES` |
| 1 | `ON_MOVEMENT` |
| 2 | `ON_DEMAND` |

### ClassEntry

| Field | Type | Meaning |
|---|---|---|
| `id` | `int` | registered class id emitted by sensors; it may identify an internal node when a rule or folder ancestor selects one |
| `parent_id` | `int` | `0` at the root level |
| `path` | `string` | e.g. `vegetation/tree/conifer` |

### SpawnedObject

`id` (`int`), `asset` (`string`), `stencil` (`int`), `pose` (`Pose`), `scale` (`Vec3`). See [`list_spawned_objects`](./sim-ops.md#list_spawned_objects).

### LibraryObject

`library`, `id`, `spawn_name`, `object_class`, `description`, `license`, `thumbnail` (all `string`), `scale` (`double`, default `1`), `height_m` (`double`, m), `runtime` (`bool`, default `true`). See [`list_library`](./sim-ops.md#list_library).

## Sensors

### SensorType

| Value | Name |
|---|---|
| 0 | `RGB_CAMERA` |
| 1 | `LIDAR` |
| 2 | `RANGEFINDER` |
| 5 | `STEREO_CAMERA` |
| 6 | `EVENT_CAMERA` |
| 7 | `FISHEYE_CAMERA` |
| 8 | `INSTANCE_SEG_CAMERA` |
| 9 | `DEPTH_CAMERA` |

Value 3 was the dedicated Livox lidar and is not used: a Livox lidar is a `LIDAR` whose `LidarConfig.livox` is true. Value 4 was `RGB_SEG_CAMERA`, the legacy stencil segmentation camera, retired in API 1.5; use `INSTANCE_SEG_CAMERA`. The ids are stable and append-only; further types (sonar, DVL) are reserved and will be appended.

### SensorInfo

| Field | Type | Meaning |
|---|---|---|
| `id` | `int` | the `sensor_id` |
| `type` | `SensorType` | |
| `link` | `string` | the link the sensor is attached to |

### DeviceInfo

`name` (`string`), `description` (`string`).

### Camera effect blocks

These sub-tables are used by `RgbCameraConfig` (all of them) and, for `intrinsics` and `distortion`, by the stereo and fisheye configs. Pixel positions follow the OpenCV convention: a centred camera has `cx = width / 2 - 0.5`.

#### CameraIntrinsics

| Field | Type | Unit | Meaning |
|---|---|---|---|
| `use_custom` | `bool` | | when unset, the field of view drives the projection and the other fields are ignored |
| `fx`, `fy` | `double` | px | focal lengths |
| `cx`, `cy` | `double` | px | principal point |

#### CameraDistortion

Brown-Conrady, OpenCV convention. `enable` (`bool`), `k1`, `k2`, `k3` (radial), `p1`, `p2` (tangential), all `double`.

#### CameraNoise

Noise sigma is `sqrt(shot_scale * signal + read_sigma^2)` with the signal in [0, 1].

| Field | Type | Default | Meaning |
|---|---|---|---|
| `enable` | `bool` | `false` | |
| `shot_scale` | `double` | `0.0002` | signal-dependent (shot) noise |
| `read_sigma` | `double` | `0.003` | constant read noise |
| `row_sigma` | `double` | `0` | per-row noise |

#### CameraRollingShutter

| Field | Type | Default | Meaning |
|---|---|---|---|
| `enable` | `bool` | `false` | |
| `readout_time` | `double` | `0.03` | s, top to bottom |

#### CameraExposure

| Field | Type | Unit | Meaning |
|---|---|---|---|
| `manual` | `bool` | | use the values below instead of auto exposure |
| `shutter_time` | `double` | s | |
| `iso` | `double` | | |
| `ev_compensation` | `double` | EV | |

#### CameraLensEffects

The four effect intensities below default to `-1` since API 1.6.

| Field | Type | Unit | Meaning |
|---|---|---|---|
| `fstop` | `double` | | aperture |
| `focal_distance` | `double` | m | `0` or less disables depth of field |
| `sensor_width_mm` | `double` | mm | |
| `vignette_intensity` | `double` | default `-1` | `-1` or less keeps the world's value, as the main viewport shows it |
| `chromatic_aberration` | `double` | default `-1` | `-1` or less keeps the world's value, as the main viewport shows it |
| `bloom_intensity` | `double` | default `-1` | `-1` or less keeps the world's value, as the main viewport shows it |
| `lens_flare_intensity` | `double` | default `-1` | `-1` or less keeps the world's value, as the main viewport shows it |
| `white_temp` | `double` | K | `0` or less keeps the engine default |
| `white_tint` | `double` | | |
| `motion_blur_from_shutter` | `bool` | | derive motion blur from the shutter time |

### Config tables

The per-type configs have their fields documented with the op that sets them:

| Table | Documented at |
|---|---|
| `RgbCameraConfig` | [`set_rgb_camera_config`](./sensor-ops.md#set_rgb_camera_config) |
| `StereoCameraConfig` | [`set_stereo_camera_config`](./sensor-ops.md#set_stereo_camera_config) |
| `FisheyeCameraConfig` | [`set_fisheye_camera_config`](./sensor-ops.md#set_fisheye_camera_config) |
| `EventCameraConfig` | [`set_event_camera_config`](./sensor-ops.md#set_event_camera_config) |
| `LidarConfig` (Livox is `livox`, `livox_pattern`; weather and sun in `environment`, 1.9) | [`set_lidar_config`](./sensor-ops.md#set_lidar_config) |

### LidarBackend

| Value | Name |
|---|---|
| 0 | `AUTO` |
| 1 | `CPU` |
| 2 | `GPU` |

Used by `LidarConfig.backend` and `LidarScanResponse.backend`, added in API 1.4. See [`LidarBackend`](./sensor-ops.md#lidar-backend).

### FisheyeLens

| Value | Name |
|---|---|
| 0 | `EQUIDISTANT` |
| 1 | `EQUISOLID` |
| 2 | `STEREOGRAPHIC` |
| 3 | `KANNALA_BRANDT` |

`KANNALA_BRANDT` uses the `kb_k1` to `kb_k4` coefficients of `FisheyeCameraConfig`. See [Fisheye camera](../guide/sensors/fisheye-camera.md).

### Projection

| Value | Name |
|---|---|
| 0 | `PINHOLE` |
| 1 | `FISHEYE_EQUIDISTANT` |
| 2 | `FISHEYE_EQUISOLID` |
| 3 | `FISHEYE_STEREOGRAPHIC` |
| 4 | `FISHEYE_KANNALA_BRANDT` |

### Eye

| Value | Name |
|---|---|
| 0 | `LEFT` |
| 1 | `RIGHT` |

### CameraInfo

Calibration of one camera, returned by [`get_camera_info`](./sensor-ops.md#get_camera_info), which lists every field.

### InstanceSegEntry

| Field | Type | Meaning |
|---|---|---|
| `id` | `uint` | instance id as encoded in the instance image |
| `actor` | `string` | the actor's name |
| `class_id` | `int` | semantic class, `0` unlabelled |
