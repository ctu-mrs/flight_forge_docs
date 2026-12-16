---
title: Robots and descriptions
sidebar_position: 4
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

A **robot** in FlightForge 1.x is a body you spawn into the world, address by an integer `robot_id`, pose from your client, and hang [sensors](../sensors/overview.md) on. This page covers what a robot is today, how to spawn and move one, what its state contains, and which kinds of robot actually work.

:::info The simulator does not fly the robot
FlightForge renders and senses; it does not integrate flight dynamics. Every robot is **kinematic**: your client (the MRS UAV System through the [ROS node](../../clients/ros/mrs-uav-system.md), the [MuJoCo bridge](../../clients/python/mujoco.md), or your own code) computes the motion and sends poses. Collisions are reported back to you, they do not push the robot around.
:::

All poses on the wire are in the **ground frame** (right-handed, x forward, y left, z up, metres, unit quaternions `(x, y, z, w)`); link and mount poses are relative to their parent link. See [Frames and units](./frames-and-units.md).

## The robot model

Every robot has the same shape on the wire, whatever it is:

- one **base link**, always named `base_link`, carrying the robot's mesh and its collision;
- zero or more **child links** connected to the base by a **joint**. In 1.x the only movable joints are the propellers of a multirotor: `CONTINUOUS` joints about the link's +z axis;
- a list of **mounts** (named attachment poses for sensors). No robot in 1.x declares mounts, so the list is always empty.

`get_description` returns this structure plus an abbreviated YAML representation; the two are not guaranteed to be lossless equivalents for arbitrary external models. Its format is in the [robot description reference](../../api/robot-description.md).

:::warning Inline descriptions are not accepted yet
`SpawnRobotRequest.description_yaml` and the `mount` field of `add_sensor`/`add_device` exist in the schema, but the simulator rejects them in 1.x ("description_yaml is not supported yet", "the robot has no mount ..."). Spawn robots by name, and attach sensors to `base_link` with a pose.
:::

## Spawnable robots

| Name | Kind | Notes |
|---|---|---|
| `x500` | `MULTIROTOR` | Quadrotor, the default when the name is empty. |
| `t650` | `MULTIROTOR` | Larger quadrotor. |
| `a300` | `MULTIROTOR` | Small quadrotor (RoboFly propellers). |
| `robofly` | `MULTIROTOR` | Small quadrotor. |
| `gimbal` | `MULTIROTOR` | Quadrotor frame. |
| `wing`, `wing_2` | `FIXED_WING` | Fixed-wing meshes, posed like any other robot. |
| `empty` | `GENERIC` | No mesh at all; useful as an invisible sensor carrier. |
| `drone10`, `drone20` | `MULTIROTOR` | External glTF models shipped with the plugin, with a propeller sidecar. |
| any other name | depends | Looked up as an external `.glb`/`.gltf` model, see [external models](../../api/robot-description.md). |

The Python package exposes the shipped names as `flightforge.ROBOT_NAMES`. The kind is derived from the name: a name containing `wing` is `FIXED_WING`, a robot with propeller joints is `MULTIROTOR`, anything else is `GENERIC`.

:::note Unknown names
A name that is neither a packed frame nor a model on disk falls back to the `x500` mesh (an error is logged), but `list_robots` still reports the name you asked for.
:::

## Spawning, listing and removing

`SpawnRobotRequest` takes a `name`, a `pose` in the ground frame and an optional `label` (your own instance name, e.g. `uav1`), and returns the new `robot_id`. Ids count up from 0 for the lifetime of the simulator process and are never reused, including after a world switch; always use the returned id rather than predicting it.

Propellers are bright yellow by default. `propeller_color` on spawn (Python `spawn_robot(..., propeller_color=(r, g, b))`, C++ the last `SpawnRobot` argument) or `set_propeller_color(r, g, b)` / `SetPropellerColor(r, g, b)` later recolours every propeller of a robot with linear RGB in 0 to 1 (since API 1.10).

The spawn pose is adjusted so the robot does not start inside the world: a pose below the landscape is lifted to 1 m above the terrain, and a robot whose airframe would intersect the surface below its base link is raised until it rests on it.

<Tabs groupId="client">
<TabItem value="python" label="Python">

```python
from flightforge import Simulator, Pose

sim = Simulator()                                    # 127.0.0.1, FLIGHTFORGE_PORT or 8600
uav = sim.spawn_robot(Pose.at(0.0, 0.0, 2.0, yaw=0.0), "x500", label="uav1")
print(uav.id)

for info in sim.robots():                            # RobotInfo(id, name, kind, label)
    print(info)

sim.remove_robot(uav)
```

</TabItem>
<TabItem value="cpp" label="C++">

```cpp
#include <flight_forge_connector/robot_client.h>
#include <flight_forge_connector/simulator_client.h>

using namespace flightforge;

SimulatorClient sim("127.0.0.1", 8600);
sim.Connect();

const auto id = sim.SpawnRobot("x500", Pose::At(0.0, 0.0, 2.0), "uav1");
if (!id) { /* id.error */ }

RobotClient uav(sim.SharedConnection(), *id);

for (const auto& info : *sim.ListRobots()) { /* info.id, info.name, info.kind, info.label */ }

sim.RemoveRobot(*id);
```

