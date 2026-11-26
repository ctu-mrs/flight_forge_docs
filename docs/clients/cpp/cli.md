---
title: Command-line tools
sidebar_position: 5
---

The connector builds five small programs from `examples/cli/` when `BUILD_EXAMPLES` is `ON` (the default; see
[Build and link](build.md)). They land in `build/examples/cli/`. All of them connect to `127.0.0.1:8600` unless
told otherwise by environment variables:

| Variable | Default | Meaning |
|---|---|---|
| `FLIGHTFORGE_ADDRESS` | `127.0.0.1` | Simulator host. |
| `FLIGHTFORGE_PORT` | `8600` | Simulator TCP port. |

```bash
./build.sh
FLIGHTFORGE_PORT=18600 ./build/examples/cli/debug_game_mode_cli
```

Each tool needs a running simulator ([Run the simulator](../../guide/getting-started/run-the-simulator.md)). They
are also the shortest working references for the client API; see [Examples](examples.md).

| Tool | Purpose |
|---|---|
| [`debug_game_mode_cli`](#debug_game_mode_cli) | Interactive simulator-level calls |
| [`debug_cli`](#debug_cli) | Interactive calls on one robot |
| [`capture_all`](#capture_all) | One frame from every camera to PNG files |
| [`profile_sensors`](#profile_sensors) | Per-call latency of every sensor |
| [`extract_gt`](#extract_gt) | World mesh and exact distances as ground truth |

## debug_game_mode_cli

```bash
./build/examples/cli/debug_game_mode_cli
```

Takes no arguments. It connects, checks the API major version against `SimulatorClient::kApiMajor` (exiting if
they differ), then prints a menu and reads one command per line. Optional arguments are shown in brackets; each
command prints `ok` or `error: ...`.

| Command | Call |
|---|---|
| `0` | `Ping` |
| `1` | `ListRobots`: prints id, name, label and kind |
| `2 [NAME] [X Y Z] [LABEL]` | `SpawnRobot` (defaults `x500`, `0 0 2`); prints the new id |
| `3 [ID]` | `RemoveRobot` |
| `4` | `GetCaptureMode` |
| `5 [MODE]` | `SetCaptureMode`: 0 all frames, 1 on movement, 2 on demand |
| `6` | `GetFps` and `GetTime`: frame rate, simulated time and time dilation |
| `7 [ID]` | `SetWeather` with the `wire::Weather` value (0 sunny, 1 cloudy, 2 foggy, ...) |
| `8 [HOUR] [MINUTE]` | `SetDaytime` (default 12 0) |
| `9 [NAME]` | `SwitchWorld`; a name printed by `l` or a package path |
| `l` | `ListWorlds`: prints each world name, marking the loaded one `(loaded)` |
| `a [QUALITY]` | `SetGraphicsSettings`: 0 low to 4 cinematic (default 2) |
| `b [0 or 1]` | `SetMutualVisibility` |
| `c [PATH]` | `SpawnObjectsFromYaml` with the file at `PATH`; prints object ids. See [Scene YAML](../../api/scene-yaml.md) |
| `d [ID]` | `RemoveSpawnedObject`; a negative id removes all |
| `e` | `GetWorldOrigin`: where the ground-frame origin sits in Unreal coordinates, in cm |
| `x` | Exit |

## debug_cli

```bash
./build/examples/cli/debug_cli <robot_id>
```

Opens its own connection for one robot (the id printed by `debug_game_mode_cli` command `2`, or returned by
`SpawnRobot`) and shows a menu. Every command prints the round-trip time in milliseconds.

| Command | Call |
|---|---|
| `1` | `GetState`: pose and stamp |
| `2 [X Y Z] [YAW]` | `SetPose` with collision (defaults `0 0 2 0`); yaw in degrees |
| `3` | `GetRgbCameraData`: size, compression and bytes |
| `4` | `GetLidarScan` with intensity and labels: point count, returns, sensor pose |
| `5` | `GetLidarConfig` |
| `6` | `GetRgbCameraConfig` |
| `7` | `GetRangefinderData` |
| `8` | `GetInstanceSegData` |
| `9` | `GetCameraInfo`: every camera's size and intrinsics |
| `a` | `ListSensors` |
| `b [RAD/S ...]` | `SetJointVelocities` |
| `x` | Exit |

Sensor commands address the robot's first sensor of the type, which is created on first use.

## capture_all

```bash
mkdir -p /tmp/frames  # capture_all does not create its output directory
./build/examples/cli/capture_all /tmp/frames
# or: ./build/examples/cli/capture_all [existing_output_dir]
```

Spawns an `x500` labelled `capture_all` at `(0, 0, 2)`, reads one frame from every camera type, writes each as a
PNG into `output_dir` (default `.`) and removes the robot. **The output directory must already exist.** The tool explicitly requests raw output for RGB, stereo and fisheye; instance segmentation is decoded from its compressed PNG. Depth, instance ids and events are colourised so they can be eyeballed.

| File | Source |
|---|---|
| `rgb.png` | RGB camera |
| `stereo_left.png`, `stereo_right.png` | Stereo camera |
| `fisheye.png` | Fisheye camera |
| `instances.png` | Instance segmentation (hashed colour per id, black for background) |
| `depth.png` | Depth camera, red near to blue far |
| `events.png` | Event camera: red brighter, blue darker, from a short yaw sweep |

The tool links [fpng](https://github.com/richgel999/fpng) for encoding (fetched by `gitman install`) and uses
`stb_image` to decode the instance PNG. Sensor failures and undecodable instance frames are skipped. PNG open/write failures are reported as `could not write ...`; they do not by themselves make the process return nonzero.

## profile_sensors

```bash
./build/examples/cli/profile_sensors
```

Spawns an `x500`, then calls each of these 20 times after one warm-up and prints the median and 90th percentile
latency in milliseconds, marking rows that returned errors: `ping`, `get_state`, `set_state`, `rgb jpeg`, `rgb raw`,
`stereo`, `fisheye`, `depth`, `instances`, `events`, `lidar`, `lidar + channels`, `rangefinder`.
It measures the path a real C++ client takes, including copying the payload. Build in `Release`, as an
unoptimised build dominates the numbers (see [Performance](../../guide/performance.md)). The robot is removed at
the end.

## extract_gt

```bash
./build/examples/cli/extract_gt mesh [--center x y z] [--extent x y z] [--max-tris N] [-o out.ply]
./build/examples/cli/extract_gt dist points.bin [--max-radius M] [--tolerance M] [--terrain-only] [-o out.bin]
```

Offline ground truth for mapping and perception benchmarks. All coordinates are in the ground frame, metres. Both
modes block the simulator's game thread while they run, and the tool waits up to 10 minutes for the reply.

**`mesh`** calls `GetWorldMesh` and writes an ASCII PLY.

| Option | Default | Meaning |
|---|---|---|
| `--center x y z` | 0 0 0 | Centre of the box to export, m. |
| `--extent x y z` | 0 0 0 | Half-size of the box, m. An extent of 0 or less on any axis exports the whole world. |
| `--max-tris N` | 0 | Triangle cap; 0 takes the simulator's default. The tool reports when the result is truncated. |
| `-o` | `world.ply` | Output file. |

**`dist`** reads `points.bin`, a packed array of float32 `x y z` triples, calls `GetDistanceBatch` and writes one
float32 distance per point, equal to `--max-radius` when nothing is nearer and 0 inside geometry.

| Option | Default | Meaning |
|---|---|---|
| `--max-radius M` | 5.0 | Search radius, m. |
| `--tolerance M` | 0.001 | Accuracy, m. |
| `--terrain-only` | off | Measure against the landscape and actors tagged terrain only. |
| `-o` | `distances.bin` | Output file. |

```python
import numpy as np
pts = np.random.uniform(-10, 10, (1000, 3)).astype(np.float32)
pts.tofile("points.bin")
# then: ./extract_gt dist points.bin --max-radius 10
d = np.fromfile("distances.bin", dtype=np.float32)
```

See [World queries](../../guide/worlds/world-queries.md) for what the distance and mesh calls return.
