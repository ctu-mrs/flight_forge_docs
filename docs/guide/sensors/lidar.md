---
title: Lidar
sidebar_position: 7
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

The lidar (`SensorType.LIDAR`, id 1) is a ray-cast sensor with two modes selected by `LidarConfig.livox`:

![Perspective view of a lidar point cloud coloured by height on a dark background.](/img/shots/lidar-persp.png)

*Raster lidar scan of the spruce trunks at the lake shore in dead_spruce_forest at 17:15, 2048x128 rays, range 80 m, vertical field of view -40 to +30 degrees, CPU backend, oblique 3D render coloured by height; the open lake gives no returns.*

- **Raster** (default): a spinning-lidar style grid of `vertical_rays` × `horizontal_rays` beams traced in one go, returned as an organised scan with `rows` and `cols`.
- **Livox**: the non-repetitive rosette pattern of a Livox sensor, replayed along simulated time, returned as an unorganised point cloud. The id 3 of old clients (`LIDAR_LIVOX`) no longer exists; Livox is this sensor with `livox = true`.

Rays are traced by one of two [backends](#backend). The CPU backend runs Unreal line traces on the visibility channel across all cores and hits collision geometry; the GPU backend ray-traces the visible scene. With the default `show_sensor_body = false`, the trace ignores the robot that carries the lidar. If a visible sensor body exists, only that housing is ignored and the rest of its own airframe can occlude beams. The scan is ideal: no range noise, dropout or beam divergence.

## Configuration: `LidarConfig`

Read it with `get_lidar_config`, change fields, send it back with `set_lidar_config`. The set op **replaces the whole config**: read-modify-write (the Python client does it for you).

| Field | Unit | Default | Meaning |
|---|---|---|---|
| `mount` | Pose, m | identity at the base link origin | Lidar pose relative to `base_link`; the scan is centred on the mount's +x. The owner is ignored by default; with `show_sensor_body = true`, mount it where the rest of the airframe does not block the beams. |
| `horizontal_rays` | | 2048 | Columns of the grid. |
| `vertical_rays` | | 128 | Rows (channels) of the grid. Both must be at least 1 and their product at most 16,777,216. |
| `fov_left`, `fov_right` | deg | 180, 180 | Horizontal extent to the left and right of +x. |
| `fov_up`, `fov_down` | deg | 52, 7 | Vertical extent above and below the horizontal plane. |
| `range_m` | m | 10 | Maximum range; must be positive. |
| `frequency` | Hz, sim | 10 | Raster scan/reuse rate; 0 scans on every read. For Livox it sets the initial nominal integration period and backlog cap, not a read-rate limit. |
| `livox` | bool | false | Livox pattern instead of the raster grid. |
| `livox_pattern` | | `mid360` | Pattern name, the stem of a file in the plugin's `Content/Lidar/`: `mid360` and `avia` ship. |
| `backend` | `LidarBackend` | `AUTO` | `AUTO`, `CPU` or `GPU`; see [Backend](#backend). Since API 1.4. |
| `show_beams` | bool | false | Draw the traces in the world (debugging; slows the scan). |
| `show_sensor_body` | bool | false | Show a small puck mesh at the mount. |
| `enable` | bool | | Stored and returned, but a scan is produced regardless. |

The default grid is a 360° × 59° scan at 2048 × 128. Raster mode has no minimum range. Although the wire validator accepts a single row or column, meaningful scans require **at least 2 rays in each dimension** with the current implementation: its angular-step calculations divide by `horizontal_rays - 1` and `vertical_rays - 1`.

### Backend \{#backend\}

`backend` chooses what traces the rays:

| `LidarBackend` | Traces | Needs |
|---|---|---|
| `AUTO` (default) | On the GPU when ray tracing is on in the simulator, else on the CPU. | |
| `CPU` | Collision geometry (line traces on the visibility channel). | |
| `GPU` | The visible scene geometry: hardware ray queries against the renderer's ray-tracing structure. | `r.RayTracing` on in the host project (SM6 and a GPU with ray queries). `set_lidar_config` refuses `GPU` without it. |

Both fill the same `LidarScanResponse`, including intensity and labels. `LidarScanResponse.backend` names the backend that traced the scan. A GPU scan that does not come back within `FlightForge.Lidar.GpuTimeout` (2 s by default) is traced on the CPU and reported as `CPU`. The GPU backend skips the robot's own body like the CPU one. It sees rendered geometry, so it can return hits the collision mesh does not have (needles and branches in a forest); masked materials such as foliage cards count as opaque. Wire details: [`set_lidar_config`](../../api/sensor-ops.md#set_lidar_config) and [`get_lidar_scan`](../../api/sensor-ops.md#get_lidar_scan). Ray tracing is on by default in the reference hosts, so `AUTO` normally traces on the GPU there.

### Raster geometry

Columns span `-fov_left` to `+fov_right` (column 0 is the leftmost beam) and rows span `+fov_up` to `-fov_down` (row 0 is the top beam), both **inclusive** of their end angles, so the angular step is `(fov_left + fov_right) / (horizontal_rays - 1)` and `(fov_up + fov_down) / (vertical_rays - 1)`. For a full 360° scan the first and last column therefore look in the same direction. All beams of a raster scan are traced at the same instant, so a moving robot causes no intra-scan distortion.

### Livox patterns

A Livox pattern is a table of beam directions that the sensor walks through at its point rate. The simulator advances a per-sensor cursor with **simulated time** rather than with each request, so a client reading at 100 Hz and one reading at 10 Hz see the same pattern at the same speed, the slow one with ten times more points per message. Messages are contiguous slices: merging ten 100 Hz scans reproduces one 10 Hz scan.

| Pattern | Point rate | Loop | Range of the pattern |
|---|---|---|---|
| `mid360` | 200 kHz | 4 s | 0.1 to 70 m |
| `avia` | 240 kHz | 4 s | 0.44 to 450 m |

- The number of points in a scan is the simulated time since the previous read times the point rate: 20,000 points per 10 Hz scan for `mid360`. The slice is capped at `min(1 s, max(0.1 s, 2 / frequency))`, so a client that stalls does not get a lump of banked history.
- Rays are traced in 1 ms chunks from the robot pose interpolated across the slice, and the points are expressed in the sensor pose at the end of the slice, so a moving robot produces the same motion distortion as a real sensor.
- `range_m` is capped at the pattern's maximum, and points closer than its minimum range count as no return. Switching `livox` on while `range_m` is at its 10 m default raises it to the pattern's maximum.
- A Livox scan has `rows = cols = 0`, still contains NaN points for rays without a return, and is never reused (a Livox read always advances the pattern).
- Two Livox lidars start at different points of the pattern (derived from the sensor id), so they do not scan in lockstep.

An unknown `livox_pattern` is **not rejected** by `set_lidar_config`: the simulator logs an error and subsequent `get_lidar_scan` calls return successful responses with zero points. Check the log and use exactly `mid360` or `avia`.

The [devices](./devices.md) `livox_mid360` and `livox_avia` set this up with the real housings and a `range_m` of 40 m and 190 m.

## Output: `LidarScanResponse`

Request `GetLidarScanRequest` with `with_intensity` and `with_labels` flags; each channel below is empty unless requested.

![Top-down view of the same lidar scan showing concentric scan rings.](/img/shots/lidar-top.png)

*Top-down render of the same 2048x128, 80 m raster lidar scan in dead_spruce_forest, coloured by height.*

| Field | Meaning |
|---|---|
| `stamp` | s, sim, the time of the scan. |
| `sensor_pose` | `Pose` of the lidar in the ground frame at scan time (m, quaternion). |
| `rows`, `cols` | Grid size; 0 for a Livox scan. Row-major, row 0 the top beam, column 0 the leftmost. |
| `points` | `float32` x, y, z in **metres in the sensor frame** (x forward, y left, z up). **NaN in all three components for a ray without a return.** One entry per ray, so a raster scan always has `rows × cols` points. |
| `intensity` | `int32` per point when `with_intensity`: the physical-material class of the hit, `-1` for no return or a surface without a physical material. |
| `class_id` | `int32` per point when `with_labels`: the [segmentation](./segmentation.md) class of the hit object, `-1` for no return, `0` unclassified (landscape counts as 1). |
| `instance_id` | `uint32` per point when `with_labels`: the instance id of the hit object, `0` for no return; the same id space as the instance camera. |

`intensity` is **not a radiometric return**: it is a small material class assigned by the surface's physical material (1 grass, 2 road, 3 tree, 4 building, 5 fence, 6 dirt road, 0 any other material). `class_id` and `instance_id` come from the same tagger as the instance camera, so a lidar point and a pixel on the same object agree.

To go from the sensor frame to the ground frame, transform the points by `sensor_pose`; the Python client does this in `scan.in_ground()`.

### Scan reuse

A raster lidar rotates at `frequency`; reading it faster does not give fresh data. Since API 1.3, a raster read that comes less than one period (`1 / frequency` of simulated time) after the last scan, less a quarter period or the fixed timestep (whichever is longer), returns **that scan again**, with its original `stamp` and `sensor_pose`, instead of tracing. A read at the lidar's own rate, jittered or on any lockstep grid, always gets a fresh scan; a client reading on every tick gets at most 4/3 of `frequency`. `frequency = 0` scans on every read. A request that asks for a channel the stored scan lacks (for example labels after a plain read) traces again. Compare `stamp` to detect a repeat. See [Time and lockstep](../concepts/time-and-lockstep.md).

<Tabs groupId="client">
<TabItem value="python" label="Python">

```python
from flightforge import LidarBackend, Pose, SensorType, Simulator

sim = Simulator()
uav = sim.spawn_robot((0.0, 0.0, 2.0), "x500")
lidar = uav.add_sensor(SensorType.LIDAR, Pose.at(0.0, 0.0, 0.12))

uav.set_lidar_config(sensor_id=lidar, horizontal_rays=1024, vertical_rays=64,
                     fov_up=22.5, fov_down=22.5, range_m=50.0, frequency=10.0)

uav.set_lidar_config(sensor_id=lidar, backend=LidarBackend.GPU)   # refused without ray tracing

scan = uav.lidar_scan(intensity=True, labels=True, sensor_id=lidar)
print(scan.backend)                       # the backend that traced it
cloud = scan.points[scan.hits]            # (M, 3) float32, sensor frame, m
grid = scan.organized()                   # (64, 1024, 3), NaN where nothing was hit
ranges = scan.ranges()                    # (N,) m, NaN for no return
world = scan.in_ground()                  # (N, 3) float64, ground frame

uav.set_lidar_config(sensor_id=lidar, livox=True, livox_pattern="avia", frequency=10.0)
scan = uav.lidar_scan(sensor_id=lidar)    # unorganised: scan.rows == 0
```

</TabItem>
<TabItem value="cpp" label="C++">

```cpp
const auto lidar = uav.AddSensor(wire::SensorType::LIDAR, Pose::At(0.0, 0.0, 0.12));

auto config = uav.GetLidarConfig(*lidar);
config->horizontal_rays = 1024;
config->vertical_rays   = 64;
config->fov_up          = 22.5;
config->fov_down        = 22.5;
config->range_m         = 50.0;
uav.SetLidarConfig(*config, *lidar);

const auto scan = uav.GetLidarScan(/*with_intensity=*/true, /*with_labels=*/true, *lidar);
// scan->points[i] is {x, y, z} in metres, NaN for no return; scan->rows, scan->cols, scan->stamp
```

</TabItem>
<TabItem value="ros" label="ROS 2">

```yaml
sensors:
  lidar:
    n_sensors: 1
    default:
      rate: 10.0                       # Hz, also the lidar's frequency
      livox: false
      livox_sensor: "mid360"           # "mid360" or "avia"
      backend: "auto"                  # "auto", "cpu" or "gpu"; gpu needs ray tracing in the simulator
      intensity: false                 # adds the material class as "intensity"
      labels: false                    # adds "class_id" and "instance_id"
      publish_free: true               # directions of rays without a return on points_free
      horizontal_rays: 128
      vertical_rays: 64
      horizontal_fov_left: 180.0       # deg
      horizontal_fov_right: 180.0      # deg
      vertical_fov_up: 45.0            # deg
      vertical_fov_down: 45.0          # deg
      beam_length: 20.0                # m
      offset: {x: 0.0, y: 0.0, z: 0.25}            # m
      rotation: {roll: 0.0, pitch: 0.0, yaw: 0.0}  # deg
      noise: {enabled: true, std_at_1m: 0.01, std_slope: 0.2}
```

Publishes `sensor_msgs/PointCloud2` on `/<uav>/lidar_<i>/points` in the frame `<uav>/lidar_<i>`. The cloud holds **only the rays with a return** (unorganised), with fields `x`, `y`, `z` and, when enabled, `intensity` (float32) and `class_id` (uint16) with `instance_id` (uint32). With `publish_free` the unit directions of the rays without a return go out on `.../points_free`. The node scales each point's range by Gaussian noise with a standard deviation of `range · std_slope · std_at_1m` metres; set `noise.enabled: false` for the ideal scan. The ROS defaults (128 × 64 rays, 20 m) are far lighter than the plugin's 2048 × 128 default.

Livox and other presets come from `devices:`, see [Devices](./devices.md).

</TabItem>
</Tabs>

## Performance

On the CPU backend the raster lidar traces `horizontal_rays × vertical_rays` rays per scan across all CPU cores, on the game thread's task workers: the default 2048 × 128 = 262,144 rays costs about 6 to 25 ms per scan depending on the world (see [Performance](../performance.md)). Cost scales with the ray count. Choose a grid and `frequency` that match what you consume; a 128 × 64 grid traces 32 times fewer rays. Setting `intensity` or `labels` adds a material lookup per hit and a tagger lookup per point.

## Limitations

- Ideal geometry: no noise, dropout, multi-return, reflectivity or weather in the plugin itself (the ROS node can add range noise).
- The CPU backend hits collision geometry on the visibility channel: a mesh without collision is invisible to it even though it renders. The GPU backend sees what renders.
- A raster scan is an instant snapshot, not a rotating sweep.
- `intensity` is a material class, not a return strength.
