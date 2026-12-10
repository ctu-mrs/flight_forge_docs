---
title: Troubleshooting
sidebar_position: 7
---

Symptoms first, with the cause and the fix. Error strings are quoted as the simulator and the clients print them; in the Python client they arrive as `FlightForgeError`, in C++ as `Status::error`.

## The simulator will not start

**It exits within a second or two, no window, no port, no output.** The packaged simulator is a Shipping build, which prints nothing. The usual cause is a GPU that fails the Shader Model 6 check (Intel UHD and Iris Xe integrated graphics, or no GPU at all). See [Requirements](./getting-started/requirements.md#gpu). `-SkipVulkanProfileCheck` is not a workaround: on Intel integrated graphics the driver then crashes on the first compute pipeline.

**It starts but no client can connect.** The simulator logs `FlightForge: wire 1.0 server listening on <address>:<port>` when it is ready, if your build logs at all. Without a log, test from the same machine: `python3 -c "from flightforge import Simulator; print(Simulator().api_version)"`.

**Port already in use.** If the port is taken, an editor or non-Shipping build logs `FlightForge: could not listen on <address>:<port>` and the simulator does not serve that port. A client that connects then talks to **whatever else owns the port**, often an older simulator you forgot to stop, and the world looks wrong or the op is unknown. Find the owner with `ss -ltnp | grep 8600`, stop it, or give the new simulator another port with `-FlightForgePort=N` (clients: `Simulator(port=N)`, the `FLIGHTFORGE_PORT` environment variable, or the ROS node's `simulator_port`). Several simulators on one machine each need their own port; see [Run the simulator](./getting-started/run-the-simulator.md#multiple-instances).

**A GPU server is shared and the fans never stop.** An idle simulator renders as fast as it can. Start it with `-FlightForgeMaxFps=30`.

## Connection problems

| Symptom | Cause | Fix |
|---|---|---|
| `cannot connect to 127.0.0.1:8600` | Nothing is listening: the simulator is not running, still starting, or on another port. | Check the port; retry with `Simulator(connect_attempts=60, retry_delay=1.0)` (C++: `Connect(attempts, delay)`) while the simulator loads. |
| Works locally, `cannot connect` from another machine | The simulator binds to `127.0.0.1` by default. | Start it with `-FlightForgeBindAddress=0.0.0.0` and open the port in the firewall, or forward it: `ssh -N -L 8600:127.0.0.1:8600 user@gpu-server`. The protocol has no authentication; do not expose it to untrusted networks. |
| Bind address ignored | An invalid address falls back to `127.0.0.1` with a warning. | Use a plain IPv4 address (`0.0.0.0` or one interface's address). |
| `the simulator speaks API X.Y, this client 1.x` | The client and the simulator disagree on the API **major** version. | Use clients and simulator from the same major version, see [Versioning](../api/versioning.md). A 0.x client or simulator does not work with 1.x at all, see [Migrating from 0.x](./migrating-from-0x.md). |
| An op fails with `no handler for request body N` | The client used an op the simulator does not implement, commonly because its API minor is older than the client's. | Update the simulator. Newer minors added `get_surface_height` (1.1), `get_daytime` and `animate` (1.2) the 30 Hz `capture_rate` default (1.3), the lidar `backend` (1.4), `get_viewport_image` (1.6), `list_worlds` (1.7) `robot_ids` in `get_surface_height` (1.8) and the lidar `environment` and `weather` in `get_daytime` (1.9). New FlatBuffers fields are normally ignored by an older reader; they do not by themselves cause this error. |
| `the frame does not hold a valid flightforge.wire.Request` | The payload is malformed or was not produced with the expected FlightForge framing. | Check that client and simulator both use the 1.x FlatBuffers protocol; cereal-based 0.x messages cannot be verified as 1.x requests. |
| `the simulator closed the connection` | The simulator exited or crashed. | Restart it; robots and the scene are gone. |
| `timed out waiting for the reply` | The request did not finish in the client's timeout (Python: `timeout`, 10 s; `step_timeout`, 120 s). | See [Requests time out](#requests-time-out). |

The port can open **before the world is ready**, especially in editor builds and heavy levels. Until the level exists, ops that need a world fail with `no world is loaded`. Treat that as "retry in a moment", not as an error in your client.

## Requests time out

- **The game thread is busy.** Every op that touches the world runs on the game thread, so a long frame delays every reply. Typical causes: the first load of a world or the first use of a sensor compiling shaders, a large `get_world_mesh` or `get_distance_batch`, a big scene spawn. The simulator gives up on a request after 30 s with `<op>: the game thread did not take it within 30 s`, and the request then never runs later.
- **A step is stuck.** `step` waits up to 60 s and then fails with `the step did not finish within 60 s`; a world that went away under the step is the usual reason. Use `step_timeout` (Python) or `SetStepTimeout` (C++) to give a slow world longer on the client side.
- **A world switch is slow.** `switch_world` answers only once the new world ticks, which can take minutes for a large level (one first load took over ten minutes). The simulator gives up after 30 minutes; the clients wait 31 (`switch_timeout` in Python, `SetSwitchTimeout` in C++).
- **The simulator froze.** In rare cases the engine's threads wait on each other: `ping` still answers but `get_time` stops advancing and every sensor read times out. This has been seen intermittently in test runs with many camera operations; its cause is not yet known. The only fix is to restart the simulator. Please report it with the simulator log.

## Errors from ops

| Error | Meaning and fix |
|---|---|
| `no world is loaded` | A world switch is in progress. Wait for simulated time to reset and the new world to tick steadily; positive FPS alone can come from the old world. See [Switching worlds](./worlds/built-in-worlds.md#switching-worlds). |
| `no robot N` | The robot was removed, or the world was switched, which clears all robots. List what exists with `ListRobots`. |
| `<op> needs a robot_id` | A robot or sensor op was sent without one; in the raw protocol set `Request.robot_id`. |
| `robot N has no sensor M`, `sensor M was removed` | Sensor ids are per robot and never reused; list them with `list_sensors`. |
| `step needs lockstep on and no step in progress` | Call `set_lockstep(true)` first, and have only one client drive the clock. See [Time and lockstep](./concepts/time-and-lockstep.md). |
| `the rgb camera has no frame yet` (also depth, segmentation, instance, fisheye) | The first read of a new camera starts it rendering. Retry; it can take about 2 s in a heavy world. |
| `has no sky system` | The level has no supported sky actor and no visible, non-static directional or sky light that can be controlled, so the requested sky operation is refused. See [Weather and time of day](./worlds/weather-and-daytime.md#sky-systems) and [Custom worlds](./worlds/custom-worlds.md#sky-weather-and-time-of-day). |
| `spawned nothing: could not place <entries>` | A scene spawn is all or nothing: every entry that cannot be placed is named and none of the scene is spawned. |
| `spawned nothing: the models did not import within 300 s` | Large glTF models were still importing. Retry with fewer or smaller models. |
| `the robot could not be spawned (is the default pawn an ARobotPawn?)` | The level's game mode is not FlightForge's, or its pawn class is not a robot pawn. Load the level with `switch_world`, which forces FlightForge's game mode. |
| `get_distance_batch needs 1 to 2000000 points and a positive max_radius`, `get_surface_height takes at most 100000 points` | Split the request. See [World queries](./worlds/world-queries.md). |
| `switch_world` fails with `unknown world` or `ambiguous` | Since 1.7 the simulator resolves the name before it touches the level and refuses one it does not know, or one that matches several maps; the current world stays loaded. | Take the name from `list_worlds`, or use a package path. See [Built-in worlds](./worlds/built-in-worlds.md#world-names). |

## Black, blank or wrong images

| Symptom | Cause | Fix |
|---|---|---|
| Image shows part of the airframe, or a black or grey close-up | The camera sits inside the airframe. The depth camera defaults to the base-link origin, and any camera explicitly mounted there has the same problem. | Give the sensor a `mount` pose in front of the body, with `add_sensor`'s `pose` or the config's `mount`. |
| Very dark image | It is night: `set_daytime` was set to a late hour, or the level is dark by design (caves, tunnels). | `set_daytime(12)` in worlds that have a sky, or check the level's lights. Caves and `sprind_lab` have no sky system. |
| Depth image blank in a Gaussian-splat world | The depth camera cannot see splats. | A known limit, see [Gaussian splats](./worlds/gaussian-splats.md). |
| Segmentation image has no labels | Meshes with no class rule have class 0. | Add rules to `FlightForgeClasses.yaml`, see [Custom worlds](./worlds/custom-worlds.md#segmentation-classes). |
| Instance image misses meshes | Translucent materials such as glass and particles are skipped. With a stock engine, Nanite meshes need `r.CustomDepth=3` in the project, and a level can label at most 255 distinct Nanite actors. Skeletal meshes use the dynamic-mesh path and are supported. | See the limits in [Custom worlds](./worlds/custom-worlds.md#segmentation-classes). |
| Same frame returned repeatedly (same `stamp`) | You read faster than the camera's `capture_rate` (30 Hz of simulated time by default), or in lockstep without stepping. | Match the rates; in lockstep, step between reads. |
| Frames arrive slower than `capture_rate` | Frame rate is the limit: cameras render only on ticks, so a 20 Hz camera at a low frame rate delivers less. | See [Slow simulation](#slow-simulation). |
| Frames stop after you stop reading | In free running a camera stops rendering about 1 s after its last read and restarts on the next. | Expected. The first frame after a pause can take a moment. |
| Images look aliased | The project has no anti-aliasing method set. | The simulator switches to temporal anti-aliasing at start and logs a warning; keep it. |

## Lidar and rangefinder return nothing

- The mesh has **no collision**. Lidar, rangefinder and the world queries trace collision, not the render mesh. See [Custom worlds](./worlds/custom-worlds.md#collision).
- Every point is NaN: the lidar's `range_m` is shorter than the distance to anything, or it is aimed at the sky. The rangefinder likewise reads NaN when nothing is within its range along its **−z** axis (downward with an identity mount).
- A raster lidar read less than one period after the last scan returns that scan again, with its old `stamp`. See [Lidar](./sensors/lidar.md).
- In a Gaussian-splat world the sensors see only the hidden collision mesh, which may not cover the scene.

## The robot falls through the floor, or starts at the wrong height

- The ground frame has z = 0 on the floor under a PlayerStart whose **Player Start Tag** is `UAV`. A level without one has its origin at the level origin, so z = 0 may be anywhere. Check with `get_world_origin` and `get_surface_height`, see [Custom worlds](./worlds/custom-worlds.md#ground-frame).
- A robot is spawned with `spawn_robot(position)` in **metres**. A value of `200` is 200 m, not 200 cm (0.x clients used cm).
- The floor has no collision: the robot sinks, or a lidar sees nothing.

## Crashes and world switches

### The simulator crashes when switching worlds

Two transitions have crashed the simulator in testing:

- switching **into** the `cave` world from another world (a crash in the renderer);
- switching **away** from the `erding_airbase` world (a crash in the engine's garbage collection).

The cause is not known. Start the simulator directly in the world you need (`-FlightForgePort` and the project's default map, or a freshly started simulator followed by `switch_world`), instead of switching out of or into those two. Every world switch discards robots, spawned objects and settings, so a restart costs little extra.

Other things to know about switches:

- `switch_world` answers once the new level ticks, so the reply means the world is up. Every robot went with the old world (`removed_robots` lists them): spawn again.
- A switch turns lockstep and the fixed timestep off.
- The first load of a large world can take a long time: one first load took over ten minutes (the `dead_spruce_forest` world). Later loads are faster.
- Which worlds a packaged build contains depends on how it was built; `list_worlds` shows what a build can open, and `switch_world` refuses any other name.

### The simulator crashes in `RHICreateTransition`

A stock Unreal Engine 5.7.0 crashes now and then with a write fault in `ConstructItems<FRHITransitionInfo>` under `FVulkanDynamicRHI::RHICreateTransition`, for instance right after a camera resolution change or on the first robot spawn. It is heap corruption in the 5.7.0 engine, not FlightForge. Use Unreal Engine **5.7.4**, where it is fixed.

### The GPU hangs or the simulator exits with a GPU fault

A hung GPU stalls the whole simulator without an error. On the FlightForge [patched engine](../development/engine-patch.md), `r.Vulkan.GPUTimeoutSeconds` (0, off, by default) makes the simulator report it: when the same GPU work stays unfinished for that many seconds it logs, prints the GPU breadcrumbs (start the simulator with `-gpucrashdebugging`) and exits with code 1. It is an engine console variable; how to set it in a Shipping build is TBD. A watchdog in the plugin also exits with code 3 when the render thread stops running its queued commands.

The kernel log may show NVIDIA Xid 32 or 13 against the simulator. In the cases traced, they came in the first post-process of a newly created camera view, on both the stock and the patched engine, and not in FlightForge code. The cause is not fixed. If you see them, report the driver version and the breadcrumbs.

## Slow simulation

Measure first: `get_fps` (frames per second of the engine) and the real-time factor of your run. Then, in order of impact:

1. Set every camera's `capture_rate` to the rate you actually read, and remove sensors you stopped reading (in lockstep a camera that has been read keeps rendering until removed).
2. Cap the frame rate with `-FlightForgeMaxFps=N` on shared machines. A cap also bounds the real-time factor under a fixed timestep: at `dt = 0.01` and 30 fps the simulation runs at 0.3 times real time.
3. Lower the graphics quality (`set_graphics_settings`): at `low`, captures are 55 to 70 percent cheaper.
4. Shrink the lidar grid or lower its `frequency`: the default 2048 x 128 lidar traces 262 144 rays per scan (on the CPU, or on the GPU with ray tracing).
5. Avoid the fisheye (five renders) and stereo (two) on weak GPUs, and prefer the warehouse to foliage-heavy worlds such as `valley`.
6. On a laptop, use `-FlightForgeLaptop`.

Numbers and the full list are in [Performance and hardware](./performance.md). A few specific slow cases:

- **The simulation runs below real time in lockstep.** The node or client sets the pace: each step waits for every due sensor. A step is a whole frame, so a low frame rate is a low real-time factor. Raise the step size (a larger `dt`) or lower sensor rates.
- **A scene spawn stalls other world work.** World-mutating operations share a mutex, and the game-thread portions of a spawn delay ticks and other game-thread requests. Independent connection threads can still answer simple reads such as `ping` and `get_time`. glTF models import in the background, but the spawn reply waits for them.
- **Frame time spikes right after reading many sensors at once.** Expected, it settles within seconds.
- **First read of a sensor is slow** (up to about 2 s in heavy worlds): shader compilation. Not a leak.

## Windowed and off-screen rendering

| | `-RenderOffScreen` | Windowed |
|---|---|---|
| Needs a display server | no | yes (an X or Wayland session, or a virtual display such as Xvfb) |
| Needs a GPU | **yes**, every camera is rendered on it | yes |
| Cost | none | presenting to a window; on a **software display such as Xvfb it costs about 23 ms per frame** |

- Use `-RenderOffScreen` on servers and over SSH, and for benchmarks. It removes the window, not the GPU work: an idle off-screen simulator still uses the GPU fully unless you set `-FlightForgeMaxFps`.
- A window is needed only for the in-game scene editor and cameras you want to watch. On a headless machine, give it a virtual display, and expect it to be slower.
- Off screen, the viewport resolution is held, so a level that applies its own graphics settings no longer resizes the viewport at start.
- When stopping an editor `-game` session from a script, signal the `UnrealEditor` process itself, not a wrapper script around it, or the engine may keep running (and keep holding its port).

## Still stuck

Collect: the API version (`Simulator().api_version`), the simulator build, the world, the GPU and driver, the exact error string, and, for a build that logs, the simulator output around the failure. Then see [Contributing](../development/contributing.md).
