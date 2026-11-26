---
title: Overview
sidebar_position: 1
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

Sensors are attached to a [robot](../concepts/robots.md) and read over the wire with per-type ops. A robot can carry any number of sensors of any type; each gets a `sensor_id`. Preconfigured real-world sensor rigs (a RealSense, a Livox Mid-360, ...) are added in one call as [devices](./devices.md).

![RGB, depth, instance segmentation, fisheye, stereo and lidar views of the same scene.](/img/shots/sensors-overview.jpg)

*One x500 pose by the lake in dead_spruce_forest at 17:15 (-505, 0, 12 m, yaw 3.14, pitch 0.22 rad), HIGH quality, ON_DEMAND capture: RGB, depth and instance segmentation 1280x720 at 90 degrees (depth capped at 65 m and cropped), fisheye 720x720 at 180 degrees, stereo left eye 960x540 with a 0.12 m baseline, and a 2048x128 raster lidar (range 80 m) coloured by height.*

## Sensor types

| `SensorType` | Id | Simulates | Read op | Config op | Page |
|---|---|---|---|---|---|
| `RGB_CAMERA` | 0 | Colour pinhole camera with optional distortion, noise, rolling shutter | `get_rgb_camera_data` | `get/set_rgb_camera_config` | [RGB camera](./rgb-camera.md) |
| `LIDAR` | 1 | Raster (spinning) lidar, or a Livox non-repetitive pattern | `get_lidar_scan` | `get/set_lidar_config` | [Lidar](./lidar.md) |
| `RANGEFINDER` | 2 | Single-beam range sensor | `get_rangefinder_data` | none | [Rangefinder](./rangefinder.md) |
| `STEREO_CAMERA` | 5 | Two synchronised pinhole cameras | `get_stereo_camera_data` | `get/set_stereo_camera_config` | [Stereo camera](./stereo-camera.md) |
| `EVENT_CAMERA` | 6 | Event (DVS) camera, GPU pixel model | `get_event_camera_data` | `get/set_event_camera_config` | [Event camera](./event-camera.md) |
| `FISHEYE_CAMERA` | 7 | Wide-angle camera up to 220°, four lens models | `get_fisheye_camera_data` | `get/set_fisheye_camera_config` | [Fisheye camera](./fisheye-camera.md) |
| `INSTANCE_SEG_CAMERA` | 8 | Per-pixel instance and class ids | `get_instance_seg_data`, `get_instance_seg_map` | rgb config | [Segmentation](./segmentation.md) |
| `DEPTH_CAMERA` | 9 | Depth image, uint16 millimetres | `get_depth_camera_data` | rgb config | [Depth camera](./depth-camera.md) |

Ids 3 and 4 are retired (3 was a separate Livox type, now `LidarConfig.livox`; 4 was the legacy stencil segmentation camera, removed in 1.5). The depth and instance-segmentation cameras have no config table of their own: they use the RGB camera's (`RgbCameraConfig`), addressed by their `sensor_id`. Wire details for every op are in [sensor ops](../../api/sensor-ops.md).

## Adding, listing and removing

- `add_sensor` (`AddSensorRequest`): `type`, an optional `pose` relative to the base link, and `link`/`mount`. Returns the new `sensor_id`.
- `list_sensors`: one `SensorInfo` (`id`, `type`, `link`) per sensor.
- `remove_sensor`: needs `sensor_id`. A request already running on that sensor finishes first; later ones fail with "sensor N was removed".

**Link and mount.** In 1.x every sensor sits on `base_link`: leave `link` empty (or set it to `base_link`) and leave `mount` empty. Any other link or a mount name is rejected, because robots have no other links that carry sensors and no mounts yet.

**Pose.** The `pose` is the sensor's mount relative to the base link, in metres, in the base link frame (x forward, y left, z up), with the sensor looking along its own +x. It overwrites the mount in the sensor's config (`mount`, or `mount_left` for stereo, where the right eye keeps its offset from the left). Without a pose the sensor keeps its type's default mount (table below). You can move a sensor later through its config's `mount` field.

## Addressing a sensor: `sensor_id`

Every sensor op is a robot op plus an optional `sensor_id`:

