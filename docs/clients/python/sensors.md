---
title: Reading sensors
sidebar_position: 4
---

Every sensor read is a `Robot` method that takes an optional `sensor_id`. The default `-1` addresses the robot's
first sensor of that type and creates one on first use; pass the id from `add_sensor` or `add_device` to read a
specific one. Stamps are simulated seconds. What each sensor models is in the
[Sensors](../../guide/sensors/overview.md) guide.

| Sensor | Call | Returns |
|---|---|---|
| RGB camera | `rgb(sensor_id=-1, decode=True)` | `(image, stamp)`, image (H, W, 3) `uint8` RGB |
| Stereo camera | `stereo(sensor_id=-1, decode=True)` | `(left, right, stamp)`, each (H, W, 3) `uint8` RGB |
| Fisheye camera | `fisheye(sensor_id=-1, decode=True)` | `(image, stamp)`, (H, W, 3) `uint8` RGB |
| Depth camera | `depth(sensor_id=-1)` | `(depth, stamp)`, (H, W) `uint16` mm |
| Instance segmentation | `instance_segmentation(sensor_id=-1)` | `(ids, stamp)`, (H, W) `uint32` |
| Instance and class | `panoptic(sensor_id=-1)` | `(ids, class_ids, stamp)`, (H, W) `uint32` and (H, W) `uint8` |
| Instance map | `instance_map(sensor_id=-1)`, `instance_classes(sensor_id=-1)` | `{instance id: actor name}`, `{instance id: class id}` |
| Event camera | `event_batch(sensor_id=-1)` | `EventBatch` |
| Event camera, array form | `events(sensor_id=-1)` | `(events, stamp)`, (N, 4) `float64` |
| Lidar | `lidar_scan(intensity=False, labels=False, sensor_id=-1)` | `LidarScan` |
| Rangefinder | `rangefinder(sensor_id=-1)` | `(range, stamp)`, m, NaN for no return |

## Cameras

```python
image, stamp = robot.rgb()                    # (480, 640, 3) uint8 RGB at the default resolution
left, right, stamp = robot.stereo()
depth, stamp = robot.depth()                  # uint16 mm
metres = depth.astype("float32") / 1000.0
metres[(depth == 0) | (depth == 65535)] = float("nan")
```

Depth values are millimetres; 0 means invalid or too close and 65535 means clamped at the
far end. Depth frames are always uncompressed `MONO16`. See [Depth camera](../../guide/sensors/depth-camera.md).

Cameras render at their `capture_rate` in simulated time (30 Hz by default; 0 renders every tick), not on every
read. Reading faster than that returns the same frame with the same stamp.

### Encodings

RGB, stereo and fisheye cameras send JPEG (quality 90) by default. `rgb`, `stereo` and `fisheye` decode it for you, which needs `opencv-python` or Pillow. Instance segmentation is PNG-compressed `RGBA8`, and depth is uncompressed `MONO16`. To skip compression on an ordinary colour camera, set its encoding to `Compression.NONE`:

```python
from flightforge import Compression

robot.set_rgb_camera_config(encoding={"compression": Compression.NONE})
robot.set_rgb_camera_config(encoding={"compression": Compression.JPEG, "quality": 75})
```

If the current config has no `encoding` table, assign a new one:
`config.encoding = flightforge.message("ImageEncoding", compression=Compression.NONE)`.

`Frame.data` is a numpy view into the received message. Normal raw RGB/mono decoding also returns views where the layout permits; requesting alpha from three-channel input, or converting BGRA to RGBA, allocates a new array. Pass `decode=False` to get the `Frame` as sent. RGB and fisheye return one `Frame`; raw stereo returns **two** frames and no third stamp element:

```python
left_frame, right_frame = robot.stereo(decode=False)
print(left_frame.stamp)  # use the frame's stamp; the tuple has no third element
```

| `Frame` field | Meaning |
|---|---|
| `stamp` | Simulated s. |
| `width`, `height` | px. |
| `format` | `PixelFormat`: `RGB8`, `RGBA8`, `BGR8`, `BGRA8`, `MONO8`, `MONO16`. |
| `compression` | `Compression`: `NONE`, `JPEG`, `PNG`. |
| `data` | `uint8` view; the codec's output, or packed rows (top row first, little-endian) when uncompressed. |

`frame.decode(keep_alpha=False)` and `flightforge.decode_image(frame, keep_alpha=False)` return RGB (H, W, 3),
RGBA (H, W, 4) with `keep_alpha=True`, or (H, W) for mono formats.

### Segmentation

The instance camera encodes a 24-bit instance id in R, G and B and the class id in A;
`instance_segmentation` and `panoptic` unpack it (instance id = `R + (G << 8) + (B << 16)`, 0 is background). The
id-to-actor map is read separately: during an in-flight capture it can already describe the upcoming frame while the latest completed pixels belong to the previous one, so image/map atomicity is not guaranteed:

```python
from flightforge import SensorType

seg_id = robot.add_sensor(SensorType.INSTANCE_SEG_CAMERA)
ids, classes, stamp = robot.panoptic(seg_id)
actors = robot.instance_map(seg_id)
tree = sim.class_map()                       # {class id: {"path", "parent_id"}}
```

See [Segmentation](../../guide/sensors/segmentation.md).

### Calibration