</TabItem>
<TabItem value="ros" label="ROS 2">

The ROS node spawns one `x500` per entry of `uav_names`, labelled with the UAV name, and removes nothing until it shuts down. See [ROS configuration](../../clients/ros/configuration.md).

</TabItem>
</Tabs>

## Description

`get_description` (`GetDescriptionResponse`) tells a client what it can move:

| Field | Meaning |
|---|---|
| `name`, `kind` | The spawn name and the `RobotKind`. |
| `segmentation_class` | The class path the robot's mesh is labelled with, empty if unlabelled (see [segmentation](../sensors/segmentation.md)). |
| `links` | `base_link` first, then one link per propeller: `name`, `parent`, `joint_type`, `joint_axis`, `origin` (pose relative to the parent at joint zero), `mesh`. |
| `joint_names` | The links with a movable joint, **in the order every `joint_*` array uses**. |
| `mounts` | Always empty in 1.x. |
| `yaml` | An abbreviated YAML description. Notably, propeller `LinkInfo.origin` can include orientation while this YAML retains only position. |

The built-in quadrotors name their propellers `prop_rl`, `prop_rr`, `prop_fl`, `prop_fr` (rear-left, rear-right, front-left, front-right), in that order. External models append their own propellers, named after the sidecar entries. Always read `joint_names` rather than assuming four.

## State

`get_state` returns a `RobotState` and a `stamp` in simulated seconds:

| Field | Unit | Meaning |
|---|---|---|
| `base` | m, quaternion | Base link pose in the ground frame. |
| `joint_positions` | rad | Current angle of each propeller joint, `joint_names` order. |
| `joint_velocities` | rad/s | Propeller speeds as last set by a client; empty until one sets them. |
| `base_linear_velocity` | m/s, ground frame | As last set by a client. |
| `base_angular_velocity` | rad/s, body frame | As last set by a client. |
| `link_poses` | | Always empty in 1.x. |

:::note Velocities are stored, not measured
The simulator does not differentiate poses. `base_linear_velocity` and `base_angular_velocity` are whatever the last `set_state` carried, zero if none did.
:::

### Setting state

`set_state` (`SetStateRequest`) applies any subset of the state; absent fields are left alone.

- `base` teleports the base link.
- `joint_velocities` sets propeller speeds in rad/s, positive counter-clockwise about the link's +z (seen from above). Fewer values than joints are accepted; more are rejected. A nonempty array replaces idle animation, but **only the listed propellers advance**; entries beyond it do not continue the default idle spin. Supply a full-length array for independently controlled rates, including zeros for every propeller you want stopped.
- `base_linear_velocity`, `base_angular_velocity` are stored and echoed by `get_state`.
- `joint_positions` and `link_poses` are **rejected** in 1.x.

Two flags control how the pose is applied:

- `collide` (default `false`): sweep the airframe from its current pose to the new one and stop at the first blocking hit. The reply's `hit` and `impact_point` (ground frame, m) report it, and the robot's collision flag is set (see below). Without `collide` the robot passes through geometry.
- `wait_applied` (default `true`): the reply comes back after the game thread applied the state, with `base` holding where the robot actually ended up. With `false` the request returns immediately and carries no result; use it for high-rate pose streams.

`set_states` (`SetStatesRequest`) moves many robots in one message, each entry carrying its `robot_id`; results come back in request order when `wait_applied` is set.

<Tabs groupId="client">
<TabItem value="python" label="Python">

```python
from flightforge import Pose, RobotState

state, stamp = uav.get_state()
print(stamp, state.base.position, state.joint_velocities)

result = uav.set_pose(Pose.at(5.0, 0.0, 2.0), collide=True)   # StateResult
if result.hit:
    print("stopped at", result.base.position, "hit at", result.impact_point)

uav.set_pose_async(Pose.at(5.1, 0.0, 2.0))                    # wait_applied = false

names = uav.description().joint_names                         # ['prop_rl', 'prop_rr', 'prop_fl', 'prop_fr']
uav.set_joint_velocities([600.0, -600.0, -600.0, 600.0])      # rad/s

uav.set_state(RobotState(base=Pose.at(0.0, 0.0, 3.0), base_linear_velocity=[1.0, 0.0, 0.0]))

other = sim.spawn_robot(Pose.at(2.0, 0.0, 2.0), "x500", label="uav2")
sim.set_states({uav: Pose.at(0.0, 0.0, 4.0), other: Pose.at(2.0, 0.0, 4.0)})
```

</TabItem>
<TabItem value="cpp" label="C++">

```cpp
const auto state = uav.GetState();                 // state->stamp, state->state.base
const auto result = uav.SetPose(Pose::At(5.0, 0.0, 2.0), /*collide=*/true);
if (result && result->hit) { /* result->base, result->impact_point */ }

uav.SetPoseAsync(Pose::At(5.1, 0.0, 2.0));

const auto description = uav.GetDescription();    // description->joint_names
uav.SetJointVelocities({600.0, -600.0, -600.0, 600.0});

RobotState many;
many.base = Pose::At(0.0, 0.0, 4.0);
sim.SetStates({{uav.Id(), many}});
```