- **With `sensor_id`**, the op goes to that sensor. Data ops must match the sensor's type (the lidar op also serves a Livox lidar); the RGB config ops also accept a depth or instance-segmentation camera.
- **Without `sensor_id`** (`-1` in the Python and C++ clients), the op goes to the robot's **default sensor of that type**: the first one created. If the robot has none, the simulator **creates one on the spot** with default settings.

So a freshly spawned robot has **no sensors** — `list_sensors` and `get_camera_info` return nothing — and the first `get_rgb_camera_data` without an id creates an RGB camera at its default mount. Ids are per robot, start at 0 and are never reused.

:::note
If you remove a robot's default sensor of some type, the next un-addressed op of that type creates a new one, even if other sensors of that type remain. Address sensors by id once you add more than one.
:::

<Tabs groupId="client">
<TabItem value="python" label="Python">

```python
from flightforge import Pose, SensorType, Simulator

sim = Simulator()
uav = sim.spawn_robot((0.0, 0.0, 2.0), "x500")

down = uav.add_sensor(SensorType.RGB_CAMERA, Pose.from_rpy((0.1, 0.0, -0.05), pitch=1.5708))
lidar = uav.add_sensor(SensorType.LIDAR, Pose.at(0.0, 0.0, 0.12))

print(uav.sensors())             # [SensorInfo(id=0, type=0, link='base_link'), ...]
image, stamp = uav.rgb(down)     # by id
front, _ = uav.rgb()             # the default RGB camera: here sensor `down`, the first one added
uav.remove_sensor(lidar)
```

</TabItem>
<TabItem value="cpp" label="C++">

```cpp
using namespace flightforge;

RobotClient uav(sim.SharedConnection(), robot_id);

const auto lidar = uav.AddSensor(wire::SensorType::LIDAR, Pose::At(0.0, 0.0, 0.12));
const auto cam   = uav.AddSensor(wire::SensorType::RGB_CAMERA, Pose::At(0.25, 0.0, 0.0));

for (const auto& s : *uav.ListSensors()) { /* s.id, s.type, s.link */ }

const auto image = uav.GetRgbCameraData(*cam);
uav.RemoveSensor(*lidar);
```

</TabItem>
<TabItem value="ros" label="ROS 2">

The ROS node adds sensors at start-up from the `sensors:` block of its config. Each type takes `n_sensors` instances; `sensor_<i>` overrides keys of the type's `default` block. Topics are `/<uav>/<type>_<i>/...`, TF frames `<uav>/<type>_<i>`.

```yaml
mrs_uav_flightforge_simulator:
  sensors:
    rgb:
      n_sensors: 1
      default:
        rate: 30.0                                    # Hz
        width: 640
        height: 480
        fov: 120.0                                    # deg
        offset: {x: 0.14, y: 0.0, z: 0.0}             # m
        rotation: {roll: 0.0, pitch: 0.0, yaw: 0.0}   # deg
```

Type keys: `rgb`, `depth`, `instance_seg`, `fisheye`, `stereo`, `event`, `lidar`, `rangefinder`. See [ROS configuration](../../clients/ros/configuration.md) and [topics](../../clients/ros/topics-and-services.md).

</TabItem>
</Tabs>

## Defaults of a new sensor

| Type | Resolution / grid | FOV | Default mount (m, base link frame) | Rate |
|---|---|---|---|---|
| RGB | 640 × 480 | 90° horizontal | (0.25, 0, 0) | `capture_rate` 30 Hz |
| Depth | 640 × 480 | 90° | (0, 0, 0) | 30 Hz |
| Instance segmentation | 640 × 480 | 90° | (0.25, 0, 0) | 30 Hz |
| Stereo | 640 × 480 per eye | 90° | both eyes at (0.25, 0, 0): **baseline 0** | 30 Hz |
| Fisheye | 640 × 640 | 180°, equidistant | (0.25, 0, 0) | 30 Hz |
| Event | 640 × 480 | 90° | (0.25, 0, 0) | every tick while streaming |
| Lidar | 2048 × 128 rays | 360° × (+52° / −7°) | (0, 0, 0) | `frequency` 10 Hz, range 10 m |
| Rangefinder | 1 beam | straight down | (0, 0, −0.1) | per read, range 30 m |

