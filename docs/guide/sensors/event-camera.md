---
title: Event camera
sidebar_position: 6
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

The event camera (`SensorType.EVENT_CAMERA`, id 6) simulates a dynamic vision sensor (DVS). Instead of frames it returns a sparse stream of events: a pixel fires `(x, y, t, polarity)` each time its log intensity has moved by a contrast threshold since its last event. Events are produced on the GPU from a linear-radiance render, with a per-pixel model of threshold mismatch, photoreceptor bandwidth, refractory period, leak and shot noise.

## How events are generated

Every simulation tick while the camera is streaming, the simulator renders the scene to a float target in **linear scene radiance** (no tone mapping, temporal anti-aliasing or motion blur, and a fixed manual exposure so that auto-exposure cannot shift every pixel at once). A compute shader then runs one thread per pixel:

![An RGB frame next to the event frame produced by a small camera rotation.](/img/shots/event-camera.jpg)

*Event camera in dead_spruce_forest at 17:15, 1280x720, 90 degrees, lockstep with a 1 ms fixed timestep, yaw rotated 0.0005 rad per step for 3 steps, leak, shot noise and hot pixels set to 0 (the reader reported dropped events), positive events orange and negative blue on black, next to the RGB frame.*

1. **Log intensity.** `I` is the Rec. 709 luma of the radiance and `L = ln(I + 0.001)`.
2. **Photoreceptor low-pass.** `L` passes through two cascaded first-order filters with cutoff `cutoff_hz · lerp(0.05, 1, clamp(I, 0, 1))`: dim pixels respond up to 20 times slower than bright ones. `cutoff_hz = 0` disables the filter.
3. **Thresholds.** Each pixel has its own positive and negative threshold, `contrast_threshold_* + threshold_sigma · N(0, 1)`, fixed for the pixel by `seed` (minimum 0.01). This is the fixed-pattern mismatch of a real sensor.
4. **Crossings.** Starting from the pixel's reference level, one event is emitted for every threshold the filtered `L` crossed during the tick, and the reference moves by one threshold per event. The time of each event is linearly interpolated inside the tick, so a large brightness step yields several events with increasing timestamps.
5. **Refractory period.** An event closer than `refractory_period` to the pixel's previous one is dropped (the reference still advances). Threshold-crossing attempts are capped at 64 per pixel per tick and at `tick / refractory_period + 1`; beyond that the reference snaps to the current level. These are **not strict total-event bounds**: the independent shot-noise step can attempt one additional event per pixel per tick if its refractory test permits.
6. **Leak.** The reference decays by `leak_rate_hz · threshold · dt`, with 10 % per-pixel jitter, so a static pixel fires ON events at about `leak_rate_hz`.
7. **Shot noise.** Each pixel adds events of random polarity and random time at `shot_noise_rate_hz · (1 + 3 · (1 − I))`, up to four times the base rate in the dark. A fraction `hot_pixel_fraction` of the pixels is hot and fires 100 times more often.

The first tick after the stream starts, after a config change, or after the camera jumped (rotated by more than half its field of view or moved more than 5 m since the previous capture) only seeds the pixel state and emits nothing, so a teleport does not produce an event flood.

Events of one tick are sorted by time and appended to a buffer that you drain with `get_event_camera_data`.

## Why lockstep and a fixed timestep matter

Events are computed **per rendered tick**: the model sees the image at the start and the end of the tick and interpolates in between. So the event stream is only as good as the tick sequence:

- On a **wall-clock** timeline the tick length follows GPU load. A heavy scene lengthens ticks, motion between two ticks grows, and the same trajectory yields different events, with coarser and uneven timestamps. The low-pass filter, refractory period and leak all depend on the tick length too.
- On a **fixed timestep** every tick advances sim time by exactly `dt`, so the stream has an exact, repeatable time base whatever the GPU does. Pair it with `use_sim_time` (the default) so that events carry simulated time.
- In **lockstep** the world also waits for you: `step` returns once every camera, the event camera included, has delivered its frame, so no tick is folded away and a run is a deterministic sequence of events. Without lockstep, a GPU that falls three frames behind folds the missed interval into the next capture (the stream stays correct in time but is coarser there).

