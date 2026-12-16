---
title: Robots
sidebar_position: 3
---

A `flightforge.Robot` addresses one spawned robot: its state, trajectory, collisions, sensors and devices, and
sensor configs. Get one from `Simulator.spawn_robot(...)` or `Simulator.robot(robot_id)`. Reading sensor data is
covered in [Reading sensors](sensors.md).

Poses are in the ground frame unless stated otherwise: metres, unit quaternions `(x, y, z, w)`, rad/s.

```python
from flightforge import Pose, Simulator

sim = Simulator()
robot = sim.spawn_robot(Pose.at(0.0, 0.0, 2.0), "x500", label="uav1")

state, stamp = robot.get_state()
result = robot.set_pose(Pose.at(5.0, 0.0, 2.0), collide=True)
print(result.base.position, result.hit, result.impact_point)
```

## Poses and quaternions

`Pose(position=(0, 0, 0), orientation=(0, 0, 0, 1))` holds a `position` (3,) `float64` array and an `orientation`
(4,) `float64` quaternion `(x, y, z, w)`.

| Member | Meaning |
|---|---|
| `Pose.at(x, y, z, yaw=0.0)` | Yaw in rad about +z, 0 facing +x. |
| `Pose.from_rpy(position, roll=0.0, pitch=0.0, yaw=0.0)` | rad, applied yaw, then pitch, then roll about the parent's z, y, x. |
| `pose.rpy`, `pose.yaw` | `(roll, pitch, yaw)` and yaw, rad. |
| `pose.rotate(v)` | Rotates a (3,) or (N, 3) array. |
| `pose.transform(points)` | Points in this frame into the parent frame. |
| `pose.inverse()`, `a * b` | Inverse and composition. |

Free functions: `quat_from_rpy(roll, pitch, yaw)`, `rpy_from_quat(q)`, `quat_multiply(a, b)` (rotate by `b`,
then by `a`), `quat_conjugate(q)`, `quat_rotate(q, vectors)`.

Methods that take a pose accept either a `Pose`, or a position with an optional quaternion
(`robot.set_pose((1.0, 2.0, 3.0), (0, 0, 0, 1))`).

## Connections

```python
Robot(connection, robot_id, *, own_connection=False)
```

`connection` is a `Simulator`, another `Robot` or a `Connection`. By default the robot shares that connection.
`own_connection=True` opens a separate connection to the same simulator, so this robot's requests run alongside
the others' (the simulator serves each connection on its own thread). `Simulator.spawn_robot(...,
own_connection=True)` does the same.

| Member | Meaning |
|---|---|
| `id` | The robot id. |
| `connection` | Its `Connection`. |
| `close()` | Closes the connection if this robot owns it; a context manager too. |

## State

| Method | Returns | Notes |
|---|---|---|
| `get_state()` | `(RobotState, stamp)` | `stamp` in simulated s. |
| `get_pose()` | `Pose` | The base pose. |
| `get_position()` | (3,) m | |
| `get_orientation()` | (4,) `(x, y, z, w)` | |
| `set_state(state, collide=False, wait=True)` | `StateResult` or `None` | `state` is a `RobotState` or a `Pose`. With `wait=True` returns once applied; with `wait=False` returns `None` after the request is acknowledged, without waiting for application on the game thread. |
| `set_pose(pose, orientation=None, collide=False)` | `StateResult` | Teleports the base. |
| `set_pose_async(pose, orientation=None, collide=False)` | `None` | Returns before the pose is applied; use it for pose streams. |
| `set_joint_positions(positions)` | `StateResult` | rad or m per joint, in `description().joint_names` order. |
| `set_joint_velocities(velocities)` | `None` | rad/s or m/s per joint; an empty list restores the default spin (propellers). |

`RobotState` is a dataclass; `None` and empty fields leave that part of the robot as it is:

| Field | Meaning |
|---|---|
| `base` | `Pose` of the base link, ground frame. |
| `joint_positions` | rad or m, description joint order. |
| `joint_velocities` | rad/s or m/s. |
| `link_poses` | `list[Pose]`, one per link in description order, ground frame; defaults to `[]`. The current simulator rejects nonempty values. |
| `base_linear_velocity` | (3,) m/s, ground frame. |
| `base_angular_velocity` | (3,) rad/s, body frame. |

`StateResult(robot_id, base, hit, impact_point)`: `base` is where the base ended up, short of a hit when
`collide=True`; `impact_point` is in metres.

With `collide=True` the move is swept and stops at the first obstacle; with `collide=False` it teleports.

## Trajectories

```python
robot.set_trajectory(samples)
```

The base follows the samples, interpolated each tick, and holds the last one; an empty list releases it.
`samples` is either an (N, 8) array of `[t, x, y, z, qx, qy, qz, qw]` with `t` in simulated seconds, ascending,
or a list of `(t, Pose)` or `(t, RobotState)` pairs.

```python
import numpy as np
from flightforge import quat_from_rpy

