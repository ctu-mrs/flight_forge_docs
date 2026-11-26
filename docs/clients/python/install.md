---
title: Install
sidebar_position: 1
---

The Python client is the package `flightforge` in the `python/` directory of the
[connector repository](https://github.com/ctu-mrs/mrs_flight_forge_connector). It is pure Python: nothing is
compiled, and it needs only `numpy` and `flatbuffers`.

## Requirements

- Python 3.8 or newer.
- `flatbuffers==25.12.19` (pinned, it must match the generated wire code) and `numpy`; both install
  automatically.
- A running FlightForge simulator that speaks API 1.x, reachable over TCP.

The `flightforge` package is **not currently published on PyPI** (the name returns 404 as of 2026-11-13). Install the 1.x client from the connector's `v1.0` development branch:

:::note Development-branch access
The public connector repository does not currently publish `v1.0`; cloning that branch requires access to the development work. A default clone is the older 0.x client and will not speak the API documented here.
:::

```bash
git clone -b v1.0 https://github.com/ctu-mrs/mrs_flight_forge_connector.git
cd mrs_flight_forge_connector

pip install ./python                # the client
pip install "./python[all]"         # plus gymnasium, mujoco and opencv-python
```

For development, install it editable: `pip install -e "python[all]"`.

## Optional extras

| Extra | Installs | Needed for |
|---|---|---|
| `vision` | `opencv-python` | Decoding JPEG and PNG camera frames |
| `gym` | `gymnasium>=0.29` | [Gymnasium environments](gymnasium.md) |
| `mujoco` | `mujoco>=3.0` | [MuJoCo bridge](mujoco.md) |
| `all` | all of the above | |
| `test` | `pytest>=7` and all of the above | Running the test suite |

RGB, stereo and fisheye cameras send JPEG by default. Frames decode with `opencv-python`, or with Pillow if OpenCV is missing. Without either, set an ordinary colour camera's encoding to `Compression.NONE` and its frames arrive raw. Instance segmentation is PNG-compressed `RGBA8`, and depth is uncompressed `MONO16`; see [Reading sensors](sensors.md#encodings).

## Check the installation

With a simulator running on the default port:

```python
from flightforge import Simulator

with Simulator() as sim:
    print(sim.api_version)       # e.g. (1, 3)
    print(sim.robots())
```

`Simulator()` connects to `127.0.0.1` on the port in the environment variable `FLIGHTFORGE_PORT`, or 8600 when it
is unset. It raises `FlightForgeConnectionError` when nothing listens there, and `FlightForgeError` when the
simulator speaks a different API major version.

```python
sim = Simulator("192.168.1.20", 8600, connect_attempts=20, retry_delay=1.0)
```

waits up to about 20 s for a simulator that is still starting.

## Run the tests

```bash
cd python
python3 -m pytest -q
```

The offline tests start a fake simulator on a local port. The live tests (marker `sim`) need a simulator on
`FLIGHTFORGE_PORT` and skip without one; `FF_ALLOW_WORLD_SWITCH=1` also enables the test that switches the map.