All cameras look along the base link's +x unless mounted otherwise. Give the depth camera a mount: at the origin they sit inside the airframe.

## Capture rate and cost

Cameras render on the GPU through Unreal scene captures; the lidar and rangefinder trace rays on the CPU.

**When cameras render.** In the default capture mode (`ALL_FRAMES`, see [sim ops](../../api/sim-ops.md)) a camera starts streaming on its first read and renders on the first tick at or after each `1 / capture_rate` of **simulated** time; a read returns the newest finished frame with the stamp of the tick it was rendered on. `capture_rate = 0` renders every tick. If nobody reads a camera for 1 s of wall time it stops rendering (in lockstep it keeps streaming once read). In `ON_DEMAND` mode every read renders a fresh frame and waits for it. The event camera has no `capture_rate`: it runs every tick while streaming.

:::tip Set `capture_rate` to the rate you read at
`capture_rate` applies to RGB, depth, both segmentation cameras, stereo and fisheye (and to cameras created by a device). Rendering faster than you read only costs GPU time.
:::

**Relative cost.** Indicative, they vary with world and graphics quality:

- RGB and depth cost one scene render each; depth is the cheapest camera.
- Stereo renders the scene twice; the fisheye renders it **five times** (front, left, right, up, down) and is the most expensive camera.
- Instance segmentation adds a dedicated mesh pass and answers slower than RGB.
- The raster lidar traces `horizontal_rays × vertical_rays` rays per scan across all CPU cores; the default 2048 × 128 = 262,144 rays costs on the order of 5 to 25 ms of game-thread time per scan. Lower the ray count if you don't need it, and read no faster than `frequency` (faster reads get the previous scan back, see [lidar](./lidar.md)).

The first read of a new camera can take up to about 2 s on a heavy world (shader warm-up) and may fail with "... has no frame yet"; retry it. See also [Performance](../performance.md).

## Camera intrinsics: `get_camera_info`

`get_camera_info` (`GetCameraInfoRequest`) returns the calibration of a camera, or of **every camera the robot has** when `sensor_id` is absent (stereo cameras give one entry per eye). Each `CameraInfo` carries:

| Field | Meaning |
|---|---|
| `sensor_id`, `sensor_type`, `eye` | Which camera, and `LEFT`/`RIGHT` for stereo. |
| `width`, `height` | px |
| `projection` | `PINHOLE`, `FISHEYE_EQUIDISTANT`, `FISHEYE_EQUISOLID`, `FISHEYE_STEREOGRAPHIC`, `FISHEYE_KANNALA_BRANDT` |
| `fx`, `fy`, `cx`, `cy` | px, OpenCV pixel convention (a centred camera has `cx = W/2 − 0.5`); for a fisheye `f` is px per radian of θ |
| `distortion_model`, `d` | `plumb_bob` with `k1 k2 p1 p2 k3`, or `equidistant` with `k1 k2 k3 k4` for every fisheye; never empty |
| `fov` | deg; pinhole horizontal, fisheye the image circle |
| `link`, `mount` | `base_link` and the camera pose relative to it |
| `baseline_m` | m, stereo |
| `readout_time` | s, 0 for a global shutter |

The optical frame follows the ROS convention relative to the mount: optical z = mount x, optical x = −mount y, optical y = −mount z.

<Tabs groupId="client">
<TabItem value="python" label="Python">

```python
for cam in uav.camera_info():
    print(cam["sensor_id"], cam["projection"], cam["K"], cam["D"], cam["size"])
```

</TabItem>
<TabItem value="cpp" label="C++">

```cpp
for (const auto& cam : *uav.GetCameraInfo()) {
  // cam.fx, cam.fy, cam.cx, cam.cy, cam.d, cam.distortion_model, cam.baseline_m
}
```

</TabItem>
<TabItem value="ros" label="ROS 2">

Every camera publishes `sensor_msgs/CameraInfo` on `/<uav>/<camera>/camera_info` (stereo: `left/camera_info`, `right/camera_info`).

</TabItem>
</Tabs>