t0, _ = sim.sim_time()
rows = [[t0 + t, 2.0 * t, 0.0, 2.0, *quat_from_rpy(yaw=0.5 * t)] for t in np.linspace(0.0, 2.0, 21)]
robot.set_trajectory(np.array(rows))
```

A nonempty numeric array with a shape other than `(N, 8)` raises `ValueError`.

A trajectory is the way to drive smooth motion through a lockstep step; see
[Time and lockstep](../../guide/concepts/time-and-lockstep.md).

## Description and collisions

| Method | Returns | Notes |
|---|---|---|
| `description()` | `Message` | `name`, `kind`, `segmentation_class`, `links`, `joint_names`, `mounts`, `yaml`. See [Robot description](../../api/robot-description.md). |
| `collision(clear=False)` | `Collision(collided, impact_point)` | `clear=True` makes the next read report only collisions after this one. |
| `crashed()` | `bool` | `collision().collided`. |
| `move_line_visible()` | `bool` | |
| `set_move_line_visible(visible)` | `None` | |
| `set_propeller_color(r, g, b)` | `None` | Linear RGB, 0 to 1, for every propeller of the robot; kept across frame changes. Default is yellow `(1.0, 0.6, 0.0)`. API 1.10. |

## Sensors and devices

A robot starts without sensors. Every sensor call takes a `sensor_id`; `-1` (the default) addresses the robot's
first sensor of the call's type and creates one on first use. Add sensors explicitly when you need more than one
of a type or a specific mount.

| Method | Returns | Notes |
|---|---|---|
| `add_sensor(sensor_type, pose=None, link="", mount="")` | `int` sensor id | `pose` is relative to `link`. Current robots support only empty/`base_link` and an empty `mount`; other links and named mounts are rejected. |
| `remove_sensor(sensor_id)` | `None` | |
| `sensors()` | `list[SensorInfo]` | `SensorInfo(id, type, link)`. |
| `add_device(name, pose=None, show_mesh=True, link="", mount="")` | `list[SensorInfo]` | Places a device preset, e.g. `"livox_mid360"`; returns its sensors in creation order. |
| `devices()` | `dict` | `{name: description}` of the device presets the simulator offers. |
| `camera_info(sensor_id=-1)` | `list[dict]` | Calibration per eye of every camera, or of one sensor; see [Reading sensors](sensors.md#calibration). |

`SensorType` values: `RGB_CAMERA`, `LIDAR`, `RANGEFINDER`, `STEREO_CAMERA`, `EVENT_CAMERA`,
`FISHEYE_CAMERA`, `INSTANCE_SEG_CAMERA`, `DEPTH_CAMERA`.

```python
from flightforge import Pose, SensorType

depth_id = robot.add_sensor(SensorType.DEPTH_CAMERA, Pose.at(0.1, 0.0, -0.05))
lidar_sensors = robot.add_device("ouster_os0_32", Pose.at(0.0, 0.0, 0.1))
for s in robot.sensors():
    print(s.id, s.type, s.link)
