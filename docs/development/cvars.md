---
title: Console variables
sidebar_position: 4.5
---

The plugin registers `FlightForge.*` console variables and commands for rendering, lidar, segmentation and diagnostics. None of them is part of the wire API; they are for development, benchmarks and tuning. Set one in the editor console, with `-ExecCmds="FlightForge.Camera.MultiView 0"` on the command line, in `DefaultEngine.ini` under `[SystemSettings]`, or while a simulator runs through `-FlightForgeBenchCommands=<file>`. The defaults are the shipped ones.

Several cvars have no effect on a stock engine: the shared radiance cache needs the [engine patch](./engine-patch.md), and Nanite ids are compiled in only against a patched engine.

## Cameras

Colour cameras (rgb, stereo, fisheye) render with the main viewport's look. A robot's colour views share one Lumen scene and one distance field.

| Variable | Default | Meaning |
|---|---|---|
| `FlightForge.Camera.ViewportLook` | `1` | colour captures use the viewport's post-process chain, Lumen and screen percentage; `0` is the engine's scene capture defaults |
| `FlightForge.Camera.ScreenPercentage` | `0` | colour camera render resolution in % of the image, upscaled by the anti-aliasing method; `0` follows the viewport. The `-FlightForgeLaptop` preset sets `50`; `-FlightForgeCameraScreenPercentage=N` overrides it |
| `FlightForge.Camera.MultiView` | `1` | a stereo or fisheye camera renders its views as one view family; `0` renders each view separately |
| `FlightForge.Camera.MultiView.SharedExposure` | `1` | a stereo pair's or fisheye's views take view 0's exposure; `0` meters each view |
| `FlightForge.Camera.MultiView.ShareLumen` | `1` | a family's views share one Lumen scene, any number of views; `0` splits families with Lumen into pairs |
| `FlightForge.Camera.RobotBatch` | `1` | a robot's rgb cameras due on the same tick with matching settings render as one view family |
| `FlightForge.Camera.RobotViewOrigin` | `1` | a robot's colour cameras share one view-state origin, so one global distance field; `0` gives each camera its own |
| `FlightForge.Camera.SharedLumenScene` | `1` | every camera traces and updates the world's one Lumen scene, the viewport's; `0` gives each camera or family its own |
| `FlightForge.Camera.HdrTargetBits` | `16` | float bits per channel of the HDR capture target, `16` or `32` |
| `FlightForge.Camera.FilmicToneCurve` | `1` | HDR capture transform: filmic tone curve; `0` is a linear sensor with hard clipping |
| `FlightForge.Camera.Fisheye.ServeFace` | `-1` | debug: `0` to `4` makes `get_fisheye_camera_data` serve that face's pinhole render instead of the fisheye image; `-1` is off |

## Lumen

| Variable | Default | Meaning |
|---|---|---|
| `FlightForge.Lumen.AllViewOrigins` | `1` | every family's Lumen scene update keeps surface cache cards around every view that rendered Lumen recently (viewport and cameras); `0` only around the family's own views |
| `FlightForge.Lumen.AllViewOrigins.Frames` | `90` | frames a view's origin stays in the list after it last rendered with Lumen |
| `FlightForge.Lumen.AllViewOrigins.Max` | `8` | most origins handed to one family, nearest first after the viewport. More than the stock engine's two needs the [engine patch](./engine-patch.md) |
| `FlightForge.Lumen.DistanceFieldCatchUp` | `1` | a view's global distance field that skipped frames takes the primitive changes it missed; `0` is the engine's own, which only a rendering view sees |
| `FlightForge.Lumen.SharedRadianceCache` | `1` | a robot's colour cameras share one Lumen radiance cache (patched engine, `r.Lumen.RadianceCache.ShareOrigin`); `0`, or a stock engine, gives each view its own |

## Lidar

