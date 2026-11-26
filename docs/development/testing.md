---
title: Testing
sidebar_position: 8
---

There are four layers of tests, one per piece that moves together, and a set of sweeps that need a running world.

| Layer | Where | Needs a simulator | What it protects |
|---|---|---|---|
| Plugin automation tests | `FlightForgePlugin/Source/FlightForgeCore/Tests/` | `Api` and `Math`: no. `Segmentation`: a running level | The server's dispatch, frame and camera math, the sky and surface queries, instance segmentation |
| Connector C++ | `mrs_flight_forge_connector/tests/` | `sim_integration` only | Wire round trips, the client against a local fake, the whole API against a simulator |
| Connector Python | `mrs_flight_forge_connector/python/tests/` | `-m sim` tests only | The same, for the Python client |
| ROS node | `test/` in the node's repository | No | Config loading, conversions, the sensor scheduler, ground handling |

A change that touches the wire is tested in all of them. Run the plugin tests and the offline connector tests while you work, and the live suites before you hand over.

## Plugin automation tests

The tests use Unreal's automation framework (`IMPLEMENT_SIMPLE_AUTOMATION_TEST`, compiled under `WITH_DEV_AUTOMATION_TESTS`), so they run in an editor build, from the Session Frontend's Automation tab or from the command line. Each group of names is a filter:

| Filter | Tests | Needs |
|---|---|---|
| `FlightForge.Math` | `SpawnTransformInverse`, `WireFrame`, `SpawnYamlRoundTrip`, `Intrinsics`, `DistortionLut`, `NoiseDeterminism`, `CameraInfo`, `FisheyeCalibration` | Nothing |
| `FlightForge.Api` | `Handlers` (every `RequestBody` has a handler), `Verify` (ping, garbage, truncated and unknown-robot requests), `InstructionTimeout`, `SkyControl`, `SurfaceHeight` | Nothing; `SkyControl` and `SurfaceHeight` build their own empty world |
| `FlightForge.Segmentation` | `ClassCoverage`, `TraceDiff` | A running level with rendering. `FlightForge.Segmentation.MinClassifiedShare` is the threshold console variable used by `ClassCoverage`, **not** a separate test. |

From the command line, with the host project from [Build from source](./build-from-source.md) and no rendering for the first two groups:

```bash
<Engine>/Engine/Binaries/Linux/UnrealEditor-Cmd /path/to/<Project>.uproject \
  -ExecCmds="Automation RunTests FlightForge.Api;Quit" -unattended -nopause -nullrhi -stdout
```

Run the math group separately by replacing `FlightForge.Api` with `FlightForge.Math`, or name one test (`FlightForge.Math.WireFrame`). Do **not** use the prefix `FlightForge` with `-nullrhi`: that selects `FlightForge.Segmentation.*` too, which needs a loaded level and renderer. The log ends with a result per test, and `Test Completed. Result={Fail}` lines name what failed. Build the project's editor target first (see [Compile](./build-from-source.md#compile)).

The segmentation tests compare every pixel of the instance-id pass with a physics line trace through the same pixel, and check how much of the world has a class. They need a loaded level and a renderer, so start the engine on a map:

```bash
<Engine>/Engine/Binaries/Linux/UnrealEditor-Cmd /path/to/<Project>.uproject /Game/<path to map> \
  -game -RenderOffScreen -unattended -nopause -nosplash -stdout \
  -ExecCmds="Automation RunTests FlightForge.Segmentation"
```

