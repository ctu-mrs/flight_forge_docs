---
title: Examples
sidebar_position: 6
---

The connector ships no separate example programs for C++: the runnable examples are the
[command-line tools](cli.md) in `examples/cli/`, which are small, self-contained uses of `SimulatorClient` and
`RobotClient`. Build them with the library (`BUILD_EXAMPLES`, on by default) and start a simulator first.

```bash
./build.sh
mkdir -p /tmp/frames
./build/examples/cli/capture_all /tmp/frames
```

| Program | Source | Shows |
|---|---|---|
| `debug_game_mode_cli` | `examples/cli/debug_game_mode_cli.cpp` | Connecting, the API version check, spawning and removing robots, weather, daytime, world switching, capture mode, scene YAML spawn and removal. |
| `debug_cli` | `examples/cli/debug-cli.cpp` | A `RobotClient` on its own connection: state, collision-checked `SetPose`, RGB, lidar, rangefinder and instance segmentation reads, camera info, sensor listing, joint velocities. |
| `capture_all` | `examples/cli/capture_all.cpp` | Spawning a robot on a shared `Connection`, switching a camera to raw output with `config->encoding`, reading every camera type (RGB, stereo, fisheye, instance segmentation, depth, event), decoding the pixel formats. |
| `profile_sensors` | `examples/cli/profile_sensors.cpp` | Timing calls with `std::chrono`, raw versus JPEG output, lidar channels. |
| `extract_gt` | `examples/cli/extract_gt.cpp` | `GetWorldMesh` and `GetDistanceBatch`, raising the receive timeout for long calls with `SharedConnection()->SetReceiveTimeout`. |

## Patterns worth copying

- **Shared connection**: `capture_all` and `profile_sensors` build one `std::make_shared<Connection>`, hand it to
  `SimulatorClient`, then to `RobotClient(connection, id)`. Requests from both clients share one socket.
- **Retrying connect**: `sim.Connect(5)` tries five times, 500 ms apart, which lets a script start while the
  simulator is still loading.
- **Raw frames**: set `config->encoding` to an `ImageEncodingT` with `compression = wire::Compression::NONE`,
  call the `Set...CameraConfig`, then read `Image::data` as packed rows in `Image::format`.
- **Warm-up reads**: `capture_all` reads a camera a few times and keeps the last frame, so the sensor has
  rendered with its new configuration; `profile_sensors` does one untimed call before measuring.

## More usage in the tests

The `tests/` directory of the connector holds three programs run by `ctest` (see [Build and link](build.md)).
`tests/sim_integration.cpp` exercises almost the whole API against a live simulator, one `FF_TEST` per feature
(sensor lifecycle, intrinsics and distortion round-trips, lockstep event cameras, scene editing, surface height,
collisions), and is the most complete source of call sequences. `tests/unit_tests.cpp` shows the clients against a
local fake server.

For Python equivalents see [Python examples](../python/examples.md).