`camera_info(sensor_id=-1)` returns one dict per camera eye (every camera on the robot with `-1`):

| Key | Meaning |
|---|---|
| `sensor_id`, `sensor_type`, `eye` | Which sensor and, for stereo, `Eye.LEFT` or `Eye.RIGHT`. |
| `projection` | `"pinhole"`, `"fisheye_equidistant"`, `"fisheye_equisolid"`, `"fisheye_stereographic"` or `"fisheye_kannala_brandt"`. |
| `distortion_model` | `"plumb_bob"` or `"equidistant"`. |
| `K` | 3x3 `float64`, OpenCV pixel convention. |
| `D` | Distortion coefficients, `float64`. |
| `size` | `(width, height)` px. |
| `fov_deg` | Field of view, deg. |
| `link`, `mount` | The link and the camera's `Pose` relative to it. |
| `baseline_m` | Stereo baseline, m. |
| `readout_time` | Rolling-shutter readout, s; 0 for a global shutter. |

The optical frame relates to the mount as optical z = mount x, optical x = -mount y, optical y = -mount z. To
project a ground-frame point into a camera:

```python
import numpy as np

(info,) = robot.camera_info(seg_id)
camera = robot.get_pose() * info["mount"]               # camera mount in the ground frame
px, py, pz = camera.inverse().transform(np.array([6.0, 0.0, 1.5]))
u = info["K"][0, 0] * (-py / px) + info["K"][0, 2]
v = info["K"][1, 1] * (-pz / px) + info["K"][1, 2]
```

`camera_intrinsics(sensor_id)` returns just `(K, (width, height))` of an RGB-type camera.

## Event camera

`event_batch()` drains the events produced since the previous call. The first call starts the stream and empties
whatever was buffered.

Construct a batch from packed arrays with `EventBatch.unpack(xyp, t_us, base_stamp, stamp, dropped, width, height)`; this is the classmethod `event_batch()` itself uses on a received response.

| `EventBatch` field | Meaning |
|---|---|
| `x`, `y` | `uint16` px. |
| `polarity` | `int8`, +1 brighter, -1 darker. |
| `t` | `float64` simulated s, time-sorted. |
| `stamp` | Simulated s; the batch is complete up to here. |
| `dropped` | Events lost to the readout cap or a full buffer since the last drain. |
| `width`, `height` | Sensor size, px. |
| `xyp`, `t_us`, `base_stamp` | The packed form as received: `xyp` holds x in bits 0 to 15, y in bits 16 to 30 and polarity in bit 31 (1 brighter); `t_us` is µs after `base_stamp`. |

`len(batch)` is the event count and `batch.accumulate()` returns an (H, W) `int32` image, +1 per brighter event,
-1 per darker. `events()` returns the same events as an (N, 4) `float64` array of `x, y, polarity, t` plus the
batch stamp. See [Event camera](../../guide/sensors/event-camera.md) for lockstep use.

## Lidar

```python
scan = robot.lidar_scan(intensity=True, labels=True)
hits = scan.points[scan.hits]          # (M, 3) float32 m, sensor frame
world = scan.in_ground()               # (N, 3) float64, ground frame
```

| `LidarScan` field | Meaning |
|---|---|
| `stamp` | Simulated s. |
| `sensor_pose` | `Pose` of the lidar in the ground frame at scan time. |
| `rows`, `cols` | Beam grid; `rows` is 0 when the scan is not organised (Livox patterns). |
| `points` | (N, 3) `float32` m in the sensor frame, NaN rows for no return; a view into the received message. |
| `intensity` | (N,) `int32` physical-material class, -1 for no return; empty unless `intensity=True`. |
| `class_id` | (N,) `int32` segmentation class, -1 for no return; empty unless `labels=True`. |
| `instance_id` | (N,) `uint32`, 0 background, the instance camera's id space; empty unless `labels=True`. |
| `backend` | `LidarBackend` that traced the scan, `CPU` or `GPU`. |

| Method | Returns |
|---|---|
| `hits` | (N,) `bool`, rows with a return. |
| `ranges()` | (N,) m, NaN for no return. |
| `organized()` | (rows, cols, 3); row 0 is the top beam, column 0 the leftmost. Raises for an unorganised scan. |
| `in_ground()` | (N, 3) `float64` in the ground frame. |

`set_lidar_config(backend=...)` picks the backend, a `LidarBackend` value: `AUTO` (GPU when the renderer has hardware ray tracing, else CPU), `CPU` (traces simple collision) or `GPU` (ray traces visible geometry). See [`SetLidarConfigRequest`](../../api/sensor-ops.md#set_lidar_config).

`robot.set_lidar_environment(weather=True, sun=True, seed=0, visibility_m=0.0, clutter_scale=1.0, sun_scale=1.0, sensor_id=-1)` sets the weather and sun effects (API 1.9, on by default). Weather points carry class 250 and solar floaters 251. See [Weather and sun](../../guide/sensors/lidar.md#weather-and-sun).

A raster lidar traces at its configured `frequency`; a read sooner than one period after the previous scan
returns that scan again with its own stamp and pose. `frequency` 0 scans on every read. See
[Lidar](../../guide/sensors/lidar.md).

## Rangefinder

```python
distance, stamp = robot.rangefinder()   # m, NaN when nothing is in range
```

See [Rangefinder](../../guide/sensors/rangefinder.md).
