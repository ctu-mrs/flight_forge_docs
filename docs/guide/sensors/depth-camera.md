---
title: Depth camera
sidebar_position: 3
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

The depth camera (`SensorType.DEPTH_CAMERA`, id 9) renders Unreal's scene depth through a pinhole camera and returns it as a 16-bit image in **millimetres**, the convention of Kinect- and RealSense-style drivers. It is ideal, noise-free depth: there is no stereo matching, time-of-flight or speckle model.

![Depth image in the turbo colormap with a colour bar in metres.](/img/shots/depth.png)

*Depth camera frame in dead_spruce_forest at 17:15, 1280x720, 90 degrees, turbo colormap from 3 to 65 m with everything beyond 65 m (lake, hills, sky) shown at the top colour, cropped at the top.*

## Configuration

The depth camera uses the RGB camera's config table (`RgbCameraConfig`) through `get_rgb_camera_config`/`set_rgb_camera_config` **with the depth camera's `sensor_id`**. Without an id those ops go to the RGB camera instead.

| Field | Unit | Default | Used |
|---|---|---|---|
| `mount` | Pose, m | (0, 0, 0), identity | yes |
| `fov` | deg, horizontal | 90 | yes |
| `width`, `height` | px | 640, 480 | yes |
| `capture_rate` | Hz, sim | 30 | yes |
| `intrinsics` | px | `use_custom` false | yes, so the depth image can share an RGB camera's calibration |
| `show_debug_camera` | bool | false | yes |
| `distortion` | | | **ignored**: depth is never distorted, and `get_camera_info` reports zero distortion for it |
| `encoding`, `noise`, `rolling_shutter`, `exposure`, `lens`, HDR, AA, ray tracing, motion blur | | | ignored |

:::warning Set a mount
The default mount is the base link origin, inside the airframe. Mount the camera where it should look from, for example where your RGB camera is, with `add_sensor`'s `pose` or the config's `mount`.
:::

## Output: `DepthCameraDataResponse`

`stamp` (s, sim) and an `Image` with `format = MONO16`, `compression = NONE`: `width × height` little-endian uint16, top row first.

| Value | Meaning |
|---|---|
| 1 … 65534 | Depth in mm |
| 0 | Invalid or too close (in front of the renderer's near plane) |
| 65535 | 65.535 m or farther, including the sky |

Depth is **z-depth**: the distance along the camera's optical axis, not the Euclidean range to the point. To back-project pixel (u, v) with depth d: X = (u − cx)·d/fx, Y = (v − cy)·d/fy, Z = d in the optical frame, with `fx, fy, cx, cy` from [`get_camera_info`](./overview.md).

Depth is rendered into a 16-bit float target in centimetres before conversion, so its resolution coarsens with distance: 0.05 to 0.1 % of the depth (steps of 0.5 cm at 10 m, 2 cm at 30 m, 4 cm beyond 41 m).

<Tabs groupId="client">
<TabItem value="python" label="Python">

```python
from flightforge import Pose, SensorType, Simulator

sim = Simulator()
uav = sim.spawn_robot((0.0, 0.0, 2.0), "x500")
depth_id = uav.add_sensor(SensorType.DEPTH_CAMERA, Pose.at(0.25, 0.0, 0.0))
uav.set_rgb_camera_config(sensor_id=depth_id, width=848, height=480, fov=87.0, capture_rate=15.0)

mm, stamp = uav.depth(depth_id)          # (480, 848) uint16
valid = (mm > 0) & (mm < 65535)
metres = mm.astype("float32") / 1000.0
```

</TabItem>
<TabItem value="cpp" label="C++">

```cpp
const auto depth_id = uav.AddSensor(wire::SensorType::DEPTH_CAMERA, Pose::At(0.25, 0.0, 0.0));

auto config = uav.GetRgbCameraConfig(*depth_id);
config->width  = 848;
config->height = 480;
uav.SetRgbCameraConfig(*config, *depth_id);

const auto depth = uav.GetDepthCameraData(*depth_id);   // depth->mm: width*height uint16
```

</TabItem>
<TabItem value="ros" label="ROS 2">

```yaml
sensors:
  depth:
    n_sensors: 1
    default:
      rate: 5.0
      width: 640
      height: 480
      fov: 120.0
      offset: {x: 0.14, y: 0.0, z: 0.0}
      rotation: {roll: 0.0, pitch: 0.0, yaw: 0.0}
```

Publishes `sensor_msgs/Image` with encoding `16UC1` (mm) on `/<uav>/depth_<i>/image_raw` and `CameraInfo` on `/<uav>/depth_<i>/camera_info`.

</TabItem>
</Tabs>

## Performance

The cheapest camera: one depth-only render, no anti-aliasing, no ray tracing, no encoding. Prefer it to RGB where depth is all you need.

## Limitations

- No sensor noise, holes, multipath or stereo artefacts.
- No lens distortion.
- Maximum 65.535 m; precision limited as described above.
- To pair depth with colour, give both cameras the same mount, resolution and intrinsics; there is no registered RGB-D sensor type.
