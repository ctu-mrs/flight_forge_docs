---
title: Fisheye camera
sidebar_position: 5
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

The fisheye camera (`SensorType.FISHEYE_CAMERA`, id 7) produces wide-angle images up to **220°**. It renders five 95° pinhole views around the camera (front, left, right, up, down) and resamples them per pixel through the chosen lens model, so the projection is exact rather than a post-hoc warp of a single wide render. Pixels outside the image circle are black.

![Circular 180 degree fisheye image with the airframe arms visible at the top.](/img/shots/fisheye.jpg)

*Fisheye camera frame in dead_spruce_forest at 17:15, HIGH quality, 720x720, 180 degree field of view, mounted at (0.25, 0, 0).*

## Lens models

`lens` (`FisheyeLens`) selects how the angle θ from the optical axis maps to the radius r in the image:

| `FisheyeLens` | Mapping | Typical use |
|---|---|---|
| `EQUIDISTANT` (0, default) | r = f · θ | Most fisheye lenses, Kalibr `equidistant` |
| `EQUISOLID` (1) | r = 2f · sin(θ/2) | Equal-area lenses |
| `STEREOGRAPHIC` (2) | r = 2f · tan(θ/2) | Conformal lenses |
| `KANNALA_BRANDT` (3) | r = f · θ · (1 + k1·θ² + k2·θ⁴ + k3·θ⁶ + k4·θ⁸) | A real calibration: OpenCV `fisheye`, Kalibr `pinhole-equi` |

Without custom intrinsics the focal length is fitted so that θ = `fov`/2 lands on the image circle, centred in the image. The circle touches the **short side** of the image, or the **corners** with `full_frame = true` (a full-frame fisheye with no black border).

With `intrinsics.use_custom = true`, `fx`, `fy` are pixels per radian of θ and `cx`, `cy` the principal point (OpenCV convention); `fov` then only caps the rendered angle. This is how to reproduce a calibrated lens, for example with Kannala-Brandt coefficients from Kalibr.

## Configuration: `FisheyeCameraConfig`

| Field | Unit | Default | Meaning |
|---|---|---|---|
| `mount` | Pose, m | (0.25, 0, 0), identity | Relative to `base_link`; the optical axis is the mount's +x. |
| `fov` | deg | 180 | Full angle of the image circle, clamped to 10–220. |
| `width`, `height` | px | 640, 640 | 1 to 16384. |
| `lens` | `FisheyeLens` | `EQUIDISTANT` | See above. |
| `full_frame` | bool | false | Fit the image circle to the corners instead of the short side. |
| `intrinsics` | px, px/rad | `use_custom` false | Custom calibration, see above. |
| `kb_k1` … `kb_k4` | | 0 | Kannala-Brandt coefficients, used with `KANNALA_BRANDT` only. |
| `capture_rate` | Hz, sim | 30 | Render rate while streaming; 0 every tick. |
| `encoding` | | JPEG, quality 90 | As for the [RGB camera](./rgb-camera.md). |
| `show_debug_camera` | bool | false | Marker mesh at the camera. |

The five internal views are square, with a side of half the longer image side rounded up to a power of two and clamped to 256–1024 px.

`get_camera_info` reports a fisheye with its `projection` (`FISHEYE_*`), `fx`/`fy` in px per radian, and `distortion_model = equidistant` with four coefficients. Equisolid and stereographic projections are represented by **four-coefficient truncated Taylor approximations** (through θ⁹), not exact algebraic equivalents of their closed forms. OpenCV-compatible tools can consume them, but expect series-truncation error near wide-angle extremes.

## Output: `FisheyeCameraDataResponse`

`stamp` (s, sim) and one `Image`, encoded like an [RGB camera](./rgb-camera.md) image.

<Tabs groupId="client">
<TabItem value="python" label="Python">

```python
from flightforge import FisheyeLens, Pose, SensorType, Simulator

sim = Simulator()
uav = sim.spawn_robot((0.0, 0.0, 2.0), "x500")
fe = uav.add_sensor(SensorType.FISHEYE_CAMERA, Pose.from_rpy((0.1, 0.0, 0.0), pitch=-0.5))

uav.set_fisheye_camera_config(sensor_id=fe, width=1024, height=1024, fov=200.0,
                              lens=FisheyeLens.EQUISOLID, capture_rate=10.0)
image, stamp = uav.fisheye(fe)

# a Kalibr / OpenCV fisheye calibration
uav.set_fisheye_calibration(fx=285.7, fy=285.9, cx=422.1, cy=399.6,
                            k=(-0.0074, 0.0436, -0.0405, 0.0077), fov_deg=190.0, sensor_id=fe)
```

</TabItem>
<TabItem value="cpp" label="C++">

```cpp
const auto fe = uav.AddSensor(wire::SensorType::FISHEYE_CAMERA, Pose::At(0.1, 0.0, 0.0));

auto config = uav.GetFisheyeCameraConfig(*fe);
config->width  = 1024;
config->height = 1024;
config->fov    = 200.0;
config->lens   = wire::FisheyeLens::EQUISOLID;
uav.SetFisheyeCameraConfig(*config, *fe);

const auto image = uav.GetFisheyeCameraData(*fe);
```

</TabItem>
<TabItem value="ros" label="ROS 2">

```yaml
sensors:
  fisheye:
    n_sensors: 1
    default:
      rate: 10.0
      width: 640
      height: 640
      fov: 180.0
      lens_model: 0          # 0 equidistant, 1 equisolid, 2 stereographic, 3 kannala-brandt
      full_frame: false
      offset: {x: 0.1, y: 0.0, z: 0.0}
      rotation: {roll: 0.0, pitch: 0.0, yaw: 0.0}
```

Publishes `/<uav>/fisheye_<i>/image_raw` and `/<uav>/fisheye_<i>/camera_info`.

</TabItem>
</Tabs>

## Performance

Five scene renders per frame: the most expensive camera. Keep `capture_rate` at the rate you read, and prefer a pinhole camera when the field of view allows it. The render resolution follows the viewport like the RGB camera's, see [Look](./rgb-camera.md#look).

## Limitations

- No rear view: the field of view tops out at 220°.
- No sensor noise, rolling shutter, exposure or lens-effect controls (those exist on the [RGB camera](./rgb-camera.md)); post effects are adjusted per view to avoid seams, so the look differs slightly from an RGB camera.
- Distortion beyond the four lens models (e.g. tangential terms) is not modelled.