</TabItem>
</Tabs>

## Trajectories

`set_trajectory` (`SetTrajectoryRequest`) hands the robot a list of time-stamped base poses. Every tick the simulator interpolates between the two samples around the current simulated time (linear in position, spherical in orientation) and places the robot there. Before the first sample it sits at the first sample; after the last it holds the last. A new trajectory replaces the old one; an empty one releases the robot.

- Sample times are **simulated seconds** (the clock `get_time`/`sim_time` reports) and must be ascending.
- Samples carry a base pose only; joint values are rejected.
- Trajectory motion is not swept for collisions and does not draw the move line.
- While a trajectory is active it overrides `set_state` poses every tick.

This is the way to give a fast sensor (an [event camera](../sensors/event-camera.md) at 1 kHz, a lidar under motion) smooth sub-step motion in [lockstep](./time-and-lockstep.md).

<Tabs groupId="client">
<TabItem value="python" label="Python">

```python
import numpy as np
from flightforge import quat_from_rpy

t0, _ = sim.sim_time()
rows = [[t0 + 0.1 * k, 0.5 * k, 0.0, 2.0, *quat_from_rpy(yaw=0.0)] for k in range(11)]
uav.set_trajectory(np.array(rows))      # (N, 8): t, x, y, z, qx, qy, qz, qw
...
uav.set_trajectory([])                  # release
```

</TabItem>
<TabItem value="cpp" label="C++">

```cpp
const double t0 = sim.GetTime()->sim_time;
std::vector<TrajectorySample> samples;
for (int k = 0; k <= 10; ++k) {
  samples.push_back({t0 + 0.1 * k, Pose::At(0.5 * k, 0.0, 2.0)});
}
uav.SetTrajectory(samples);
uav.SetTrajectory({});  // release
```

</TabItem>
</Tabs>

## Collisions

A robot's collision flag is set whenever a `set_state` or `set_states` update with `collide = true` is stopped by geometry. `get_collision` (`GetCollisionRequest`) returns `collided`; `impact_point` (ground frame, m) is present **only when `collided = true`**. The high-level clients expose a zero vector when the wire field is absent. The flag is sticky: pass `clear = true` and the next read reports only collisions after this one. Respawning a robot clears it.

The plugin has no dynamics, so it does not crash a robot: that is the client's job. In the ROS node (API 1.8) a crashed UAV falls to the ground and stays down, simulated by the node's own dynamics, and the simulator stays a sensor simulator. The node reports it on the latched `crashed` topic and on `/diagnostics`, and the hardware API refuses to arm it; the simulation and the other UAVs go on. See [MRS UAV System](../../clients/ros/mrs-uav-system.md#ground-landing-and-crashes). For landing on the surface under a UAV, `get_surface_height` takes a `robot_ids` entry per point so each UAV leaves out only itself, see [World queries](../worlds/world-queries.md#surface-height).

<Tabs groupId="client">
<TabItem value="python" label="Python">

```python
c = uav.collision(clear=True)       # Collision(collided, impact_point)
```

</TabItem>
<TabItem value="cpp" label="C++">

```cpp
const auto c = uav.GetCollision(/*clear=*/true);   // c->collided, c->impact_point
```

</TabItem>
</Tabs>

## The move line

`set_move_line_visible(true)` draws a persistent green line in the world from each pose to the next one set by `set_state`/`set_states`, which makes a flown path visible in the viewport and in RGB images. `get_move_line_visible` reads the flag. Lines already drawn stay until the world is reloaded.

## Mutual visibility

`set_mutual_visibility(false)` (a simulator-wide op, see [sim ops](../../api/sim-ops.md)) is meant for multi-agent RL setups where robots must not see each other.

:::warning Partial in 1.x
The setting only takes effect for robots spawned **after** it is set, and then only partly: the new robot's lidar ignores other robots and its airframe stops blocking the Pawn collision channel, and other robots are hidden from the **RGB cameras that already exist** when it spawns. Cameras created later (sensors are created lazily, see [sensors](../sensors/overview.md)), and depth, segmentation, stereo, fisheye and event cameras, still see other robots. Setting it back to `true` does not undo it on robots already spawned.
:::

## Fixed-wing and ground robots

- **Fixed-wing**: the `wing` and `wing_2` meshes spawn as `FIXED_WING` robots and are posed like any other robot. There are no control surfaces or aerodynamics; your client provides the motion.
- **Ground, surface and underwater robots**: the `GROUND`, `SURFACE` and `UNDERWATER` kinds exist in the schema, but no such robot ships in 1.x. A wheeled or tracked platform can be approximated today by spawning its `.glb` as an [external model](../../api/robot-description.md) (it becomes a `GENERIC` robot without a propeller sidecar) and posing it from your own dynamics; [world queries](../worlds/world-queries.md) such as `get_surface_height` help keep it on the ground.