For a 1 kHz event sensor use `dt = 0.001`. If the scene moves faster than that between ticks, pass `adaptive_min_dt` to `set_fixed_timestep`: while the event camera streams, the step then shrinks, down to that floor, so that the largest per-pixel log-intensity change in a tick stays near the smaller contrast threshold. See [Time and lockstep](../concepts/time-and-lockstep.md) for the clock modes and [sim ops](../../api/sim-ops.md) for `set_fixed_timestep`, `set_lockstep` and `step`.

## Configuration: `EventCameraConfig`

Read it with `get_event_camera_config`, change fields, send it back with `set_event_camera_config`. The set op **replaces the whole config**: read-modify-write (the Python client does it for you). A config with `fov = 0` or `width = 0` is rejected. Applying a config clears the buffered events and reseeds the pixel state.

| Field | Unit | Default | Meaning |
|---|---|---|---|
| `mount` | Pose, m | (0.25, 0, 0), identity | Camera pose relative to `base_link`; it looks along the mount's +x. |
| `fov` | deg | 90 | Horizontal field of view, in (0, 180). |
| `width`, `height` | px | 640, 480 | 1 to 16384 each. |
| `contrast_threshold_pos` | log intensity | 0.2 | ON threshold (minimum 0.01). |
| `contrast_threshold_neg` | log intensity | 0.2 | OFF threshold (minimum 0.01). |
| `threshold_sigma` | log intensity | 0.03 | Per-pixel standard deviation of both thresholds. |
| `refractory_period` | s | 0.0001 | Minimum time between two events of one pixel. |
| `cutoff_hz` | Hz | 300 | Photoreceptor cutoff at full-scale intensity; 0 disables the low-pass. |
| `leak_rate_hz` | Hz | 0.1 | Background ON events per pixel. |
| `shot_noise_rate_hz` | Hz | 0.1 | Noise events per pixel at full scale, up to 4 times in the dark. |
| `hot_pixel_fraction` | 0 to 1 | 0.0001 | Share of pixels with a 100 times higher noise rate. |
| `max_event_rate_hz` | events/s | 0 (unlimited) | Readout ceiling. Over it, a uniform sample of the tick's events is kept and the rest counted as `dropped`. |
| `max_events_per_frame` | events | 1048576 | GPU-only buffer capacity per tick (effective minimum 1024); overflow is counted as `dropped`. The current CPU path (`use_gpu = false`) does not enforce this field. |
| `use_sim_time` | bool | true | Stamp with simulated time. `false` stamps with the engine's wall clock. |
| `use_gpu` | bool | true | Run the pixel model on the GPU; `false` runs a CPU port of the same model. |
| `seed` | | 12345 | Seed of the per-pixel thresholds and noise. |
| `show_debug_camera` | bool | false | Show a marker mesh at the camera in the world. |

The event camera has no `capture_rate`: while it streams it runs every tick. There is no intrinsics or distortion block either; `get_camera_info` reports an ideal pinhole with zero distortion.

### Device presets

Two event cameras ship as [devices](./devices.md), with datasheet-style parameters, a 70° field of view and a contrast threshold of 0.25:

| Device | Resolution | `threshold_sigma` | `refractory_period` | `cutoff_hz` | `max_event_rate_hz` |
|---|---|---|---|---|---|
| `davis346` | 346 × 260 | 0.04 | 100 µs | 200 | 12 × 10⁶ |
| `prophesee_evk4` | 1280 × 720 | 0.03 | 20 µs | 1000 | 1.06 × 10⁹ |

## Output: `EventCameraDataResponse`

Each read **drains** the events buffered since the previous read, time-sorted. The first read starts the stream and returns the (empty) buffer, so call it once before the interval you want to record.

| Field | Meaning |
|---|---|
| `base_stamp` | s, sim; the time of the first event, or of the last tick when the batch is empty. |
| `stamp` | s, sim; the batch is complete up to here. |
| `width`, `height` | px |
| `dropped` | Events lost since the previous read to `max_event_rate_hz`, a full undrained buffer (4 million), or, with `use_gpu = true`, the `max_events_per_frame` GPU buffer. The CPU port has no `max_events_per_frame` overflow accounting. |
| `xyp` | One `uint32` per event: `x` in bits 0 to 15, `y` in bits 16 to 30, polarity in bit 31 (1 brighter, 0 darker). |
| `t_us` | One `uint32` per event: microseconds after `base_stamp`. |

Pixel `(0, 0)` is the top left of the image. The Python client unpacks a batch into an `EventBatch` (`x`, `y`, `polarity` as +1 or -1, `t` in simulated seconds, `stamp`, `dropped`, and `accumulate()` for a +1/-1 image); the C++ `CameraEvents` offers `at(i)` and `unpack()`.

