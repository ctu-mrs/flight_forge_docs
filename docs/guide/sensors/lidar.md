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

Rays are traced by one of two [backends](#backend). The CPU backend runs Unreal line traces on the visibility channel across all cores and hits collision geometry; the GPU backend ray-traces the visible scene. With the default `show_sensor_body = false`, the trace ignores the robot that carries the lidar. If a visible sensor body exists, only that housing is ignored and the rest of its own airframe can occlude beams. The scan has no range noise or beam divergence of its own; the sim's [weather and sun](#weather-and-sun) act on the returns, on both backends, and are on by default.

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
| `environment` | `LidarEnvironment` | all effects on | Weather and sun on the returns; see [Weather and sun](#weather-and-sun). Since API 1.9. |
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

## Weather and sun \{#weather-and-sun\}

Since API 1.9 the returns respond to the sim's [weather](../worlds/weather-and-daytime.md#weather) and to the sun, on the CPU and the GPU backend. Both effects are on by default, like camera noise, and under clear conditions the scan is unchanged. `LidarConfig.environment` (`LidarEnvironment`) controls them:

| Field | Default | Meaning |
|---|---|---|
| `weather` | true | Extinction, near-field particle returns and extra range jitter from the sim's weather. |
| `sun` | true | Solar background noise, glare, blinding and solar floaters. |
| `seed` | 0 | Seed of the random draws. |
| `visibility_m` | 0 | m; above 0 overrides the weather's visibility with this one, 0 takes it from the weather. |
| `clutter_scale` | 1 | Multiplies the particle density; 0 removes the particle returns. |
| `sun_scale` | 1 | Multiplies the sun's brightness; 0 removes the sun effects. |

An absent `environment` means every effect on with these defaults. The sim knows its weather only after `set_weather`: a level that starts rainy reads as `SUNNY` until the first call.

### Weather

Each `Weather` value has a preset. The extinction coefficient α (1/m) comes from the visibility V (Koschmieder, α = 3.912 / V) or, for rain, from the rain rate R in mm/h (a fit at 905 nm, α = 0.365e-3 · R^0.63). A return at range r is kept with probability min(1, M)², where the link margin is

```
M = (range_m / r)² · exp(−2 α r) / (1 + N_bg)
```

with N_bg the sun's background noise. The first factor is the inverse-square falloff normalised to the maximum range and the second the two-way attenuation, so clear air with no sun leaves every return within range intact. On top of that, particles in the air produce false returns in front of the true surface: each ray gets a false return with an exponentially distributed distance of mean 1/`clutter` (per metre), kept if it falls within `clutter range` and before the true hit (rain drops, snow flakes, a dust wall). Returns also get extra Gaussian range jitter `σ`.

| `Weather` | Visibility (m) | Rain (mm/h) | Clutter (1/m) | Clutter range (m) | σ (m) | Sun direct | Sun diffuse |
|---|---|---|---|---|---|---|---|
| `SUNNY` | | | 0 | | 0 | 1.0 | 1.0 |
| `CLOUDY` | | | 0 | | 0 | 0.4 | 0.8 |
| `FOGGY` | 150 | | 0.002 | 20 | 0.02 | 0.05 | 0.6 |
| `RAIN` | | 10 | 0.001 | 12 | 0.02 | 0 | 0.35 |
| `RAIN_LIGHT` | | 2.5 | 0.0003 | 10 | 0.01 | 0.15 | 0.55 |
| `RAIN_THUNDERSTORM` | | 50 | 0.004 | 15 | 0.03 | 0 | 0.15 |
| `SAND_DUST_CALM` | 2000 | | 0.0005 | 20 | 0.01 | 0.6 | 0.9 |
| `SAND_DUST_STORM` | 50 | | 0.04 | 40 | 0.05 | 0 | 0.3 |
| `SNOW` | 1000 | | 0.008 | 20 | 0.02 | 0.1 | 0.5 |
| `SNOW_BLIZZARDS` | 150 | | 0.025 | 25 | 0.04 | 0 | 0.3 |
| `OVERCAST` | | | 0 | | 0 | 0 | 0.4 |

An empty cell is 0. The two sun columns scale the sun's direct disc and its diffuse sky light, so cloud and rain also quiet the sun effects below.

### Sun

- **Background noise.** The diffuse noise grows with the sun's elevation and the weather's diffuse factor. It enters the link margin above (N_bg), so a clear noon sky costs the far ~15 % of the range, and adds glare in a cone around the sun direction (about 8° wide, reaching 30°).
- **Blinding.** Within about 2° of the sun, when its direct brightness after weather and shadow is at least 0.1, the rays return nothing.
- **Solar floaters.** Random points on any ray (sky, horizon, ground, walls) appear in front of the true surface, at a rate that grows with the noise: about 0.1 % of the rays under a clear noon sun, more near the sun and on the horizon when the sun is low, capped at 30 %.
- **Shade and night.** A sensor in the sun's shadow loses the direct term (glare, blinding); one under occluded sky loses the diffuse term. With neither, and at night, there are no floaters, so none indoors.

### Labels

Weather returns carry `intensity` and `class_id` 250 (when requested), solar floaters 251, both with `instance_id` 0. These ids are outside the [segmentation](./segmentation.md) classes, so a filter on them separates the artefacts from real hits. A return lost to attenuation, or blinded by the sun, becomes a NaN no-return with `-1` labels.

### Cost

About 1 to 2 ms per scan, 1.5 to 5 % of a scan, and nothing when every effect is zero (clear weather, no sun, or `weather` and `sun` both off).

<Tabs groupId="client">
<TabItem value="python" label="Python">

```python
from flightforge import Weather

sim.set_weather(Weather.SNOW_BLIZZARDS)
print(sim.weather())                                 # the last set_weather

uav.set_lidar_environment(seed=7, clutter_scale=0.5)  # keeps weather and sun on
uav.set_lidar_environment(weather=False, sun=False)   # the ideal scan
uav.set_lidar_environment(visibility_m=300.0)         # fixed visibility whatever the weather
```

</TabItem>
<TabItem value="cpp" label="C++">

```cpp
auto config = uav.GetLidarConfig(*lidar);
config->environment = std::make_unique<wire::LidarEnvironmentT>();
config->environment->weather       = true;
config->environment->visibility_m  = 300.0;
uav.SetLidarConfig(*config, *lidar);

const auto day = sim.GetDaytime();   // day->weather: the last SetWeather
```

</TabItem>
</Tabs>

## Performance

On the CPU backend the raster lidar traces `horizontal_rays × vertical_rays` rays per scan across all CPU cores, on the game thread's task workers: the default 2048 × 128 = 262,144 rays costs about 6 to 25 ms per scan depending on the world (see [Performance](../performance.md)). Cost scales with the ray count. Choose a grid and `frequency` that match what you consume; a 128 × 64 grid traces 32 times fewer rays. Setting `intensity` or `labels` adds a material lookup per hit and a tagger lookup per point.

## Limitations

- Ideal geometry apart from the [weather and sun](#weather-and-sun) effects: no multi-return, reflectivity or beam divergence (the ROS node can add range noise).
- The CPU backend hits collision geometry on the visibility channel: a mesh without collision is invisible to it even though it renders. The GPU backend sees what renders.
- A raster scan is an instant snapshot, not a rotating sweep.
- `intensity` is a material class, not a return strength.
