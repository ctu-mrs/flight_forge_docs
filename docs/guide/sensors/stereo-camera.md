---
title: Stereo camera
sidebar_position: 4
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

The stereo camera (`SensorType.STEREO_CAMERA`, id 5) is two pinhole cameras rendered on the same tick and returned together in one message with one stamp. The two eyes share resolution, field of view, intrinsics and distortion; each has its own mount, so any baseline and any relative rotation can be modelled.

![Left and right images of a stereo pair, slightly offset horizontally.](/img/shots/stereo-pair.jpg)

*Stereo camera pair over the lake in dead_spruce_forest at 17:15, HIGH quality, 960x540 per eye, 90 degree field of view, eyes at y = +0.06 m and y = -0.06 m (0.12 m baseline).*

:::warning A new stereo camera has a baseline of 0
Both eyes of a freshly created stereo camera sit at the same default mount, (0.25, 0, 0) m. Set `mount_left` and `mount_right` before using it, or add it through a [device](./devices.md) such as `realsense_d435i`, which places the eyes for you.
:::

## Configuration: `StereoCameraConfig`

Read-modify-write with `get_stereo_camera_config` / `set_stereo_camera_config`; the set op replaces the whole config.

| Field | Unit | Default | Meaning |
|---|---|---|---|
| `mount_left`, `mount_right` | Pose, m | both (0.25, 0, 0), identity | Each eye's pose relative to `base_link`, looking along its +x. |
| `fov` | deg | 90 | Horizontal field of view of both eyes. |
| `width`, `height` | px | 640, 480 | Per eye, 1 to 16384. |
| `capture_rate` | Hz, sim | 30 | Render rate while streaming; 0 every tick. |
| `intrinsics` | px | `use_custom` false | Shared by both eyes, OpenCV pixel convention. |
| `distortion` | | disabled | Brown-Conrady, shared by both eyes. |
| `encoding` | | JPEG, quality 90 | As for the [RGB camera](./rgb-camera.md). |
| `enable_hdr` | bool | off | HDR final colour instead of LDR. |
| `enable_temporal_aa` | bool | off | Temporal anti-aliasing. |
| `enable_raytracing` | bool | off | Use ray tracing where the project has it. |
| `show_debug_camera` | bool | false | Marker meshes at both eyes. |

**Baseline** is the distance between the two mounts. `get_camera_info` returns one `CameraInfo` per eye (`eye = LEFT`/`RIGHT`) with `baseline_m` filled in and each eye's own `mount`.

**`add_sensor` pose.** A pose given to `add_sensor` places the **left** eye; the right eye keeps its offset and rotation relative to the left. Since a new camera has both eyes together, set the eyes through the config.

A conventional rig with the eyes 12 cm apart, 25 cm ahead of the base: left at (0.25, +0.06, 0), right at (0.25, −0.06, 0) (y points left).

## Output: `StereoCameraDataResponse`

`stamp` (s, sim, shared by both images), `left` and `right` `Image`s, each encoded like an [RGB camera](./rgb-camera.md) image (JPEG → `RGB8`, PNG → `RGBA8`, raw → `BGRA8`).

<Tabs groupId="client">
<TabItem value="python" label="Python">

```python
from flightforge import Pose, SensorType, Simulator

sim = Simulator()
uav = sim.spawn_robot((0.0, 0.0, 2.0), "x500")
stereo = uav.add_sensor(SensorType.STEREO_CAMERA)

uav.set_stereo_camera_config(sensor_id=stereo,
                             mount_left=Pose((0.25, 0.06, 0.0)),
                             mount_right=Pose((0.25, -0.06, 0.0)),
                             width=752, height=480, fov=90.0, capture_rate=20.0)

left, right, stamp = uav.stereo(stereo)            # two (H, W, 3) uint8 RGB arrays
for eye in uav.camera_info(stereo):
    print(eye["eye"], eye["baseline_m"], eye["K"])
```

</TabItem>
<TabItem value="cpp" label="C++">

```cpp
const auto stereo = uav.AddSensor(wire::SensorType::STEREO_CAMERA);

auto config = uav.GetStereoCameraConfig(*stereo);
config->mount_left  = std::make_unique<wire::Pose>(wire::Vec3(0.25, 0.06, 0.0), wire::Quat(0.0, 0.0, 0.0, 1.0));
config->mount_right = std::make_unique<wire::Pose>(wire::Vec3(0.25, -0.06, 0.0), wire::Quat(0.0, 0.0, 0.0, 1.0));
config->width  = 752;
config->height = 480;
uav.SetStereoCameraConfig(*config, *stereo);

const auto pair = uav.GetStereoCameraData(*stereo);   // pair->left, pair->right, pair->stamp
```

</TabItem>
<TabItem value="ros" label="ROS 2">

```yaml
sensors:
  stereo:
    n_sensors: 1
    default:
      rate: 10.0
      width: 640
      height: 480
      fov: 90.0
      baseline: 0.075                              # m; eyes at +-baseline/2 along y around offset
      offset: {x: 0.3, y: 0.0, z: 0.0}
      rotation: {roll: 0.0, pitch: 20.0, yaw: 0.0}
      enable_hdr: true
      enable_temporal_aa: true
      enable_raytracing: true
```

Publishes `/<uav>/stereo_<i>/left/image_raw`, `right/image_raw`, `left/camera_info` and `right/camera_info`, frames `<uav>/stereo_<i>_left` and `_right`. The right `CameraInfo` carries the baseline in its projection matrix.

</TabItem>
</Tabs>

## Performance

Two full scene renders per frame, roughly twice the cost of one RGB camera of the same resolution. The look and render resolution follow the viewport like the RGB camera's, see [Look](./rgb-camera.md#look).

## Limitations

- No noise or rolling shutter (those exist on the [RGB camera](./rgb-camera.md) only).
- Both eyes share one set of intrinsics and distortion.
- No disparity or depth output; compute it from the pair, or add a [depth camera](./depth-camera.md) at the left eye.