```

Sensor mounts and device presets are described in [Sensors overview](../../guide/sensors/overview.md) and
[Devices](../../guide/sensors/devices.md).

## Sensor configs

Each config is a wire table wrapped in a `Message`: read and assign fields by their schema names. Getters return
the current config; setters send a config and return what was sent.

| Getter | Setter | Applies to |
|---|---|---|
| `rgb_camera_config(sensor_id=-1)` | `set_rgb_camera_config(config=None, sensor_id=-1, **fields)` | RGB, depth and instance segmentation cameras |
| `stereo_camera_config(sensor_id=-1)` | `set_stereo_camera_config(config=None, sensor_id=-1, **fields)` | Stereo camera |
| `fisheye_camera_config(sensor_id=-1)` | `set_fisheye_camera_config(config=None, sensor_id=-1, **fields)` | Fisheye camera |
| `event_camera_config(sensor_id=-1)` | `set_event_camera_config(config=None, sensor_id=-1, **fields)` | Event camera |
| `lidar_config(sensor_id=-1)` | `set_lidar_config(config=None, sensor_id=-1, **fields)` | Lidar |

A setter called without `config` reads the current config first, assigns `fields`, and sends it. A `dict` value
updates a nested table field by field:

```python
robot.set_rgb_camera_config(sensor_id=depth_id, width=640, height=480, fov=90.0)
robot.set_rgb_camera_config(intrinsics={"use_custom": True, "fx": 500.0, "fy": 500.0, "cx": 319.5, "cy": 239.5})

config = robot.lidar_config()
config.range_m = 40.0
config.mount = Pose.at(0.0, 0.0, 0.1)    # assign a new Pose rather than editing one in place
robot.set_lidar_config(config)
```

`Message` also offers `fields()`, `to_dict()`, `update(**fields)` and `type_name`. Fields work with either attribute or item syntax (`m.name`, `m[name]`, `m[name] = value`), and `name in m` tests membership. Build a new table with `flightforge.message("ImageEncoding", compression=Compression.NONE)`. The full field lists are in [Sensor ops](../../api/sensor-ops.md). `flightforge.__version__` is the client package version (`"1.0.0"` in this branch), not the simulator's API minor.

### Camera helpers

Shortcuts over `set_rgb_camera_config` and `set_fisheye_camera_config`:

| Method | Notes |
|---|---|
| `camera_intrinsics(sensor_id=-1)` | `(K, (width, height))`, K 3x3 as the rendered image has it. |
| `set_camera_intrinsics(fx, fy, cx, cy, sensor_id=-1)` | Explicit pinhole intrinsics in px, OpenCV pixel convention; the resolution stays. |
| `camera_distortion(sensor_id=-1)` | `(enabled, coefficients)`, where `enabled` is `bool` and `coefficients` is a shape `(5,)` `numpy` array `[k1, k2, k3, p1, p2]`. |
| `set_camera_distortion(k1=0.0, k2=0.0, k3=0.0, p1=0.0, p2=0.0, enable=True, sensor_id=-1)` | Brown-Conrady, OpenCV convention. |
| `set_camera_noise(shot_scale=2.0e-4, read_sigma=3.0e-3, row_sigma=0.0, enable=True, sensor_id=-1)` | sigma = sqrt(shot_scale * signal + read_sigma^2), signal in [0, 1], plus per-row banding. |
| `set_rolling_shutter(readout_time=0.03, enable=True, sensor_id=-1)` | `readout_time` in s, top row to bottom. |
| `set_fisheye_calibration(fx, fy, cx, cy, k=(0.0, 0.0, 0.0, 0.0), fov_deg=None, sensor_id=-1)` | Kannala-Brandt (OpenCV fisheye, Kalibr equidistant): f in px per rad, `k1..k4`; `fov_deg` caps the rendered angle. |

The camera models are described in [RGB camera](../../guide/sensors/rgb-camera.md) and
[Fisheye camera](../../guide/sensors/fisheye-camera.md).
