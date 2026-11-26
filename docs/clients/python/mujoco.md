---
title: MuJoCo bridge
sidebar_position: 6
---

`flightforge.MujocoBridge` splits the work between two simulators: [MuJoCo](https://mujoco.org) integrates the
dynamics in your Python process, and FlightForge renders the scene and serves the sensors. Every step, the bridge
advances MuJoCo and pushes the tracked body's pose to a FlightForge robot with the asynchronously applied
`Robot.set_pose_async`.

Install with `pip install "./python[mujoco,vision]"`. `flightforge.MujocoBridge` is `None` when `mujoco` is not
installed.

```mermaid
sequenceDiagram
  participant You as Your controller
  participant MJ as MuJoCo (in-process)
  participant FF as FlightForge
  You->>MJ: data.ctrl[:] = u
  You->>MJ: bridge.step() runs mj_step x substeps
  MJ-->>FF: set_pose_async(body pose)
  You->>FF: robot.rgb(), robot.lidar_scan(), ...
  FF-->>You: frames rendered at the mirrored pose
```

## Frames

MuJoCo's world frame is right-handed, z up and in metres, like the ground frame, so the only conversions are the
quaternion order (MuJoCo's `(w, x, y, z)` becomes `(x, y, z, w)`) and `origin`, the position of MuJoCo's origin in
the ground frame. A body at MuJoCo `z = 1` with `origin=(0, 0, 0)` is 1 m above the floor.

## API

```python
MujocoBridge(robot, model, body=None, origin=(0.0, 0.0, 0.0), substeps=1)
```

| Argument | Meaning |
|---|---|
| `robot` | The `flightforge.Robot` to mirror the pose into. |
| `model` | An MJCF path or a `mujoco.MjModel`. |
| `body` | Name of the body to mirror; default the first body with a free joint. Raises `ValueError` if there is no free joint or an explicitly named body does not exist. |
| `origin` | MuJoCo's origin in the ground frame, m. |
| `substeps` | `mj_step` calls per `step()`. |

| Member | Meaning |
|---|---|
| `model`, `data` | The `MjModel` and `MjData`; write controls to `data.ctrl`. |
| `step(push_pose=True)` | Runs `substeps` physics steps, then pushes the pose. |
| `push_pose()` | Sends the current pose with `set_pose_async`. |
| `pose()` | The tracked body as a ground-frame `Pose`. |
| `reset(keyframe=None)` | `mj_resetData`, or `mj_resetDataKeyframe` with a named keyframe, then `mj_forward` and a pose push. An unknown keyframe raises `ValueError`. |
| `sim_time` | MuJoCo's `data.time`, s. |

The module also exposes `mujoco_pose(xpos, xquat, origin=(0, 0, 0))` and `quat_wxyz_to_xyzw(quat)`.

## Example: hover

```python
import mujoco
import numpy as np
from flightforge import MujocoBridge, Simulator

MJCF = """
<mujoco model="quad">
  <option timestep="0.002" gravity="0 0 -9.81"/>
  <worldbody>
    <body name="drone" pos="0 0 1">
      <freejoint/>
      <geom type="box" size="0.12 0.12 0.03" mass="1.2"/>
      <site name="thrust"/>
    </body>
  </worldbody>
  <actuator><motor site="thrust" gear="0 0 20 0 0 0"/></actuator>
</mujoco>
"""

sim = Simulator()
robot = sim.spawn_robot((0.0, 0.0, 1.0), "x500")
bridge = MujocoBridge(robot, mujoco.MjModel.from_xml_string(MJCF), body="drone", substeps=5)

for step in range(2000):
    z, vz = bridge.data.qpos[2], bridge.data.qvel[2]
    bridge.data.ctrl[:] = np.clip((1.2 * 9.81 + 8.0 * (2.0 - z) - 4.0 * vz) / 20.0, 0.0, 1.0)
    bridge.step()
    if step % 200 == 0:
        image, stamp = robot.rgb()

sim.remove_robot(robot)
sim.close()
```

## Timing

The bridge does not synchronise clocks. MuJoCo's time advances with `mj_step`; FlightForge renders whatever pose
arrived last, stamped with its own simulated time. Two ways to keep them aligned:

- **Free running**: step MuJoCo at about wall-clock speed and read sensors as you go. Simple, but the sensor
  stamps and MuJoCo's `data.time` are separate clocks.
- **Lockstep**: put FlightForge on a fixed timestep equal to MuJoCo's timestep times `substeps`, enable lockstep,
  and call `sim.step()` after each `bridge.step()`, so both clocks advance by the same amount per iteration. This
  is how the ROS 2 node pairs its own dynamics with the renderer: push the poses, then step. See
  [Time and lockstep](../../guide/concepts/time-and-lockstep.md).

`set_pose_async` teleports without collision checking; contacts are MuJoCo's job. It still waits for the request's acknowledgement over TCP, but not for the game thread to apply the pose. Only the tracked body's pose is mirrored; joints of an articulated MuJoCo model are not.

## Several robots

Give each robot its own connection (`spawn_robot(..., own_connection=True)`) and its own bridge, and step each
in its own thread; see the parallel robots script in [Examples](examples.md).