| Variable | Default | Meaning |
|---|---|---|
| `FlightForge.Lidar.GpuTimeout` | `2.0` | seconds a GPU scan may take before the read falls back to the CPU |
| `FlightForge.Lidar.GpuProfile` | `0` | log the GPU time of each GPU lidar scan: the capture's whole render and the trace alone |
| `FlightForge.Lidar.InstanceMask` | `1` | ray-tracing instance mask the GPU lidar traces against: `1` opaque and alpha-tested, `255` everything |
| `FlightForge.Lidar.Profile` | `0` | log the cast time of each lidar request |

## Segmentation

| Variable | Default | Meaning |
|---|---|---|
| `FlightForge.SegId.Enable` | `1` | the instance-segmentation mesh pass |
| `FlightForge.SegId.StencilFill` | `1` | resolve Nanite ids from the custom stencil slots; `0` leaves Nanite pixels to the decode or unlabelled, `2` paints every raw stencil value over everything |
| `FlightForge.SegId.ClassCache` | `1` | the instance camera reuses each component's class and actor path until its mesh, tags or the class rules change |
| `FlightForge.SegId.LeanCapture` | `1` | the instance camera's capture skips lighting, shadows, sky and post effects, which its id image never shows |
| `FlightForge.SegId.DisallowNanite` | `0` | render Nanite meshes through the classic path so the instance segmentation can draw them |
| `FlightForge.Segmentation.MinClassifiedShare` | `0.95` | test only: `ClassCoverage` fails a world whose classified share of mesh bounds area is below this |

## Viewport and world

| Variable | Default | Meaning |
|---|---|---|
| `FlightForge.NoViewport` | `0` | `1`: the main viewport draws no world, sensor captures render on their own and the window shows a camera. [`get_viewport_image`](../api/sim-ops.md#get_viewport_image) is refused when it addresses a camera. `-FlightForgeNoViewport` sets it at start |
| `FlightForge.NoViewport.SkyRefresh` | `10` | seconds between full frames that recapture a real-time sky light, besides sun changes; `0` only on changes |
| `FlightForge.ViewportCamera` | empty | camera the window shows without a viewport, `robot/sensor` or `sensor`; empty is the one read last |
| `FlightForge.SplatRelight` | `-1` | ModelForge splats lit by the level's sun and sky light: `1` on, `0` off, `-1` as the map sets it. `-FlightForgeSplatRelight=` sets it at start |
| `FlightForge.SunPitch` | `1000` | the level sun's pitch in degrees (`-90` noon, `-5` low); `360` or more leaves it as the map sets it. `-FlightForgeSunPitch=` sets it at start |

## Diagnostics

| Variable or command | Default | Meaning |
|---|---|---|
| `FlightForge.GpuWatchdog.Timeout` | `120` | seconds the render thread may leave a queued command unrun before the simulator logs an error and exits with code 3; `0` disables. Until the first frame has rendered the limit is five times longer. `-FlightForgeGpuWatchdog=<s>` sets it at start |
| `FlightForge.GpuWatchdog.Stall` | | command, debug: block the render thread, or the RHI thread with `rhi`, for `<seconds>` (default forever), optionally `after=<seconds>` |
| `FlightForge.Bench.StatsInterval` | `0` | seconds between `FlightForgeStats` log lines (mean game, render, RHI and GPU ms per frame); `0` off. [`tools/bench_cameras.py`](./overview.md#tools) reads them |
| `FlightForge.AuditClasses` | | command: reports how much of the loaded world the segmentation class tree covers and writes `Saved/FlightForge/classes_<map>.csv` |
| `FlightForge.DumpSegGroundTruth` | | command, editor only: saves a 24-bit per-actor instance mask and a JSON id-to-actor and stencil mapping to `Saved/FlightForge/` |

The engine variable `r.Vulkan.GPUTimeoutSeconds`, added by the [engine patch](./engine-patch.md#vulkan-gpu-timeout), turns a hung GPU into a reported crash.
