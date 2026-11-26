---
title: Run the simulator
sidebar_position: 2
---

The simulator is an Unreal Engine application with the FlightForge plugin. When it starts it opens one TCP port, 8600 by default, and waits for clients. It does nothing on its own: robots, sensors and world settings all come from clients.

## Packaged binary

The packaged simulator is a self-contained Linux build. **No public 1.x package or download URL has been published as of 2026-11-13.** The GitHub V0.11 release is the older, wire-incompatible 0.x simulator. If you have a 1.x package from an internal distribution, unpack it and run the `<Project>.sh` launcher in its `Linux/` directory (replace `<Project>` with the host project's name):

```bash
./Linux/<Project>.sh                     # a window, port 8600 on 127.0.0.1
./Linux/<Project>.sh -RenderOffScreen    # no window, for servers and SSH sessions
```

Otherwise, a 1.x simulator must currently be [built from source](../../development/build-from-source.md), which also requires access to the unpublished `v1.0` development branches and the host project's world content.

The simulator is ready when a client can connect. A quick check from Python:

```python
from flightforge import Simulator
print(Simulator().api_version)      # e.g. (1, 3)
```

:::note Shipping builds do not log
A packaged Shipping build prints nothing to the terminal. If it exits within a second or two of starting, the GPU most likely fails the Shader Model 6 check; see [Requirements](./requirements.md#gpu).
:::

## From the Unreal Editor

If you [set up an Unreal project](./unreal-project-setup.md) and [built the simulator from source](../../development/build-from-source.md), run the host project as a game, either from the editor (Play in a standalone game) or from the command line:

```bash
UnrealEditor /path/to/Host.uproject -game -RenderOffScreen -FlightForgePort=8600
```

The editor binary takes the same FlightForge flags as the packaged one. It uses more memory and CPU than a Shipping package and compiles shaders on first use of a world.

## Command-line flags

All flags go after the executable or launcher script.

| Flag | Default | Effect |
|---|---|---|
| `-FlightForgePort=N` | `8600` | TCP port the simulator listens on. |
| `-FlightForgeBindAddress=A` | `127.0.0.1` | IPv4 address to bind. `0.0.0.0` accepts connections on every interface. An invalid address falls back to `127.0.0.1` with a warning. |
| `-RenderOffScreen` | off | No window; rendering still uses the GPU. Use it on servers and over SSH. |
| `-FlightForgeMaxFps=N` | no cap | Caps the frame rate at N and keeps it capped (a world or `set_graphics_settings` cannot undo it). |
| `-FlightForgeLaptop` | off | Low-end preset: scalability `low`, main viewport at 25 % screen percentage, cameras at 50 %, no volumetric clouds, no main viewport rendering unless `-FlightForgeViewport` is given, and a 30 fps cap unless `-FlightForgeMaxFps` says otherwise. `set_graphics_settings` can still raise the quality of sensor images. |
| `-FlightForgeCameraScreenPercentage=N` | viewport's | Render resolution of RGB, stereo and fisheye cameras in % of the image. Wins over the laptop preset. See [Performance](../performance.md#knobs). |
| `-FlightForgeNoViewport` | off | Render only the sensor views, not the main viewport. `-FlightForgeViewport` turns it back on under `-FlightForgeLaptop`. See [Performance](../performance.md). |
| `-FlightForgeLibrary=a.yaml,b.yaml` | none | [Object libraries](../worlds/object-library.md) to load at start, comma-separated, in addition to every `FlightForge/Libraries/*.yaml` in the project directory. |
| `-FlightForgeGameModePort=N` | | Older spelling of `-FlightForgePort`; `-FlightForgePort` wins when both are given. |
| `-FlightForgeDroneStartPort=N` | | Ignored since 1.0 (robots no longer have their own ports); logs a warning. |

Standard Unreal Engine flags also apply, for example `-windowed -ResX=1280 -ResY=720` for the window size.

:::tip Frame cap and lockstep
The frame cap limits ticks per second. With a [fixed timestep or in lockstep](../concepts/time-and-lockstep.md) that also bounds the real-time factor: at a 0.01 s timestep and 30 fps the simulation runs at 0.3 × real time. See [Performance and hardware](../performance.md).
:::

## Port and bind address

The simulator binds to **127.0.0.1:8600**, so by default only clients on the same machine can connect. For a client on another machine, either:

- start the simulator with `-FlightForgeBindAddress=0.0.0.0` (or the address of one interface) and open the port in the firewall, or
- keep the default and forward the port over SSH, which needs no firewall change and encrypts the traffic:

```bash
ssh -N -L 8600:127.0.0.1:8600 user@gpu-server
```

The protocol has no authentication or encryption. Do not expose the port to untrusted networks.

Clients choose the address and port as follows:

| Client | Address | Port |
|---|---|---|
| Python `Simulator(address, port)` | `127.0.0.1` | `FLIGHTFORGE_PORT` environment variable, else 8600 |
| C++ `SimulatorClient(address, port)` | `127.0.0.1` | 8600 (`Connection::kDefaultPort`) |
| ROS 2 node | `simulator_ip` parameter | `simulator_port` parameter, 8600 |

## Headless servers

`-RenderOffScreen` removes the window but not the GPU work: every camera is rendered on the GPU, and the main viewport is still drawn (off screen) every frame. The machine therefore needs a working GPU driver even without a display. No X server is needed.

Without a frame cap an idle simulator renders as fast as it can, which keeps the GPU near full load even with no client connected. On a shared server, start it with `-FlightForgeMaxFps=30` (or the rate your sensors need) to leave the GPU to others.

## Multiple instances

Several simulators can run on one machine, each with its own port:

```bash
./Linux/<Project>.sh -RenderOffScreen -FlightForgePort=8600 &
./Linux/<Project>.sh -RenderOffScreen -FlightForgePort=8601 &
```

Each instance is a full engine with its own world, video memory (2 to 4.5 GB each) and frame rate; they compete for the same GPU. For several robots in the same world, use one simulator: robots are cheap, and the [ROS node](../../clients/ros/configuration.md) and the client libraries handle many robots on one connection.

## Stopping

Close the window, or send the process `SIGINT`/`SIGTERM`. Clients see the connection close.

When stopping an editor `-game` session from a script, signal the `UnrealEditor` process itself rather than a wrapper script around it, or the engine may keep running.