<Tabs groupId="client">
<TabItem value="python" label="Python">

```python
from flightforge import Pose, SensorType, Simulator

sim = Simulator()
uav = sim.spawn_robot((0.0, 0.0, 3.0), "x500")
ev = uav.add_sensor(SensorType.EVENT_CAMERA, Pose.at(0.2, 0.0, 0.0))
uav.set_event_camera_config(sensor_id=ev, width=640, height=480,
                            contrast_threshold_pos=0.15, contrast_threshold_neg=0.15)

uav.event_batch(ev)                      # starts the stream, discards what was buffered
sim.set_fixed_timestep(0.001)            # 1 kHz sensor time base
sim.set_lockstep(True)

sim.step(200)                            # 0.2 s of simulated time, however long the GPU takes
batch = uav.event_batch(ev)
print(len(batch), batch.dropped, batch.t[0], batch.t[-1])
image = batch.accumulate()               # (480, 640) int32

sim.set_lockstep(False)
sim.set_fixed_timestep(0.0)
```

`uav.events(ev)` returns the same batch as an (N, 4) array of `x, y, polarity, t` plus the stamp. A complete script that drives a trajectory under lockstep ships with the Python client as `examples/event_camera_lockstep.py`.

</TabItem>
<TabItem value="cpp" label="C++">

```cpp
const auto ev = uav.AddSensor(wire::SensorType::EVENT_CAMERA, Pose::At(0.2, 0.0, 0.0));

auto config = uav.GetEventCameraConfig(*ev);
config->contrast_threshold_pos = 0.15;
config->contrast_threshold_neg = 0.15;
uav.SetEventCameraConfig(*config, *ev);

uav.GetEventCameraData(*ev);             // starts the stream
sim.SetFixedTimestep(0.001);
sim.SetLockstep(true);

sim.Step(200);
const auto batch = uav.GetEventCameraData(*ev);
for (size_t i = 0; i < batch->size(); ++i) {
  const auto e = batch->at(i);           // e.x, e.y, e.polarity (+1/-1), e.stamp (s, sim)
}

sim.SetLockstep(false);
sim.SetFixedTimestep(0.0);
```

</TabItem>
<TabItem value="ros" label="ROS 2">

```yaml
sensors:
  event:
    n_sensors: 1
    default:
      rate: 100.0                  # Hz, how often the node drains and publishes
      width: 346
      height: 260
      fov: 90.0                    # deg
      contrast_threshold_pos: 0.2
      contrast_threshold_neg: 0.2
      max_events_per_frame: 1048576
      offset: {x: 0.1, y: 0.0, z: 0.0}             # m
      rotation: {roll: 0.0, pitch: 0.0, yaw: 0.0}  # deg
```

Publishes `event_camera_msgs/EventPacket` (EVT3 encoding) on `/<uav>/event_<i>/events`, stamped with simulated time. The node sets `use_sim_time` and leaves the other pixel-model parameters at the plugin defaults above. It warns when events were dropped. In the node's lockstep mode the grid step follows its `simulation_rate`; see [Time and lockstep](../concepts/time-and-lockstep.md).

</TabItem>
</Tabs>

## Performance

One scene render per tick plus a compute pass, every tick while streaming: a 640 × 480 event camera costs 1.1 to 5.5 ms of GPU time per tick depending on world and quality (see [Performance](../performance.md)). The event camera is not paced by a capture rate, so a fast fixed timestep multiplies the cost: at `dt = 0.001` it renders 1000 times per simulated second. Reads are cheap, the data is already on the CPU. A 1280 × 720 camera in a busy scene can produce tens of millions of events per second, so drain it often enough (the buffer holds 4 million events) and keep `max_event_rate_hz` realistic.

## Limitations

- Events are time-stamped inside a tick by linear interpolation, so the time resolution is bounded by the tick length (use a small fixed timestep or `adaptive_min_dt`).
- The sensor sees rendered radiance: it has no flicker from artificial lights, no per-pixel bias currents beyond the parameters above, and no readout arbitration beyond `max_event_rate_hz`.
- `use_sim_time = false` is only meaningful on a wall-clock timeline; stamps are then engine seconds, not simulated seconds.
- The ROS node publishes event cameras configured in its `sensors:` block only; it cannot add the `davis346` and `prophesee_evk4` devices.
