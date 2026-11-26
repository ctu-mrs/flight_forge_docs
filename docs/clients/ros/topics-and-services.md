---
title: Topics and services
sidebar_position: 4
---

Names below use `<uav>` for a name from `uav_names` and `<i>` for a sensor index. The simulator node is
`/flightforge_simulator`. Every stamp is simulated time, the same clock the node publishes on `/clock`. Sensor
rates are in simulated time. With `time_model: lockstep` attainable rates hold on average after completed fetches; **no sensor or device can be dispatched faster than `simulation_rate`**. A fetch barrier waits at most 15 s, then warns and the busy sensor skips slots. With `free_running`, rates are what the simulator's frame rate allows. ROS lidar range noise is random and enabled by default, so lockstep scheduling alone does not guarantee identical clouds. Frames and units: [Frames and units](../../guide/concepts/frames-and-units.md).

## Clock and poses

| Topic | Type | Rate | Content |
|---|---|---|---|
| `/clock` | `rosgraph_msgs/Clock` | `clock_rate` (400 Hz) | Simulated time. |
| `/flightforge_simulator/uav_poses` | `geometry_msgs/PoseArray` | `simulation_rate` (100 Hz) | Pose of every UAV in `uav_names` order, ground frame, in frame `simulator_origin` (`frames/world/name`). |

## Per-UAV dynamics topics

Published and subscribed by the embedded MRS multirotor model, on the node's namespace. The
[hardware API plugin](mrs-uav-system.md) connects them to the MRS UAV System.

