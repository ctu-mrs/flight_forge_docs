---
title: Sensor ops
sidebar_position: 5
---

Sensor ops read or configure one sensor of one robot. They need `Request.robot_id` and optionally `Request.sensor_id`. Adding and removing sensors and listing them are [robot ops](./robot-ops.md#sensors); this page covers per-type configuration, data, and camera calibration. The sensors themselves are described in the [sensor guides](../guide/sensors/overview.md). Shared tables (`Image`, `Pose`, the config sub-tables) are on [Schema types](./schema-types.md).

Conventions: sensor poses (`mount`) are relative to the sensor's link, in the sensor frame convention of [Frames and units](../guide/concepts/frames-and-units.md#sensor-frames); stamps are simulated seconds except event-camera stamps when `EventCameraConfig.use_sim_time = false`, which are wall-clock seconds; `NaN` marks a missing value. "Reply: none" means `ok = true` with `body_type = NONE`.

## Addressing and sensor types

With `sensor_id`, the op acts on that sensor; without it, on the robot's default sensor of the op's type, which is **created with default settings if the robot has none** (see [Addressing](./protocol.md#addressing)). Which sensor types an op serves:

| Op group | Serves |
|---|---|
| `get_rgb_camera_config`, `set_rgb_camera_config` | `RGB_CAMERA`; by explicit `sensor_id` also `DEPTH_CAMERA` and `INSTANCE_SEG_CAMERA`, which share the config table |
| stereo, fisheye, event camera config ops | their own type |
| `get_lidar_config`, `set_lidar_config` | `LIDAR`, including a lidar whose config has `livox = true` |
| data ops (`get_..._data`, `get_lidar_scan`, `get_instance_seg_map`) | only their own type: `get_rgb_camera_data` reads `RGB_CAMERA`, `get_depth_camera_data` reads `DEPTH_CAMERA`, `get_instance_seg_data` and `get_instance_seg_map` read `INSTANCE_SEG_CAMERA`, `get_lidar_scan` reads `LIDAR` including Livox, `get_rangefinder_data` reads `RANGEFINDER` |

A sensor of another type fails with `robot R has no sensor S that serves <Op>`; a data op on a sensor that the config op would serve (an rgb data op on a depth camera) fails with `sensor S is not the kind <Op> reads`. The rgb config ops without a `sensor_id` always use (or create) an `RGB_CAMERA`; configure a depth or segmentation camera through them by passing its `sensor_id`.

Two requests to the same sensor take turns; requests to different sensors run concurrently.

### Configs are replaced whole

Every `set_*_config` replaces **all** fields of the sensor's config. A field you leave out takes its schema default, not the sensor's current value, and an absent sub-table (`exposure`, `noise`, ...) means all-defaults. To change one setting, read the config with the matching `get_*_config`, modify it, and write the whole table back. The reply of a `set_*_config` carries no body. The setter returns once the new config is applied.

All camera configs carry `mount` (the camera's pose relative to its link, a `Pose`; absent means identity), `width` and `height` (px) and `fov` (degrees). Cameras are rejected with `N x M px is not a valid image size` when a side is 0 or above 16384, and a pinhole `fov` outside the open interval (0, 180) with `fov X deg is outside (0, 180)`. A config the camera cannot apply fails with `the <kind> camera rejected the config`. A request without a `config` table fails with `set_<kind>_camera_config carries no config`.

### `capture_rate`

`RgbCameraConfig`, `StereoCameraConfig` and `FisheyeCameraConfig` have `capture_rate` (Hz of **simulated** time). It defaults to **30** since API 1.3 (it was 0, a render on every tick, before); `0` still asks for every tick, which is rarely what you want. A camera renders on the first tick that reaches its next due time, so the delivered rate is quantised to the tick rate. One `capture_rate` in the rgb config applies to every camera that config addresses (depth and segmentation cameras too) and to the cameras of a device. Details and costs: [Time and lockstep](../guide/concepts/time-and-lockstep.md#camera-capture-rates).

### Reading frames

A camera data op returns the **latest** completed frame. Reading faster than the capture rate returns the same frame again, with the same `stamp`. In the default capture mode a camera renders only while someone reads it; with no buffered frame the read enqueues a capture and waits about 2 s for it (see [Timeouts](./protocol.md#timeouts)). That first read can succeed. `the <kind> camera has no frame yet` is returned only if no frame is available after that wait, in which case retry. `stamp` is the simulated time of the render that produced the frame. `Image.data` is compressed per `Image.compression`: see [`Image`](./schema-types.md#image).

## RGB camera

### GetRgbCameraConfigRequest \{#get_rgb_camera_config\}

Addressing: sensor. No fields. Reply: `GetRgbCameraConfigResponse` with `config` (`RgbCameraConfig`). Also reads the config of depth, instance and legacy segmentation cameras when addressed by id.

### SetRgbCameraConfigRequest \{#set_rgb_camera_config\}

Addressing: sensor. Reply: none. Field `config` (`RgbCameraConfig`).

| `RgbCameraConfig` field | Type | Unit, default | Meaning |
|---|---|---|---|
| `show_debug_camera` | `bool` | | show the camera's debug component in the viewport |
| `mount` | `Pose` | relative to the link | camera pose; x is the optical axis |
| `fov` | `double` | deg | horizontal field of view, in (0, 180) |
| `width`, `height` | `uint` | px | image size |
| `enable_temporal_aa`, `enable_raytracing`, `enable_hdr` | `bool` | | rendering features |
| `enable_motion_blur`, `motion_blur_amount`, `motion_blur_distortion` | `bool`, `double`, `double` | | motion blur |
| `exposure` | `CameraExposure` | | manual exposure |
| `lens` | `CameraLensEffects` | | depth of field, vignette, bloom, white balance. Since API 1.6 `vignette_intensity`, `chromatic_aberration`, `bloom_intensity` and `lens_flare_intensity` default to `-1`, which keeps the world's value as the main viewport shows it |
| `intrinsics` | `CameraIntrinsics` | | custom pinhole intrinsics instead of the fov |
| `distortion` | `CameraDistortion` | | Brown-Conrady lens distortion |
| `noise` | `CameraNoise` | | shot and read noise |
| `rolling_shutter` | `CameraRollingShutter` | | rolling shutter |
| `encoding` | `ImageEncoding` | JPEG, quality 90 | the compression of returned frames |
| `capture_rate` | `double` | Hz, sim, `30` | see [`capture_rate`](#capture_rate) |

The sub-tables are specified on [Schema types](./schema-types.md#camera-effect-blocks).

### GetRgbCameraDataRequest \{#get_rgb_camera_data\}

Addressing: sensor. No fields. Reply: `RgbCameraDataResponse` (`stamp`, `image`). The image is `JPEG` as `RGB8`, `PNG` as `RGBA8`, or uncompressed (`NONE`) as `BGRA8`, according to the config's `encoding`. Errors: `the rgb camera has no frame yet`.

## Depth, segmentation and instance cameras

These cameras are configured through the RGB camera config ops, addressed by `sensor_id`, and read with their own data ops. A depth camera stores and returns the `distortion` field but **does not apply it**: depth is projected without distortion and its `CameraInfo` reports zero distortion.

### GetDepthCameraDataRequest \{#get_depth_camera_data\}

Addressing: sensor. No fields. Reply: `DepthCameraDataResponse` (`stamp`, `image`). The image is `MONO16`, uncompressed, in **millimetres**: 0 means invalid or too close, 65535 means clamped. Errors: `the depth camera has no frame yet`.

### GetInstanceSegDataRequest \{#get_instance_seg_data\}

Addressing: sensor. No fields. Reply: `InstanceSegDataResponse` (`stamp`, `image`). The image is `RGBA8`, PNG-compressed: the instance id is `R + (G << 8) + (B << 16)` with 0 for background, and A is the class id (see [`get_class_map`](./sim-ops.md#get_class_map)). Errors: `the instance camera has no frame yet`.

### GetInstanceSegMapRequest \{#get_instance_seg_map\}

Addressing: sensor. No fields. Reply: `InstanceSegMapResponse` with `entries`, a vector of `InstanceSegEntry`: `id` (`uint`, the instance id in the image), `actor` (`string`, the actor's name) and `class_id` (`int`, `0` unlabelled). The map is published from the current instance bookkeeping and does not trigger a render. **It is not atomic with the latest completed image:** while a new capture is in flight, its map can already have been published while the previous image is still the newest completed pixel buffer. A map read in that interval can therefore refer to an upcoming image. Strict pixel/map consistency is not guaranteed by the current implementation.

## Stereo camera

### GetStereoCameraConfigRequest \{#get_stereo_camera_config\}

Addressing: sensor. No fields. Reply: `GetStereoCameraConfigResponse` with `config` (`StereoCameraConfig`).

### SetStereoCameraConfigRequest \{#set_stereo_camera_config\}

Addressing: sensor. Reply: none. Field `config` (`StereoCameraConfig`).

| `StereoCameraConfig` field | Type | Unit, default | Meaning |
|---|---|---|---|
| `show_debug_camera` | `bool` | | show the debug components |
| `mount_left`, `mount_right` | `Pose` | relative to the link | the two eyes; the baseline is the distance between them |
| `fov`, `width`, `height` | `double`, `uint`, `uint` | deg, px, px | as for the RGB camera, both eyes |
| `enable_temporal_aa`, `enable_raytracing`, `enable_hdr` | `bool` | | rendering features |
| `intrinsics`, `distortion` | `CameraIntrinsics`, `CameraDistortion` | | shared by both eyes |
| `encoding` | `ImageEncoding` | JPEG, quality 90 | compression of both images |
| `capture_rate` | `double` | Hz, sim, `30` | see [`capture_rate`](#capture_rate) |

### GetStereoCameraDataRequest \{#get_stereo_camera_data\}

Addressing: sensor. No fields. Reply: `StereoCameraDataResponse` (`stamp`, `left`, `right`), two `Image`s of the same render, formatted like the RGB camera. Errors: `the stereo camera has no frame yet`.

## Fisheye camera

### GetFisheyeCameraConfigRequest \{#get_fisheye_camera_config\}

Addressing: sensor. No fields. Reply: `GetFisheyeCameraConfigResponse` with `config` (`FisheyeCameraConfig`).

### SetFisheyeCameraConfigRequest \{#set_fisheye_camera_config\}

Addressing: sensor. Reply: none. Field `config` (`FisheyeCameraConfig`).

| `FisheyeCameraConfig` field | Type | Unit, default | Meaning |
|---|---|---|---|
| `show_debug_camera` | `bool` | | show the debug component |
| `mount` | `Pose` | relative to the link | camera pose |
| `fov` | `double` | deg | diagonal field of view; the server clamps it to 10 to 220 |
| `width`, `height` | `uint` | px | image size |
| `lens` | `FisheyeLens` | `EQUIDISTANT` | projection model; the server clamps to the four defined values |
| `encoding` | `ImageEncoding` | JPEG, quality 90 | compression |
| `full_frame` | `bool` | | fit the image circle to the frame corner instead of the short side |
| `intrinsics` | `CameraIntrinsics` | | custom intrinsics; `f` is in px per radian of the angle from the axis and `fov` then only caps the rendered angle |
| `kb_k1` to `kb_k4` | `double` | | Kannala-Brandt coefficients, used with `lens = KANNALA_BRANDT` |
| `capture_rate` | `double` | Hz, sim, `30` | see [`capture_rate`](#capture_rate) |

### GetFisheyeCameraDataRequest \{#get_fisheye_camera_data\}

Addressing: sensor. No fields. Reply: `FisheyeCameraDataResponse` (`stamp`, `image`), formatted like the RGB camera. Errors: `the fisheye camera has no frame yet`.

## Event camera

### GetEventCameraConfigRequest \{#get_event_camera_config\}

Addressing: sensor. No fields. Reply: `GetEventCameraConfigResponse` with `config` (`EventCameraConfig`).

### SetEventCameraConfigRequest \{#set_event_camera_config\}

Addressing: sensor. Reply: none. Field `config` (`EventCameraConfig`): `show_debug_camera`, `mount`, `fov`, `width`, `height` as for the RGB camera, plus the event model.

| Field | Type | Unit | Meaning |
|---|---|---|---|
| `contrast_threshold_pos`, `contrast_threshold_neg` | `double` | log intensity | ON and OFF event thresholds |
| `use_sim_time` | `bool` | | `true` timestamps with simulated seconds; `false` with `FPlatformTime::Seconds()` wall-clock seconds |
| `threshold_sigma` | `double` | log intensity | per-pixel standard deviation of the threshold |
| `refractory_period` | `double` | s | minimum time between events of a pixel |
| `cutoff_hz` | `double` | Hz | photoreceptor cutoff at full-scale intensity |
| `leak_rate_hz` | `double` | Hz | ON events per pixel from leak |
| `shot_noise_rate_hz` | `double` | Hz per pixel | noise events at full scale, up to 4 times more in the dark |
| `hot_pixel_fraction` | `double` | | fraction of hot pixels |
| `max_event_rate_hz` | `double` | Hz | readout cap, `0` unlimited |
| `max_events_per_frame` | `uint` | events | GPU-only buffer capacity; effective value is at least 1024, so 0–1023 behaves as 1024. The current CPU event path ignores this field |
| `use_gpu` | `bool` | | run the pixel model on the GPU |
| `seed` | `uint` | | random seed |

See [Event camera](../guide/sensors/event-camera.md) for the model.

### GetEventCameraDataRequest \{#get_event_camera_data\}

Addressing: sensor. No fields. Reply: `EventCameraDataResponse`.

| Response field | Type | Unit | Meaning |
|---|---|---|---|
| `base_stamp` | `double` | s, simulated or wall per `use_sim_time` | time of the first event of the batch (the last frame's stamp when the batch is empty) |
| `stamp` | `double` | s, same clock as `base_stamp` | the batch is complete up to here |
| `width`, `height` | `uint` | px | sensor size |
| `dropped` | `uint` | events | lost to the readout cap or a full buffer since the last read |
| `xyp` | `[uint]` | | per event: `x \| y << 16 \| brighter << 31`, i.e. x in the low 16 bits, y above it, and the polarity bit set for a brightness increase |
| `t_us` | `[uint]` | us | per event: time after `base_stamp` |

A read **drains** the buffer: each event is delivered once, to the first reader. The first read of an event camera starts it capturing, so it can return an empty batch. Reading is what keeps the stream running. No error for an empty batch.

## Lidar

### GetLidarConfigRequest \{#get_lidar_config\}

Addressing: sensor. No fields. Reply: `GetLidarConfigResponse` with `config` (`LidarConfig`).

### SetLidarConfigRequest \{#set_lidar_config\}

Addressing: sensor. Reply: none. Field `config` (`LidarConfig`).

| `LidarConfig` field | Type | Unit | Meaning |
|---|---|---|---|
| `enable` | `bool` | | the lidar is active |
| `show_beams` | `bool` | | draw the beams in the viewport |
| `range_m` | `double` | m | maximum range; must be greater than 0 |
| `horizontal_rays`, `vertical_rays` | `uint` | rays | grid size; each at least 1 and the product at most 16 777 216 |
| `frequency` | `double` | Hz | scan rate; see [scan reuse](#lidar-scan-reuse) |
| `mount` | `Pose` | relative to the link | sensor pose |
| `fov_left`, `fov_right`, `fov_up`, `fov_down` | `double` | deg | angular extent from the forward axis in each direction |
| `livox` | `bool` | | follow a Livox scan pattern instead of a raster |
| `livox_pattern` | `string` | | name of a `Content/Lidar/<name>.ffpat` pattern, without extension; empty for none |
| `show_sensor_body` | `bool` | | show the sensor's mesh |
| `backend` | `LidarBackend` | `AUTO` | which tracer scans; see [`LidarBackend`](#lidar-backend). Added in API 1.4 |
| `environment` | `LidarEnvironment` | all on | weather and sun on the returns; absent means every effect on with the defaults below. Added in API 1.9 |

`LidarEnvironment` (see [Weather and sun](../guide/sensors/lidar.md#weather-and-sun)):

| Field | Type | Default | Meaning |
|---|---|---|---|
| `weather` | `bool` | `true` | extinction, particle returns and range jitter from the sim's weather |
| `sun` | `bool` | `true` | solar background, glare, blinding and floaters |
| `seed` | `uint` | 0 | seed of the random draws |
| `visibility_m` | `double` | 0 | m; 0 takes the visibility from the sim's weather |
| `clutter_scale` | `double` | 1 | multiplies the particle density |
| `sun_scale` | `double` | 1 | multiplies the sun's brightness |

Weather returns carry `class_id` and `intensity` 250, solar floaters 251, `instance_id` 0.

Errors: `N x M rays is not a valid lidar grid`; `range X m must be positive`. Validation accepts singleton dimensions, but meaningful raster scans require at least 2 rays per dimension because angular steps divide by `rays - 1`. An unknown `livox_pattern` is not rejected: it logs an error and later scans succeed with zero points. See [Lidar](../guide/sensors/lidar.md).

### GetLidarScanRequest \{#get_lidar_scan\}

Addressing: sensor (a Livox lidar is a `LIDAR`). Reply: `LidarScanResponse`.

| Request field | Type | Default | Meaning |
|---|---|---|---|
| `with_intensity` | `bool` | `false` | fill `intensity` |
| `with_labels` | `bool` | `false` | fill `class_id` and `instance_id` |

| Response field | Type | Meaning |
|---|---|---|
| `stamp` | `double` | s, sim, when the scan was taken |
| `sensor_pose` | `Pose` | the sensor in the ground frame at scan time |
| `rows`, `cols` | `uint` | organised raster: `rows` x `cols` points, row-major, row 0 the top beam, column 0 the leftmost. `0` for an unorganised scan (Livox) |
| `points` | `[Vec3f]` | m, sensor frame, `NaN` for no return |
| `intensity` | `[int]` | physical-material class per point: `-1` for no return **or a hit with no physical material**, 1–6 for recognised materials, 0 for another present material; empty unless requested |
| `class_id` | `[int]` | semantic class per point: `-1` for no return, `0` for an unlabelled hit, `1` for landscape in the shipped class tree; empty unless requested |
| `instance_id` | `[uint]` | instance id per point in the instance camera's id space, `0` background; empty unless requested |
| `backend` | `LidarBackend` | the backend that traced this scan, `CPU` or `GPU`. Added in API 1.4 |

Channels are per point in `points` order. The scan is traced by the lidar's backend; `backend` in the reply says which. See [`LidarBackend`](#lidar-backend).

#### LidarBackend \{#lidar-backend\}

Added in API 1.4. `LidarConfig.backend` chooses what traces the rays:

| Value | Name | Meaning |
|---|---|---|
| 0 | `AUTO` | the GPU when the renderer has hardware ray tracing, else the CPU. The default |
| 1 | `CPU` | simple collision geometry |
| 2 | `GPU` | ray tracing against the visible scene geometry |

`set_lidar_config` with `GPU` fails when the renderer has no hardware ray tracing (`backend GPU needs hardware ray tracing ...; use AUTO or CPU`); `AUTO` falls back to the CPU instead. A GPU read that takes longer than `FlightForge.Lidar.GpuTimeout` (2 s) falls back to the CPU; see the [cvar reference](../development/cvars.md). `LidarScanResponse.backend` reports the backend that traced the scan, so compare it with the configured one to detect a fallback. The two can return different hits for the same scene, because the CPU traces simple collision and the GPU what is drawn.

#### Lidar scan reuse \{#lidar-scan-reuse\}

Since API 1.3, a raster (non-Livox) read that arrives less than 1/`frequency` of simulated time after the last scan, minus a quarter period or the fixed timestep (whichever is longer), returns that scan with its own `stamp` and `sensor_pose` instead of tracing again. A client reading at the lidar's rate, on any lockstep grid, always gets a fresh scan. `frequency = 0` scans on every read. The reused scan carries the channels the new request asks for only when the scan was traced with them, otherwise it is traced again. Compare `stamp` to tell fresh scans from reused ones.

## Rangefinder

The rangefinder has no config ops on the wire; its mount comes from `add_sensor` or a device.

### GetRangefinderDataRequest \{#get_rangefinder_data\}

Addressing: sensor. No fields. Reply: `RangefinderDataResponse` with `stamp` (s, sim) and `range` (`double`, m; `NaN` for no return). The beam points along the sensor frame's -z and does not hit its own robot.

## Camera calibration

### GetCameraInfoRequest \{#get_camera_info\}

Addressing: sensor, with `sensor_id` optional. No fields. Reply: `GetCameraInfoResponse` with `cameras`, a vector of `CameraInfo`.

- With `sensor_id`: the cameras of that sensor (two for a stereo camera, one eye each).
- Without: every camera on the robot.

Errors: `robot R has no camera S` when `sensor_id` names something that is not a camera. A robot with no cameras and no `sensor_id` returns an empty list.

| `CameraInfo` field | Type | Unit | Meaning |
|---|---|---|---|
| `sensor_id` | `int` | | the sensor the camera belongs to |
| `sensor_type` | `SensorType` | | its type |
| `eye` | `Eye` | | `LEFT` or `RIGHT`, for the eyes of a stereo camera |
| `width`, `height` | `uint` | px | image size |
| `projection` | `Projection` | | `PINHOLE` or one of the fisheye projections |
| `distortion_model` | `string` | | `sensor_msgs/CameraInfo` names: `plumb_bob`, or `equidistant` for every fisheye |
| `fx`, `fy`, `cx`, `cy` | `double` | px | effective intrinsics (OpenCV pixel convention); a fisheye's f is px per radian |
| `d` | `[double]` | | `plumb_bob`: k1 k2 p1 p2 k3; `equidistant`: k1 k2 k3 k4; never empty |
| `fov` | `double` | deg | pinhole horizontal; fisheye the image circle |
| `link` | `string` | | link the camera is attached to |
| `mount` | `Pose` | relative to the link | the mount pose |
| `baseline_m` | `double` | m | stereo baseline |
| `readout_time` | `double` | s | rolling-shutter readout; `0` for a global shutter |

The values are the effective calibration after config, custom intrinsics and distortion are applied, and follow the conventions of ROS `sensor_msgs/CameraInfo`. The optical frame is `z` = mount x, `x` = mount -y, `y` = mount -z.
