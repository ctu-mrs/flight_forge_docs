---
title: Performance and hardware
sidebar_position: 6
---

FlightForge renders every camera as a full scene render on the GPU and traces lidar rays on the GPU when ray tracing is on, else on the CPU. This page explains what costs frame time, gives measured numbers to size a setup, and lists the knobs that matter.

![The same RGB frame at five graphics quality levels, from low to cinematic.](/img/shots/quality-levels.jpg)

*The same 1280x720, 90 degree RGB frame in dead_spruce_forest at 17:15, ON_DEMAND capture, after set_graphics_settings LOW, MEDIUM, HIGH, EPIC and CINEMATIC.*

:::note About the numbers
Unless stated otherwise, numbers were measured on a packaged build of API 1.x on Linux with an NVIDIA Quadro RTX 5000 (Turing, 16 GB), an 8-core Intel i7-10700 and 62 GB of RAM, rendering off screen with a 1280x720 main viewport, while the same GPU also drove a desktop. Treat absolute values as indicative; the ratios between settings carry over to other machines.
:::

## What costs frame time

In rough order of impact:

1. **Cameras rendering more often than they are read.** Every camera is its own scene render. Before API 1.3 cameras rendered on every engine tick by default; now `capture_rate` defaults to 30 Hz of simulated time. Setting it to the rate you actually read at is the single most effective setting.
2. **An uncapped frame rate.** With no cap the engine draws the main viewport as fast as it can, even with no client connected: an idle warehouse world ran at 425 fps with the GPU at 93 % and four CPU cores busy.
3. **Quality level.** At `high` and above, Lumen global illumination and virtual shadow maps run in every camera capture as well as in the viewport. An RGB capture costs 2 to 2.5 times more at `high` than at `low`.
4. **Multi-view sensors.** A stereo camera is two full renders; the 180° fisheye is five (one per cube face it needs).
5. **Lidar.** The default raster lidar (2048 x 128 = 262 144 rays) traces on the CPU across all cores when it is read, 6 to 25 ms of CPU per scan depending on the world, or on the GPU with ray tracing, see [Ray tracing and the lidar backend](#ray-tracing).
6. **World content.** Foliage-heavy worlds draw far more geometry per view; the valley world costs two to three times what the warehouse does for every camera.
7. **Instance segmentation** costs CPU on the game thread (1.6 to 1.9 ms per capture) in addition to its GPU render.

Things that turned out **not** to matter: temporal anti-aliasing, HDR, motion blur and the ray-tracing flag of the RGB camera together cost under 0.5 ms per capture; camera resolution matters much less than the number of views (640x480 to 1280x720 adds 0.6 ms at `low` and 1.4 ms at `high`).

## Measured costs

### Simulator alone

Packaged build, one robot, no sensors, uncapped:

| World | Quality | fps | GPU ms per frame | Video memory (incl. desktop) | Resident memory |
|---|---|---|---|---|---|
| Warehouse | `low` | 431 | 2.2 | 2.3 GB | 1.5 GB |
| Warehouse | `high` | 135 | 7.2 | 3.0 GB | 2.0 GB |
| Valley | `low` | 166 | 5.9 | 3.8 GB | 2.1 GB |
| Valley | `high` | 70 | 14.0 | 4.3 GB | 2.2 GB |
| Gaussian-splat scene | `low` | 494 | 1.8 | 3.6 GB | 2.4 GB |
| Gaussian-splat scene | `high` | 179 | 5.3 | 4.4 GB | 2.7 GB |

The Gaussian-splat scene is cheap for the GPU but keeps five to six CPU cores busy.

### Per sensor

GPU time per capture, one sensor at its default configuration:

| Sensor | Warehouse `low` | Warehouse `high` | Valley `low` | Valley `high` |
|---|---|---|---|---|
| RGB 640x480 | 2.1 ms | 5.5 ms | 5.4 ms | 12.3 ms |
| Stereo 2 x 640x480 | 4.1 ms | 6.3 ms | 9.9 ms | 18.4 ms |
| Depth | 0.6 ms | 0.6 ms | 3.1 ms | 3.5 ms |
| Instance segmentation | 1.7 ms | 2.1 ms | 4.8 ms | 8.0 ms |
| Fisheye 640x640 | 6.9 ms | 14.4 ms | 15.0 ms | 28.1 ms |
| Event 640x480 | 1.1 ms | 1.8 ms | 3.1 ms | 5.5 ms |
| Rangefinder | negligible | negligible | negligible | negligible |
| Lidar 2048 x 128 (CPU backend, game thread per scan) | 20.6 ms | 11.5 ms | 9.7 ms | 5.7 ms |

Multiply the GPU time per capture by the capture rate to get its share of each second: an RGB camera at 30 Hz in the warehouse at `low` uses about 63 ms of GPU per second (6 %), a fisheye at 30 Hz in the valley at `high` about 840 ms (84 %).

Latency of a camera read (request to reply) is 1.5 to 3 ms for RGB and depth at 640x480 when the frame is already rendered; 15 ms for instance segmentation.

### Capture rate

One RGB camera read at 20 Hz in the warehouse; "GPU share" is the fraction of the frame rate the camera takes away:

| `capture_rate` | GPU share at `low` | GPU share at `high` | Frames delivered |
|---|---|---|---|
| 0 (every tick) | 43 % | 27 % | 20.0 /s |
| 20 Hz | 17 % | 10 % | 18.4 to 18.8 /s |
| 10 Hz | 10 % | 6 % | 10.1 /s |

For a stereo camera the share drops from 64 % to 16 % and for a fisheye from 76 % to 27 % going from every tick to 20 Hz, with the same latency. A rate of 20 Hz delivers slightly fewer than 20 frames a second because captures can only fall on ticks.

## Knobs

| Knob | How | Effect |
|---|---|---|
| Camera capture rate | `capture_rate` in each camera config (ROS: the sensor's `rate`) | Largest saving. Match it to how often you read. |
| Frame cap | `-FlightForgeMaxFps=N` | An idle simulator capped at 30 fps uses the GPU at the desktop's own level and half a CPU core instead of four. Bounds the real-time factor under a fixed timestep or lockstep. |
| Quality | `set_graphics_settings` (`LOW` to `CINEMATIC`) or ROS `graphics_settings` | `low` and `medium` run no Lumen global illumination in captures; `low` is 55 to 70 % cheaper per capture than `high`. Colour cameras match the viewport's look at every level. |
| Camera screen percentage | `FlightForge.Camera.ScreenPercentage` or `-FlightForgeCameraScreenPercentage=N` | Render resolution of RGB, stereo and fisheye cameras in % of the image, upscaled by the anti-aliasing method. 0 (default) follows the viewport's screen percentage (50, 71, 87, 100, 100 from `low` to `cinematic`). Depth and segmentation always render at 100 %. |
| Laptop preset | `-FlightForgeLaptop` | Quality `low`, main viewport at 25 % resolution, cameras at 50 % screen percentage, no volumetric clouds, no main viewport rendering (see below), 30 fps cap. Outdoor sensor images lose their volumetric clouds. Measured before the cameras' 50 % was set, with the viewport still drawn: in the warehouse 30 fps, GPU 15 %, CPU 49 % with one robot, RGB at 1.5 ms and stereo at 2.3 ms per capture. |
| Off-screen rendering | `-RenderOffScreen` | No window to present. Note that a window on a software display (Xvfb) costs about 23 ms per frame for presenting alone. |
| Sensor choice | | Depth (0.6 ms) instead of RGB where it will do; avoid the fisheye on weak GPUs; use a smaller lidar grid (for example 128 x 64, as the ROS node does by default) or a lower `frequency`. |
| Lidar read rate | Read no faster than `frequency` | Reads within a period return the last scan instead of tracing again. |
| Remove unused sensors | `remove_sensor` | In lockstep, a camera that has been read keeps rendering every due step until removed. |

The main viewport is rendered by default, also off screen; reducing its resolution saves little (0.5 ms of 2.2 ms in the warehouse at `low`), because most of its cost is per view, not per pixel. The **no-viewport mode** (`-FlightForgeNoViewport`, or the console variable `FlightForge.NoViewport`) renders only the sensor views. It is off by default and on in the laptop preset unless `-FlightForgeViewport` is given. On the UHD 630 it took the idle GPU from 72 to 100 % down to 8 or 9 % in every world measured. With it on, [`get_viewport_image`](../api/sim-ops.md#get_viewport_image) is refused.

## Ray tracing and the lidar backend \{#ray-tracing\}

Ray tracing is on by default in the reference host projects (`r.RayTracing=True`, with `r.Lumen.HardwareRayTracing=False`, so the viewport's Lumen stays software). It needs an SM6 renderer and a GPU with ray queries. With it on, a lidar with `backend` `AUTO` traces on the GPU against the visible scene, see [Lidar](./sensors/lidar.md#backend). On the Quadro RTX 5000 at `high`, a default lidar read back to back gave 206 reads/s on the GPU against 27 on the CPU in the warehouse, and 70 against 14 with six cameras also rendering. In the forest with six cameras the GPU lidar was slower: 3.7 reads/s against 11, because its readback waits behind the cameras' frames. Set `backend` to `CPU` if that is your case.

## Shared Lumen

All of a robot's colour views and the viewport use one Lumen scene, and the views of one robot share one distance field, so adding a camera no longer adds a Lumen scene of its own. On an engine with the FlightForge [engine patch](../development/engine-patch.md) a robot also shares one radiance cache between its cameras, which stops the cache memory growing with the camera count: with a mixed camera rig in the dead spruce forest it fell from 674 to 151 MB at `high` and from 2192 to 489 MB at `cinematic`. On a stock engine every view keeps its own radiance cache.

## Integrated GPUs

The shipped build targets Shader Model 6 and **does not start** on GPUs without mesh shaders, which includes Intel UHD 6xx and Iris Xe; see [Requirements](./getting-started/requirements.md#gpu). Built for Shader Model 5, the simulator does run on an Intel UHD Graphics 630 (an old, weak integrated GPU, so a pessimistic bound). With `-FlightForgeLaptop`:

| World | Sensors | Result on UHD 630 |
|---|---|---|
| Warehouse | none, or one robot | usable: 30 fps, GPU 72 % |
| Warehouse | RGB 640x480 at 10 Hz | usable, no headroom for a second camera |
| Warehouse | RGB at 30 Hz | not usable: 12.8 frames/s delivered |
| Warehouse | depth at 30 Hz | usable |
| Warehouse | stereo at 10 Hz | marginal: 9.5 frames/s |
| Warehouse | lidar 2048 x 128 at 10 Hz | marginal: 8.3 scans/s using 8 CPU cores |
| Warehouse | ROS node, RGB at 10 Hz + lidar 128 x 64 | usable: real time, 10.0 / 7.9 Hz |
| Valley | anything | not usable: 7 fps with no robot, cameras at 2 to 3 Hz |
| Gaussian-splat scene | one RGB camera at 10 Hz | marginal: 6.8 frames/s, frame rate halves |

Current integrated GPUs (Iris Xe, Radeon 780M, Intel Arc in Meteor Lake) are roughly 4 to 8 times faster than the UHD 630; scaling these numbers suggests the warehouse becomes comfortable and the valley marginal on them, but this has not been measured. No SM5 1.x package is currently published; the measurements above used the editor running at SM5.

The CPU lidar backend does not get faster with a better GPU: on a 4-core laptop without ray tracing keep its grid small.

## Recommendations

- Set every camera's `capture_rate` to the rate you read it at, and remove sensors you do not read.
- Cap the frame rate on shared machines (`-FlightForgeMaxFps`), and expect it to bound the real-time factor in lockstep.
- Use `low` quality for data collection where Lumen lighting is not needed, `high` or above for final datasets.
- Prefer depth over RGB, and pinhole over fisheye, where the task allows.
- Size the lidar grid and rate to what the algorithm uses.
- On a laptop, start with `-FlightForgeLaptop`, one camera at 10 Hz and a small lidar.