These tests don't quit the engine; stop it once the log says `Automation Test Queue Empty`. `tools/audit_worlds.sh` does this for every map of a host project (one launch per map, one summary line each) and writes per-world class coverage CSVs to `Saved/FlightForge/` and its logs and a `summary.txt` to `Saved/FlightForge/audit_<engine>/`. It takes `-e src|stock` to pick the host (the patched source engine or the stock one), `-p` for the host project directory, `-o` for the output directory and optional map names; the host project must hold a `run-editor.sh` wrapper that launches the editor with the right library path, so adapt the script if yours doesn't. Per-world exclusions, game modes, rig poses and collision stand-ins are in `tools/audit_worlds.tsv`. `FF_PORT` (default 18600) sets the server port, `FF_MAP_TIMEOUT` the per-map budget in seconds, and `FF_RETRY=0` scores the first launch only. In a running editor the `FlightForge.AuditClasses` console command reports one world's class coverage.

When you add a test, give it a name under one of the three prefixes, a header comment saying what it needs, and the `//{` fold style the other test files use.

### What each `Api` test pins down

- `Handlers`: adding a `RequestBody` member without registering it fails here.
- `Verify`: ping echoes its `seq`; garbage, a truncated request and a request for an unknown robot get an error reply (still carrying the `seq`) rather than crashing the server.
- `InstructionTimeout`: an instruction nobody runs gives up after its timeout, is marked, and never runs afterwards; one already run is waited out without a timeout.

## Connector, C++

Build with tests on. The `fpng` dependency is fetched by gitman:

```bash
cd mrs_flight_forge_connector
gitman install
cmake -S . -B build -DBUILD_TESTS=ON
cmake --build build -j
ctest --test-dir build --output-on-failure
```

`BUILD_TESTS` adds three executables, all registered with CTest:

| Test | Needs a simulator | Purpose |
|---|---|---|
| `wire_roundtrip` | No | Every wire message built, verified and read back, including against the compiled schema |
| `unit_tests` | No | Pure client logic and the transport against a local fake server (frame header, malformed replies, timeouts) |
| `sim_integration` | Yes | The whole API against a live simulator. Exits with code 77, which CTest reports as skipped, when nothing answers |

When the plugin repository is the connector's parent directory (the development layout, with the connector checked out inside it), three more tests run: `wire_mirror_generated` and `wire_mirror_flatbuffers` check that the plugin's and the connector's generated headers are identical, and `wire_generated_fresh` runs `tools/generate_wire.sh` in check mode to confirm that nothing is stale. The last builds the pinned `flatc` into `~/.cache` on first use, which takes a while.

The test executables share a small framework (`tests/test_framework.h`) with `FF_TEST`, `FF_CHECK`, `FF_CHECK_NEAR`, `FF_REQUIRE` and `fftest::Skip(reason)`. Run a subset by substring of the test name, and point `sim_integration` at the simulator's port:

```bash
FLIGHTFORGE_PORT=18600 FF_FILTER=Rangefinder ./build/tests/sim_integration
```

`sim_integration` connects to `127.0.0.1` on `FLIGHTFORGE_PORT` (default 8600) and spawns an `x500` robot labelled `test` at 2 m. Its scene tests place the engine's own `/Engine/BasicShapes/Cube`, so no host content is assumed. Tests that need a feature the loaded world lacks (a sky system, a day cycle) skip with a reason; `FF_EXPECT_SKY=1` turns a missing sky into a failure for runs on a world that has one.

## Connector, Python

```bash
cd mrs_flight_forge_connector/python
pip install -e '.[test]'
python3 -m pytest -q
```

The `test` extra installs `pytest`, `opencv-python`, `gymnasium` and `mujoco`. The offline tests (`test_client.py`, `test_units.py`, `test_wire.py` and the mirror checks) run the client against `fake_simulator.py`, a local server that speaks the framing and answers with scripted replies. The live tests are all marked `sim`:

```bash
FLIGHTFORGE_PORT=18600 python3 -m pytest -m sim -q     # only the live ones
python3 -m pytest -m "not sim" -q                      # only the offline ones
```

They skip cleanly when no simulator answers. Environment switches:

| Variable | Effect |
|---|---|
| `FLIGHTFORGE_PORT` | The simulator's port, default 8600 |
| `FF_ALLOW_WORLD_SWITCH=1` | Also runs the test that switches the loaded map |
| `FF_EXPECT_SKY=1` | A world without a sky is a failure instead of a skip |
| `FF_MODEL_DIR` | A directory of glTF models for the spawn tests; the test skips if none is found |

