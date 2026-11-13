---
title: Gymnasium environments
sidebar_position: 5
---

`flightforge.gym_envs` provides two [Gymnasium](https://gymnasium.farama.org) environments for goal-reaching
navigation in the running simulator. Install them with `pip install "./python[gym,vision]"`.

| Id | Class | Observation |
|---|---|---|
| `FlightForge/CameraNav-v0` | `flightforge.gym_envs.camera_env.FlightForgeCameraEnv` | RGB image |
| `FlightForge/LidarNav-v0` | `flightforge.gym_envs.lidar_env.FlightForgeLidarEnv` | Lidar ranges and goal direction |

Both ids are registered through the `gymnasium.envs` entry point when the package is installed, and also on
`import flightforge.gym_envs`.

```python
import gymnasium
import flightforge.gym_envs  # noqa: F401, registers the ids when running from a checkout

env = gymnasium.make("FlightForge/CameraNav-v0", render_mode="rgb_array", max_steps=100)
observation, info = env.reset()
for _ in range(100):
    observation, reward, terminated, truncated, info = env.step(env.action_space.sample())
    if terminated or truncated:
        break
env.close()
```

## The task

The robot starts at `start_position` and must reach `goal_position`. Actions move it by teleporting with
collision checking (`Robot.set_pose(..., collide=True)`), so the environments need no dynamics model. To put
dynamics in the loop, write a custom environment around the [MuJoCo bridge](mujoco.md).

### Action space

`Box(-1.0, 1.0, shape=(4,), float32)`: `[dx, dy, dz, dyaw]`. The position step is `action[:3] * action_step`
metres in the ground frame; the yaw step is `action[3] * yaw_step` rad, wrapped to `[-pi, pi)`. Actions are
clipped to `[-1, 1]`.

### Reward and termination

Each step's reward is the decrease in distance to the goal, in metres. A collision subtracts
`collision_penalty`; reaching within `goal_threshold` of the goal adds `goal_reward`.

- `terminated` when the robot collided (the swept move hit something, or `Robot.crashed()` is true) or reached
  the goal.
- `truncated` after `max_steps` steps.
- `info` holds `distance` (m), `crashed` and `reached`; `reset()` returns `info = {"distance": ...}`.

`reset()` spawns the robot on first use, then teleports it to `start_position` with yaw 0. `close()` removes the
robot and closes the simulator connection if the environment opened it.

### Observations

**CameraNav**: `Box(0, 255, shape=(image_height, image_width, 3), uint8)`, the RGB image of the robot's default
camera. If the camera renders a different size, the frame is resized with OpenCV; without OpenCV a size mismatch
raises. Configure the camera resolution to match to avoid the resize.

**LidarNav**: `Box(-1.0, 1.0, shape=(beam_count + 3,), float32)`: the beam ranges divided by the lidar's range
and clipped to `[0, 1]` (no return reads as 1), followed by the unit vector to the goal in the ground frame. When
`beam_count` or `beam_range` is not given, the environment spawns the robot at construction and reads
`horizontal_rays * vertical_rays` and `range_m` from the lidar's config.

`render_mode="rgb_array"` makes `render()` return the robot's RGB frame.

## Parameters

Pass these as keyword arguments to `gymnasium.make` or the class.

| Argument | Default | Meaning |
|---|---|---|
| `address` | `"127.0.0.1"` | Simulator host. |
| `port` | `None` | `FLIGHTFORGE_PORT`, else 8600. |
| `simulator` | `None` | An existing `Simulator` to share instead of opening one. |
| `robot_name` | `"x500"` | Robot to spawn. |
| `start_position` | `(0.0, 0.0, 2.0)` | m, ground frame. |
| `goal_position` | `(20.0, 0.0, 2.0)` | m, ground frame. |
| `goal_threshold` | `1.0` | m. |
| `action_step` | `0.5` | m per unit action. |
| `yaw_step` | `0.175` | rad per unit action. |
| `max_steps` | `500` | Episode length. |
| `collision_penalty` | `100.0` | |
| `goal_reward` | `100.0` | |
| `render_mode` | `None` | `None` or `"rgb_array"`. |
| `image_width`, `image_height` | `640`, `480` | CameraNav only, px. |
| `beam_count`, `beam_range` | `None` | LidarNav only; read from the lidar when `None`. |

## Many environments in one world

Each environment spawns its own robot, so several environments can share one simulator. Give each its own
`start_position` and `goal_position`, call `set_mutual_visibility(False)` on a `Simulator` so the robots' sensors
do not see each other, and let each environment open its own `Simulator` (the default) so their requests run in
parallel. The same pattern, without Gymnasium, is in the parallel robots script under [Examples](examples.md).
