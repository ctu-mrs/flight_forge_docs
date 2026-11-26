---
title: First flight in Python
sidebar_position: 3
---

This page takes you from a running simulator to a drone that has flown a few metres and an image saved to disk, using the pure-Python client. It assumes the simulator is [running](./run-the-simulator.md) on the same machine with the default port, 8600.

## 1. Install the client

The package `flightforge` lives in the `python/` directory of the connector repository and needs only `numpy` and `flatbuffers`. Use the `v1.0` branch; a default clone is the incompatible 0.x client. The branch is not yet public, so this command requires development-branch access:

```bash
git clone -b v1.0 https://github.com/ctu-mrs/mrs_flight_forge_connector.git
pip install ./mrs_flight_forge_connector/python
```

See [Install](../../clients/python/install.md) for the optional extras (OpenCV for decoding images, Gymnasium, MuJoCo).

## 2. Fly and take a picture

Save this as `first_flight.py`:

```python
import math
import time

from flightforge import Compression, Pose, Simulator

sim = Simulator()                                   # 127.0.0.1, FLIGHTFORGE_PORT or 8600
print("simulator API", sim.api_version)

sim.switch_world("warehouse")                       # returns once the new world ticks

# an x500 quadrotor 1.5 m above the floor, facing +x
robot = sim.spawn_robot(Pose.at(0.0, 0.0, 1.5), "x500", label="uav1")

# 3 m forward while turning 90 degrees to the left, as 50 small teleports
for i in range(51):
    s = i / 50
    result = robot.set_pose(Pose.at(3.0 * s, 0.0, 1.5, yaw=math.pi / 2 * s), collide=True)
    if result.hit:
        print("stopped by a collision at", result.impact_point)
        break
    time.sleep(0.04)

print("position [m]:", robot.get_position())

time.sleep(0.2)                                     # let the camera render the final pose
frame = robot.rgb(decode=False)                     # the first read adds a default RGB camera
assert frame.compression == Compression.JPEG        # the default encoding
with open("rgb.jpg", "wb") as f:
    f.write(frame.data.tobytes())
print(f"saved a {frame.width}x{frame.height} image taken at sim time {frame.stamp:.3f} s")

sim.remove_robot(robot)
sim.close()
```

Run it:

```bash
python3 first_flight.py
```

You should see the drone move in the simulator window (if it has one) and find `rgb.jpg` next to the script.

## What happened

- `Simulator()` connected to the simulator and checked that it speaks API 1.x; a different major version raises `FlightForgeError`.
- `switch_world` takes a name from `list_worlds` and returns once the new world ticks, so the script can use the world straight away. An unknown name is refused. Any robot from the old world is gone (`removed_robots` in the reply).
- Positions and orientations are in the **ground frame**: metres, x forward, y left, z up from the floor under the level's start point. `Pose.at(x, y, z, yaw)` builds a pose with a yaw in radians. See [Frames and units](../concepts/frames-and-units.md).
- FlightForge has no dynamics: `set_pose` teleports the robot. With `collide=True` the robot sweeps from its old pose to the new one and stops at the first obstacle, reported in `result.hit` and `result.impact_point`.
- The robot had no sensors. Reading a sensor type the robot does not have adds a default one: a 640x480 RGB camera with a 90° field of view, 0.25 m in front of the base, capturing at 30 Hz of simulated time.
- The frame arrives JPEG-compressed, so its bytes are a valid `.jpg` file. `robot.rgb()` without `decode=False` returns an `(H, W, 3)` RGB numpy array instead, which needs `opencv-python` or Pillow.

:::tip Exact frames
In free-running mode the camera renders on its own schedule, which is why the script waits briefly before reading. For results that repeat exactly, run the simulator in lockstep and read sensors after each `step`; see [Time, lockstep and capture rates](../concepts/time-and-lockstep.md).
:::

## Next steps

- [Simulator API](../../clients/python/simulator.md) and [robots](../../clients/python/robots.md) in the Python client.
- Add and configure [sensors](../../clients/python/sensors.md): depth, lidar, stereo, segmentation and more.
- Runnable [examples](../../clients/python/examples.md), [Gymnasium environments](../../clients/python/gymnasium.md) and a [MuJoCo dynamics bridge](../../clients/python/mujoco.md).