`test_wire_ops_doc.py` fails if a `RequestBody` member is missing from `docs/wire-1.0-ops.md` in the plugin repository, or if that file names a message the schema doesn't have. `test_wire_mirror.py` checks the generated bindings against the plugin and against a fresh `flatc` run, and skips when the plugin repository isn't next to the connector.

## ROS node

The node's tests are GoogleTest cases in one executable, `test_sensors`, built when `BUILD_TESTING` is on. They need no simulator:

```bash
cd ~/ros_ws                      # a workspace with the node's dependencies
colcon build --packages-select mrs_uav_flightforge_simulator
colcon test --packages-select mrs_uav_flightforge_simulator --event-handlers console_direct+
colcon test-result --verbose
```

The files in `test/` cover the sensor config loader (with YAML fixtures in `test/fixtures/`, including bad keys and bad types), the image, lidar and event conversions, the mount frames (`rangefinderPose` and friends), the lockstep sensor scheduler, and the ground and landing logic. The package's GitHub workflows call the shared `ctu-mrs/ci_scripts` build and test jobs.

A change to the connector API that the node uses is tested by moving the node's `.gitman.yaml` pin to the connector commit and rebuilding, see [Adding an op](./adding-an-op.md#8-the-ros-node-if-it-uses-the-op).

## Live tests against a running simulator

The live suites and the sweeps run against a simulator you start yourself, so they work against the editor (`-game`) and a [packaged build](./packaging.md) alike. A few rules save time:

- **Use a dedicated port.** Start the test simulator with `-FlightForgePort=18600` (or any free one) and pass the same to the tests, so a simulator you use for other work is never the one under test. Check with `ss -ltnp` that only one process listens: two listeners on a port split the requests between them and give flaky failures.
- **Start it clean.** A stopped ROS node leaves its robot in the world; a leftover robot at the origin is read by the rangefinder tests. Restart the simulator before a full run, and give it a few seconds after the port opens (`get_fps` reads 0 until the game mode has ticked).
- **Pick a world with what you test.** The Warehouse uses the ordinary-lights fallback: setting the clock works, but weather and an animated day cycle do not, so tests that require Ultra Dynamic Sky skip. Use a world with Ultra Dynamic Sky and Weather for those tests.
- **Expect rendering costs.** Camera tests wait on real renders; the first frame of a cold camera can take a second or two.
- **Mind the disk.** A headless run with `-stdout` writes a lot of log, and the derived-data cache grows; a full disk stops the shell as well as the simulator.

The sweeps in `tools/` check things no unit test sees and are run with `PYTHONPATH=<connector>/python`:

| Script | Checks |
|---|---|
| `sweep_sky.py` | Weather and time of day on every world of a host project |
| `sweep_world_names.py` | Every world `list_worlds` names (or the names given) opens its level, is reported as current and takes a robot |
| `bench_cameras.py` | Camera render cost per camera type and rig, and raw snapshots for image comparisons across cvar settings; see [Console variables](./cvars.md) |
| `look_compare.py` | Each colour camera view against the main viewport on the same pose, field of view and size, per scalability level |
| `lumen_share.py` | Lumen memory and camera warm-up, per-camera Lumen scenes against the shared one |
| `audit_worlds.sh` | The segmentation tests on every world, see above |

## Before you hand a change over

1. `FlightForge.Api` and `FlightForge.Math` pass.
2. `ctest` offline tests and `pytest -m "not sim"` pass; `FF_WIRE_CHECK=1 tools/generate_wire.sh` reports no drift.
3. The live C++ and Python suites pass against a fresh simulator on the editor build, and for packaging-sensitive changes against a Shipping package.
4. `colcon test` passes for the node, if the connector API it uses changed.