| Topic | Type | Direction | Content |
|---|---|---|---|
| `/flightforge_simulator/<uav>/odom` | `nav_msgs/Odometry` | published, every simulation step | Pose in `simulator_origin`, velocity in `<uav>/fcu`; child frame `<uav>/fcu`. |
| `/flightforge_simulator/<uav>/imu` | `sensor_msgs/Imu` | published, every simulation step | Frame `<uav>/fcu`. |
| `/flightforge_simulator/<uav>/rangefinder` | `sensor_msgs/Range` | published, every simulation step | Height over the model's ground (see [ground](mrs-uav-system.md#ground-landing-and-crashes)), frame `<uav>/garmin`. Not the FlightForge rangefinder sensor. |
| `/flightforge_simulator/<uav>/crashed` | `std_msgs/Bool` | published, latched | `true` once the UAV has crashed; `false` at start. See [crashes](mrs-uav-system.md#ground-landing-and-crashes). |
| `/flightforge_simulator/<uav>/attitude_rate_cmd` | `mrs_msgs/HwApiAttitudeRateCmd` | subscribed | The default command input. Other `..._cmd` topics (`actuators_cmd`, `control_group_cmd`, `attitude_cmd`, `acceleration_hdg_rate_cmd`, `acceleration_hdg_cmd`, `velocity_hdg_rate_cmd`, `velocity_hdg_cmd`, `position_cmd`, `tracker_cmd`) exist only when enabled under `subscribers/` (see [Configuration](configuration.md)). |

## Diagnostics

| Topic | Type | Rate | Content |
|---|---|---|---|
| `/diagnostics` | `diagnostic_msgs/DiagnosticArray` | 1 Hz, and at once on a crash | One status per UAV, named `flightforge_simulator: <uav>`, with the key `crashed`. Level `OK` and message `ok`, or `ERROR` and `crashed: <reason>`. |

## Sensor topics

Each configured sensor of a type creates the topics below, on every UAV. Cameras publish in the optical frame:
z forward, x right, y down, so a camera mounted with `rotation: 0` looks along the x axis of `<uav>/fcu`.

| Sensor | Topics | Type | `frame_id` | Rate |
|---|---|---|---|---|
| `rgb` | `/<uav>/rgb_<i>/image_raw`, `/<uav>/rgb_<i>/camera_info` | `sensor_msgs/Image` (`bgr8`), `sensor_msgs/CameraInfo` | `<uav>/rgb_<i>` | `rate` |
| `depth` | `/<uav>/depth_<i>/image_raw`, `.../camera_info` | `Image` (`16UC1`, millimetres; 0 invalid or too close, 65535 clamped), `CameraInfo` | `<uav>/depth_<i>` | `rate` |
| `instance_seg` | `/<uav>/instance_seg_<i>/image_raw`, `.../camera_info`, `.../labels` | `Image` (`32SC1`), `CameraInfo`, `mrs_uav_flightforge_simulator/msg/InstanceMap` | `<uav>/instance_seg_<i>` | `rate` |
| `fisheye` | `/<uav>/fisheye_<i>/image_raw`, `.../camera_info` | `Image` (`bgr8`), `CameraInfo` | `<uav>/fisheye_<i>` | `rate` |
| `stereo` | `/<uav>/stereo_<i>/left/image_raw`, `.../right/image_raw`, `.../left/camera_info`, `.../right/camera_info` | `Image` (`bgr8`), `CameraInfo` | `<uav>/stereo_<i>_left`, `<uav>/stereo_<i>_right` | `rate` |
| `event` | `/<uav>/event_<i>/events` | `event_camera_msgs/EventPacket` (encoding `evt3`) | `<uav>/event_<i>` | `rate`, packets of the events since the last one |
| `lidar` | `/<uav>/lidar_<i>/points`, `/<uav>/lidar_<i>/points_free` | `sensor_msgs/PointCloud2` | `<uav>/lidar_<i>` | `rate` |
| `rangefinder` | `/<uav>/rangefinder_<i>/range` | `sensor_msgs/Range` | `<uav>/rangefinder_<i>` | `rate` |

Details:

- **Image size**: `camera_info` carries the intrinsics the simulator reports for the camera (`K`, `D`, the
  distortion model, and `P` with the right eye's baseline term `-fx * baseline` for stereo). A frame whose size
  differs from `camera_info` is dropped with an error. The node warns when the simulator renders a size other
  than the configured one.
- **Instance segmentation**: a pixel's instance id is `R + (G << 8) + (B << 16)` of the simulator's colour, 0 for
  background. `labels` is latched (transient-local, depth 1) and published once, after the first frame, with the
  simulator's id to actor map; it is not republished when actors appear later.
- **Events**: `EventPacket` has `width`, `height`, `time_base` (the packet stamp in nanoseconds) and `evt3`
  encoded events; decode with `event_camera_codecs`. There is no `camera_info`. The node warns when the
  simulator reports dropped events.
- **Lidar points**: unorganised (`height` 1), `x`, `y`, `z` as `float32` in metres in the sensor frame, only
  rays that hit something, with optional `intensity` (`float32`, the hit material's class), `class_id`
  (`uint16`) and `instance_id` (`uint32`). Range noise from the `noise` config is applied to the points, not to
  `points_free`.
- **`points_free`**: published when `publish_free` is `true`; unit direction vectors in the sensor frame of the
  rays without a return of an organised scan. Empty for Livox scans.
- **Rangefinder**: measures along the x axis of its frame, in metres; `radiation_type` is `INFRARED`,
  `min_range` 0.1 m, `max_range` 30 m, and `+inf` when there is no return.

### Device topics

Devices from the `devices:` config publish under the device name `<type>_<k>` (`k` counts devices of the same
type) and a role:

| Role | Topics | Frame |
|---|---|---|
| `lidar` | `/<uav>/<type>_<k>/lidar/points`, `.../points_free` | `<uav>/<type>_<k>_lidar` |
| `rgb` | `/<uav>/<type>_<k>/rgb/image_raw`, `.../camera_info` | `<uav>/<type>_<k>_rgb` |
| `fisheye` | `/<uav>/<type>_<k>/fisheye/image_raw`, `.../camera_info` | `<uav>/<type>_<k>_fisheye` |
| `stereo` | `/<uav>/<type>_<k>/stereo/left/image_raw`, `.../right/image_raw`, and the two `camera_info` | `<uav>/<type>_<k>_stereo_left`, `..._stereo_right` |

For example `/uav1/livox_mid360_0/lidar/points` and `/uav1/realsense_d435i_0/stereo/left/image_raw`. Message
types match the sensors above.

## Subscribed topics

The simulator node subscribes to nothing from outside the MRS stack except the command topics under
`/flightforge_simulator/<uav>/` listed above, which the [hardware API plugin](mrs-uav-system.md) publishes.
The plugin itself subscribes to `/flightforge_simulator/<uav>/odom`, `imu` and `rangefinder`.

## Services

| Service | Type | Provided by | Meaning |
|---|---|---|---|
| `/flightforge_simulator/<uav>/set_mass` | `mrs_msgs/srv/Float64Srv` | multirotor model | Sets the UAV's mass (`value`). |
| `/flightforge_simulator/<uav>/set_ground_z` | `mrs_msgs/srv/Float64Srv` | multirotor model | Sets the height of the UAV's flat ground, m (`value`). |
| `/<uav>/hw_api/arming` | `std_srvs/srv/SetBool` | MRS hardware API | Arms (`true`) or disarms the simulated UAV. |
| `/<uav>/hw_api/offboard` | `std_srvs/srv/Trigger` | MRS hardware API | Switches to offboard subject to arming/input timeout. Current limitation: feedforward does not refresh the command timestamp, and a zero timestamp at sim time zero has an input-timeout edge case; see [Hardware API](mrs-uav-system.md#the-hardware-api-plugin). |

The package also defines `mrs_uav_flightforge_simulator/srv/SetOrientation` (request
`geometry_msgs/QuaternionStamped quaternion`, response `bool success`, `string message`) but the node does not
currently offer it.

Run-time parameters (`realtime_factor`, `paused`, ...) are changed through the node's parameters; see
[Configuration](configuration.md#run-time-parameters).

## `InstanceMap` message

`mrs_uav_flightforge_simulator/msg/InstanceMap`, published on `.../instance_seg_<i>/labels`:

| Field | Type | Meaning |
|---|---|---|
| `header` | `std_msgs/Header` | Stamp and frame of the instance frame it was read with. |
| `ids` | `uint32[]` | Instance ids as they appear in the image. |
| `actors` | `string[]` | The actor name for each id, same order. |
| `class_ids` | `uint16[]` | The class id for each id, same order. See [Segmentation](../../guide/sensors/segmentation.md). |

## TF

| Transform | Published by | Notes |
|---|---|---|
| `simulator_origin` to `<uav>/fcu` | dynamics, when `frames/fcu/publish_tf` is `true` | Off in the shipped configuration; the MRS estimation publishes the UAV's pose tree. |
| `<uav>/fcu` to `<uav>/garmin` | dynamics, when `frames/rangefinder/publish_tf` is `true` | 5 cm below the body, pitched 90 degrees (1.57 rad), looking down. |
| `<uav>/fcu` to each sensor frame | this node, once, as static transforms | From the sensor's `offset` and `rotation` (roll, pitch, yaw in degrees); for cameras, an extra rotation into the optical frame. Stereo eyes sit at plus and minus `baseline / 2` along y. |

`simulator_origin` is the ground frame: right-handed, z up, z = 0 on the floor under the level's spawn point.
