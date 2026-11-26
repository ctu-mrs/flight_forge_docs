---
title: RGB camera
sidebar_position: 2
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

The RGB camera (`SensorType.RGB_CAMERA`, id 0) renders the scene through an Unreal scene capture as an ideal pinhole camera, then optionally applies a real camera's imperfections: Brown-Conrady lens distortion, a rolling shutter, sensor noise, manual exposure and lens effects. Its calibration is exact and available through [`get_camera_info`](./overview.md), which makes it suitable for visual odometry and calibration work.

![Frame from the RGB camera of a hovering UAV over an airfield.](/img/shots/rgb-camera.jpg)

*RGB camera frame over the lake in dead_spruce_forest at 17:15, HIGH quality, 1280x720, 90 degree field of view, mounted at (0.25, 0, 0) on an x500 hovering at 12 m.*

## Configuration: `RgbCameraConfig`

Read it with `get_rgb_camera_config`, change fields, send it back with `set_rgb_camera_config`. The set op **replaces the whole config**, so always read-modify-write; a table built from scratch has `fov = 0` and `width = 0` and is rejected. The Python client does the read-modify-write for you.

| Field | Unit | Default | Meaning |
|---|---|---|---|
| `mount` | Pose, m | (0.25, 0, 0), identity | Camera pose relative to `base_link`; the camera looks along the mount's +x. |
| `fov` | deg | 90 | Horizontal field of view, in (0, 180). Ignored for the projection when custom intrinsics are on. |
| `width`, `height` | px | 640, 480 | 1 to 16384 each. |
| `capture_rate` | Hz, sim | 30 | Render rate while streaming; 0 renders every tick. See [capture rate](./overview.md). |
| `encoding.compression` | | `JPEG` | `JPEG`, `PNG` or `NONE` (raw). |
| `encoding.quality` | 1–100 | 90 | JPEG only. |
| `enable_hdr` | bool | true | Render to a float target and tone-map, instead of the 8-bit final colour. |
| `enable_temporal_aa` | bool | true | Temporal anti-aliasing. |
| `enable_raytracing` | bool | true | Use ray tracing where the project has it enabled. |
| `enable_motion_blur` | bool | true | Motion blur. |
| `motion_blur_amount` | 0–1 | 1.0 | Unreal motion blur amount. |
| `motion_blur_distortion` | % of screen | 50 | Maximum blur length (Unreal's motion blur max). |
| `show_debug_camera` | bool | false | Show a marker mesh at the camera in the world. |
| `intrinsics` | | `use_custom` false | `use_custom`, `fx`, `fy`, `cx`, `cy` in px, OpenCV pixel convention. With `use_custom` the projection is built from these (off-centre principal points allowed) and `fov` no longer drives it. Reading the config always returns the effective values. |
| `distortion` | | disabled | `enable`, `k1`, `k2`, `k3`, `p1`, `p2`: Brown-Conrady, OpenCV convention, on the same normalised coordinates as the intrinsics. The scene is rendered with overscan so barrel distortion pulls in real content at the borders. |
| `noise` | | disabled | `enable`; per-pixel σ = √(`shot_scale` · signal + `read_sigma`²) with signal in [0, 1] (defaults `shot_scale` 0.0002, `read_sigma` 0.003), plus per-row banding `row_sigma` (default 0). |
| `rolling_shutter` | | disabled | `enable`, `readout_time` (s, top row to bottom, default 0.03). First order: rows are shifted by the camera's rotation during readout; translation is not modelled. |
| `exposure` | | auto | `manual`; with it, `shutter_time` (s, default 1/120), `iso` (default 100) and `ev_compensation` (EV) replace auto-exposure, and `lens.fstop` applies. |
| `lens` | | | `fstop` (default 4), `focal_distance` (m, ≤ 0 disables depth of field, default 0), `sensor_width_mm` (default 23.76), `vignette_intensity`, `chromatic_aberration`, `bloom_intensity` and `lens_flare_intensity` (each default -1: below 0 keeps the world's value, as the viewport shows it), `white_temp` (K, ≤ 0 keeps the engine default) and `white_tint`, `motion_blur_from_shutter` (blur length from shutter time / frame time, manual exposure only). |

### Look

RGB, stereo and fisheye cameras match the main viewport's look (post-process chain, Lumen, screen percentage) at every scalability level. The render resolution follows the viewport's screen percentage (50, 71, 87, 100 and 100 % from `low` to `cinematic`), or the console variable `FlightForge.Camera.ScreenPercentage`: a percentage of the image, upscaled by the anti-aliasing method; 0 (default) keeps the viewport's. `-FlightForgeCameraScreenPercentage=<pct>` sets it from the command line. Depth, segmentation and other non-look captures always render at 100 %. See [Performance](../performance.md).

To compare a camera against what the viewport draws from the same pose, [`get_viewport_image`](../../api/sim-ops.md#get_viewport_image) with the robot and the camera's `sensor_id` (and `view` for a stereo eye or fisheye face) puts the main viewport on that camera's pose, field of view and image size and returns its next frame; `release` gives the viewport its own view back. It is refused when the main viewport is off (the no-viewport mode). In Python: `viewport_image(robot, sensor_id)` and `release_viewport()`.

## Output: `RgbCameraDataResponse`

`stamp` (s, simulated time of the render) and an `Image`:

| `encoding.compression` | `Image.compression` | Decoded `format` | Notes |
|---|---|---|---|
| `JPEG` (default) | `JPEG` | `RGB8` | Smallest and fastest to encode. |
| `PNG` | `PNG` | `RGBA8` | Lossless; costs tens of ms per frame to encode. |
| `NONE` | `NONE` | `BGRA8` | Raw rows, top row first; the largest message. |

The Python client decodes any of these to an `(H, W, 3)` uint8 RGB array.

<Tabs groupId="client">
<TabItem value="python" label="Python">

```python
from flightforge import Compression, Pose, SensorType, Simulator

sim = Simulator()
uav = sim.spawn_robot((0.0, 0.0, 2.0), "x500")
cam = uav.add_sensor(SensorType.RGB_CAMERA, Pose.at(0.2, 0.0, 0.05))

uav.set_rgb_camera_config(sensor_id=cam, width=1280, height=720, fov=100.0, capture_rate=15.0,
                          encoding=dict(compression=Compression.PNG))
uav.set_camera_distortion(k1=-0.28, k2=0.07, p1=1e-4, p2=-2e-4, sensor_id=cam)
uav.set_camera_noise(sensor_id=cam)
uav.set_rolling_shutter(readout_time=0.02, sensor_id=cam)

image, stamp = uav.rgb(cam)              # (720, 1280, 3) uint8 RGB, sim s
K, size = uav.camera_intrinsics(cam)     # effective 3x3 K and (width, height)
```

</TabItem>
<TabItem value="cpp" label="C++">

```cpp
using namespace flightforge;

const auto cam = uav.AddSensor(wire::SensorType::RGB_CAMERA, Pose::At(0.2, 0.0, 0.05));

auto config = uav.GetRgbCameraConfig(*cam);
config->width        = 1280;
config->height       = 720;
config->fov          = 100.0;
config->capture_rate = 15.0;
config->encoding     = std::make_unique<wire::ImageEncodingT>();
config->encoding->compression = wire::Compression::NONE;
uav.SetRgbCameraConfig(*config, *cam);

const auto image = uav.GetRgbCameraData(*cam);   // image->data: BGRA8 rows, image->stamp
```

</TabItem>
<TabItem value="ros" label="ROS 2">

```yaml
sensors:
  rgb:
    n_sensors: 1
    default:
      rate: 30.0                                  # Hz, also the capture_rate
      width: 640
      height: 480
      fov: 120.0                                  # deg
      offset: {x: 0.14, y: 0.0, z: 0.0}           # m
      rotation: {roll: 0.0, pitch: 0.0, yaw: 0.0} # deg
      enable_hdr: true
      enable_temporal_aa: true
      enable_raytracing: true
      enable_motion_blur: true
      motion_blur_amount: 0.5
      motion_blur_distortion: 50.0
```

Publishes `sensor_msgs/Image` (`bgr8`) on `/<uav>/rgb_<i>/image_raw` and `sensor_msgs/CameraInfo` on `/<uav>/rgb_<i>/camera_info`, frame `<uav>/rgb_<i>`.

</TabItem>
</Tabs>

## Performance

One scene render per frame at `capture_rate`. Resolution, ray tracing, HDR and the world's graphics quality dominate the cost; distortion, noise and rolling shutter run on the CPU when the frame is served, and the codec adds its own time (JPEG is cheap, PNG is not). See [capture rate and cost](./overview.md).

## Limitations

- The rolling shutter models rotation only.
- Exposure and post-processing follow Unreal's camera model; the HDR path tone-maps with a filmic curve by default (the console variable `FlightForge.Camera.FilmicToneCurve 0` switches to a linear response with hard clipping).
- With [mutual visibility](../concepts/robots.md) off, other robots are hidden only from RGB cameras that existed when they spawned.
