---
title: Time, lockstep and capture rates
sidebar_position: 3
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

FlightForge can run on its own clock, slower or faster than real time, on a fixed timestep, or in lockstep where it advances only when a client says so. This page explains the clocks, the modes and how sensors are scheduled in each.

## Clocks

| Clock | Where you see it | Meaning |
|---|---|---|
| Simulated time | `GetTime.sim_time`, every sensor `stamp`, `StepResponse.sim_time`, `GetStateResponse.stamp` | Seconds since the current level began. It restarts when you switch worlds and stops while the world is paused. |
| Wall time | `GetTime.wall_time` | The simulator machine's monotonic clock in seconds. Use differences of it, not its absolute value. |
| Time dilation | `GetTime.time_dilation` | Simulated seconds per wall second. |

Every sensor stamp is simulated time. A camera frame carries the simulated time of the render that drew it, a lidar scan the time it was taken, and an event batch is complete up to its `stamp`.

`GetFps` reports ticks per simulated second (1 / the tick's dilated duration). It reads four times the real frame rate at a dilation of 0.25 and 1/dt under a fixed timestep. To measure how fast the machine really runs, compare `sim_time` and `wall_time` over an interval.

## Modes

### Free running (default)

The engine ticks as fast as the GPU allows (or up to `-FlightForgeMaxFps`), and each tick advances simulated time by the wall-clock frame duration times the dilation. Simulated time tracks real time, but the tick length varies with the load.

### Time dilation

`SetTimeDilation(d)` makes simulated time run at `d` simulated seconds per wall second; the response returns the value the engine actually applied after clamping it to the world's limits. Dilation must be positive. It is useful for slow motion and for giving a slow client more wall time per simulated second, but ticks still vary in length.

### Fixed timestep

`SetFixedTimestep(dt)` makes every tick advance simulated time by exactly `dt` seconds, however long the tick takes in wall time. `dt = 0` returns to the wall clock. The simulation then runs faster than real time when the machine is fast and slower when it is not; physics, animation and the sky's day cycle all follow the fixed step.

`adaptive_min_dt > 0` lets the step shrink, down to that floor, while an [event camera](../sensors/event-camera.md) would otherwise alias fast motion.

### Lockstep

`SetLockstep(true)` pauses the world. From then on it advances only through `Step(ticks)`, which runs the given number of ticks, pauses again, waits until every camera has its frames for the last tick, and returns the new `sim_time` and the number of ticks since lockstep began. `SetLockstep(false)` resumes free running.

Combine lockstep with a fixed timestep: without one, each stepped tick advances by whatever the engine's frame duration happens to be. With both, a run is a sequence of known instants `t0 + k·dt`, and a sensor read after a `step` returns data from that step, so results repeat.

<Tabs groupId="client">
<TabItem value="python" label="Python">

```python
sim.set_fixed_timestep(0.01)          # 100 Hz
sim.set_lockstep(True)

camera = robot.add_sensor(SensorType.RGB_CAMERA)
for k in range(300):
    robot.set_pose(trajectory(k * 0.01))
    sim_time, ticks = sim.step(1)     # returns once the frames are ready
    if k % 3 == 0:                    # 33 Hz
        image, stamp = robot.rgb(sensor_id=camera)

sim.set_lockstep(False)
sim.set_fixed_timestep(0.0)
```

</TabItem>
<TabItem value="cpp" label="C++">

```cpp
sim.SetFixedTimestep(0.01);           // 100 Hz
sim.SetLockstep(true);

const auto camera = robot.AddSensor(wire::SensorType::RGB_CAMERA);
for (int k = 0; k < 300; ++k) {
  robot.SetPose(Trajectory(k * 0.01));
  const auto step = sim.Step(1);      // returns once the frames are ready
  if (k % 3 == 0) {                   // 33 Hz
    const auto image = robot.GetRgbCameraData(*camera);
  }
}

sim.SetLockstep(false);
sim.SetFixedTimestep(0.0);
```

</TabItem>
<TabItem value="ros" label="ROS 2">

```yaml
mrs_uav_flightforge_simulator:
  time_model: "lockstep"
  simulation_rate: 100.0 # Hz
```

The node then owns time; see [below](#how-the-ros-node-schedules-sensors).

</TabItem>
</Tabs>

Rules and limits:

- `Step` fails with "step needs lockstep on and no step in progress" if lockstep is off or another step is still running. Only one client should drive the clock.
- A `Step` that does not finish within 60 s fails. Clients wait for it with a longer timeout than for other requests (Python: `step_timeout`, 120 s by default; C++: `SetStepTimeout`).
- Switching worlds turns lockstep and the fixed timestep off.
- The sky's animated day cycle and weather effects advance with simulated time, so they hold while the world is paused between steps. See [Weather and daytime](../worlds/weather-and-daytime.md).
- A frame cap (`-FlightForgeMaxFps`) bounds ticks per wall second and therefore the real-time factor: at `dt = 0.01` and 30 fps the simulation runs at most at 0.3 × real time.

## Camera capture rates

Each colour, depth, segmentation and fisheye camera has a `capture_rate` in Hz of **simulated** time; the default is **30 Hz**. In the default capture mode (`ALL_FRAMES`) a camera renders on the first tick that reaches its next due time, so:

- It never renders faster than its rate, however high the frame rate.
- It cannot render between ticks, so the delivered rate is quantised to the tick rate: asking for 20 Hz at a few hundred frames per second delivers about 18.5 to 19 frames per second. In lockstep, choose `dt` so that the camera period is a whole number of steps.
- After a stall it produces one frame, not a burst.
- `capture_rate = 0` renders on every tick. That is rarely what you want: at hundreds of frames per second a camera then costs many times more GPU than a client reading at 20 or 30 Hz can use. See [Performance](../performance.md#capture-rate).

Set `capture_rate` to the rate you read at. A read returns the newest frame, so reading faster than the capture rate returns the same frame (same `stamp`) again.

Cameras render only while someone reads them. In free running, a camera stops rendering about 1 s (wall time) after its last read and resumes on the next read. In lockstep, a camera that has been read once keeps rendering on every due step; remove cameras you no longer read.

### Capture modes

`SetCaptureMode` switches every camera between modes:

| Mode | Behaviour |
|---|---|
| `ALL_FRAMES` (default) | Cameras render at their `capture_rate` while they are being read, as described above. Lowest latency. |
| `ON_MOVEMENT` | Accepted legacy value but **not implemented** in the current camera classes. Do not use it: it does not provide reliable movement-triggered capture. |
| `ON_DEMAND` | A camera renders only when it is read; `capture_rate` is ignored. Costs about what a matched `capture_rate` costs, but each read waits for the next rendered frame (measured 14 ms at `low` quality, 43 to 62 ms at `high` in the warehouse world). |

## Lidar scan reuse

The raster lidar traces its rays when it is read, not in the background: on the CPU across all cores, or on the GPU when ray tracing is on (see the lidar [backend](../sensors/lidar.md#backend)). Both go through the same reuse rule. Its `frequency` (10 Hz by default) limits how often it scans: a read that comes less than one period (1/`frequency` of simulated time) after the last scan, less a quarter of a period or the fixed timestep (whichever is longer), returns that last scan with its original `stamp` and `sensor_pose` instead of tracing again. A client reading at the lidar's own rate always gets a fresh scan, on any lockstep grid; a client reading on every tick gets at most 4/3 of the frequency. `frequency = 0` scans on every read.

A Livox lidar always advances to the current simulated time on each read. `frequency` sets its initial nominal slice length and its maximum retained interval; it does not gate or reuse scans as it does for raster lidar. See [Lidar](../sensors/lidar.md).

## How the ROS node schedules sensors

The ROS node chooses its mode with `time_model`:

- **`free_running`** (default). The simulator runs on its own; the node paces ROS time from the simulator's frame rate (`dynamic_rtf`) and publishes `/clock`. Each camera's configured `rate` is sent to the simulator as its `capture_rate` (device cameras use `camera_rate`), so cameras render only at the rate they are published. A fetch that finds its previous frame waits for the next one, polling for up to half a period, rather than skipping the slot. Cameras deliver what the frame rate allows, which is not always their configured `rate` on a loaded machine.
- **`lockstep`**. The node owns time. It puts the simulator in lockstep with capture mode `ON_DEMAND`, steps it, then fetches every sensor that is due. It waits up to 15 s for those fetches, then warns and continues; a busy sensor skips due slots. For attainable rates with completed fetches, rates hold on average in simulated time and every frame belongs to a known step. Wall-clock speed is whatever the GPU allows, up to `realtime_factor`.

Reproducibility is limited to scheduling/timing under normal completion. A timeout breaks it, and ROS lidar noise is seeded from `std::random_device` and enabled by default. Set `noise.enabled: false` for repeatable ideal clouds; there is currently no noise-seed parameter.

In lockstep the simulator advances on a grid: a fixed timestep of `stride / simulation_rate`, where `stride = max(1, floor(simulation_rate / max(fastest sensor rate, 30 Hz)))`. With the default `simulation_rate` of 100 Hz and no sensor faster than 30 Hz, the step is 0.03 s; a sensor running at `simulation_rate` makes it 0.01 s. A sensor's attainable rate holds on average, with its stamps on grid points; raise `simulation_rate` for a finer grid. **A sensor or device configured faster than `simulation_rate` cannot be published at that rate**: dispatch happens at most once per dynamics step, and the node does not reject the configuration. `clock_rate` must be a whole multiple of `simulation_rate` in lockstep.

See [ROS configuration](../../clients/ros/configuration.md) for the parameters.
