---
title: Robot ops
sidebar_position: 4
---

Robot ops address one robot through `Request.robot_id`, which is required; a missing id fails with `<Op> needs a robot_id` and an unknown or removed robot with `no robot N` (a robot removed by [`switch_world`](./sim-ops.md#switch_world) gets an error that names the switch; see [Addressing](./protocol.md#addressing)). Robots are created and destroyed by [`spawn_robot` and `remove_robot`](./sim-ops.md#spawn_robot). Sensors are added here, but their configuration and data are on [Sensor ops](./sensor-ops.md). Tables such as `RobotState` and `Pose` are on [Schema types](./schema-types.md).

Conventions: poses are in the ground frame, positions in metres, angles in radians, times in simulated seconds; see [Frames and units](../guide/concepts/frames-and-units.md). "Reply: none" means `ok = true` with `body_type = NONE`.

## State

A robot's state is carried by `RobotState`: the base pose, joint positions and velocities, optional per-link poses, and the base velocities.

:::note What a robot supports today
The built-in robots have one rigid link plus continuous joints for their propellers, so `joint_positions` and `link_poses` are refused on write, and only `joint_velocities` (propeller speeds) and the base pose and velocities are applied. The refusals are listed per op.
:::

### GetStateRequest \{#get_state\}

Addressing: robot. No fields. Reply: `GetStateResponse`. Answers without a game-thread hop.

| Response field | Type | Meaning |
|---|---|---|
| `stamp` | `double` | s, simulated time at which the state was read |
| `state` | `RobotState` | see below |

| `state` field | Contents |
|---|---|
| `base` | the base link's pose in the ground frame |
| `joint_positions` | one angle per propeller joint, rad, in the order of `GetDescriptionResponse.joint_names`; counter-clockwise positive |
| `joint_velocities` | the propeller speeds last set, rad/s, in the same order; empty until a client has set speeds |
| `link_poses` | always empty |
| `base_linear_velocity` | m/s, ground frame |
| `base_angular_velocity` | rad/s, body frame |

The base velocities are the values most recently written by `set_state` or `set_states` (zero until then). The simulator does not differentiate poses, so for a robot moved by pose updates they are only as good as what the client sent.

### SetStateRequest \{#set_state\}

Addressing: robot. Reply: `SetStateResponse` when `wait_applied` is true, otherwise none.

| Request field | Type | Default | Meaning |
|---|---|---|---|
| `state` | `RobotState` | required | what to apply. Absent fields are left alone |
| `collide` | `bool` | `false` | sweep the base to the new pose and stop at the first blocking hit instead of teleporting through geometry |
| `wait_applied` | `bool` | `true` | `true` waits for the game thread and returns the result; `false` returns at once and applies the state on a later tick |

What is applied from `state`:

- `base`, when present, is the new base pose.
- `joint_velocities`, when present, sets the propeller speeds in rad/s, in `joint_names` order. A shorter vector sets the first joints. From the first write the simulator turns the propellers itself at these speeds.
- `base_linear_velocity` and `base_angular_velocity`, when present, are stored and returned by `get_state`; they do not move the robot.
- `joint_positions` and `link_poses` must be empty.

| Response field | Type | Meaning |
|---|---|---|
| `robot_id` | `int` | the robot |
| `base` | `Pose` | where the base ended up; with `collide`, short of the hit |
| `hit` | `bool` | the sweep was blocked |
| `impact_point` | `Vec3` | m, ground frame; present only when `hit` |

A blocking hit also sets the robot's collision flag, see [`get_collision`](#get_collision).

Errors:

- `the request carries no state`.
- `link_poses are not supported yet: this robot has one rigid link and propeller joints`.
- `joint_positions are not supported yet: the propeller joints take joint_velocities`.
- `N joint velocities for a robot with M joints` when the vector is longer than the joint count.

With `wait_applied = false` these errors are still returned, because validation runs before the state is queued. The state itself is applied on the next tick, in order with other updates to the robot, and the reply carries no result. Use it for pose streams. Takes the robot's state lock.

### SetStatesRequest \{#set_states\}

Addressing: **sim**: the robots are named inside the request. Reply: `SetStatesResponse` when `wait_applied` is true, otherwise none.

| Request field | Type | Default | Meaning |
|---|---|---|---|
| `states` | `[RobotStateEntry]` | | one entry per robot: `robot_id` (`int`) and `state` (`RobotState`) |
| `collide` | `bool` | `false` | as for `set_state`, for every entry |
| `wait_applied` | `bool` | `true` | as for `set_state` |

| Response field | Type | Meaning |
|---|---|---|
| `results` | `[SetStateResponse]` | one per entry in request order; empty unless `wait_applied` |

Every entry is validated first; if any is invalid (unknown robot, unsupported `state` field) the op fails and **none** is applied. The updates are then queued to all robots back to back, in one request rather than one round trip per robot. Each entry follows the rules of [`set_state`](#set_state). Errors are those of `set_state`, plus `no robot N` for an unknown `robot_id`.

## Description

### GetDescriptionRequest \{#get_description\}

Addressing: robot. No fields. Reply: `GetDescriptionResponse`.

| Response field | Type | Meaning |
|---|---|---|
| `name` | `string` | the robot's name |
| `kind` | `RobotKind` | `GENERIC`, `MULTIROTOR`, `FIXED_WING`, `GROUND`, `SURFACE`, `UNDERWATER` |
| `segmentation_class` | `string` | the robot's semantic class path; empty when unlabelled |
| `links` | `[LinkInfo]` | the base link `base_link` (joint `FIXED`, no parent), then one link per propeller (joint `CONTINUOUS`, parent `base_link`, axis `0, 0, 1`) |
| `joint_names` | `[string]` | the links with a movable joint, in the order of `RobotState.joint_positions` and `joint_velocities` |
| `mounts` | `[MountInfo]` | named sensor mount points; currently always empty |
| `yaml` | `string` | the description in the robot description format |

`LinkInfo` carries `name`, `parent` (empty for the base link), `joint_type`, `joint_axis` (`Vec3`, unit, in the link frame), `origin` (`Pose` relative to the parent at joint zero) and `mesh` (asset path). The `yaml` string is documented on [Robot description](./robot-description.md).

## Trajectory

### SetTrajectoryRequest \{#set_trajectory\}

Addressing: robot. Reply: none.

| Request field | Type | Meaning |
|---|---|---|
| `samples` | `[TrajectorySample]` | `t` (`double`, s, simulated time, nondecreasing) and `state` (`RobotState`) |

The robot follows the samples by itself, so the client does not need to stream poses. Equal adjacent timestamps are accepted; only decreasing time is rejected. On every tick, with the simulated time `t_now`, the base pose is linearly interpolated (positions) and spherically interpolated (orientations) between the samples around `t_now`. Before the first sample the robot holds the first pose and after the last sample it holds the last one. The call **replaces** any trajectory in progress; an empty `samples` clears it. The trajectory is applied as a teleport each tick, without collision checks. Sample base poses are retained; `base_linear_velocity` and `base_angular_velocity`, if present, are accepted but discarded.

Errors: `every trajectory sample needs a base pose`; `trajectory samples carry base poses only for now` when a sample has `joint_positions`, `joint_velocities` or `link_poses`; `trajectory samples must be in ascending t`. The call returns when the trajectory is stored, not when it has been followed. Takes the robot's state lock.

## Collision

### GetCollisionRequest \{#get_collision\}

Addressing: robot. Reply: `GetCollisionResponse`. Answers without a game-thread hop.

| Request field | Type | Default | Meaning |
|---|---|---|---|
| `clear` | `bool` | `false` | reset the flag as it is read, so the next read reports only collisions after this one. Since API 1.1 |

| Response field | Type | Meaning |
|---|---|---|
| `collided` | `bool` | a collision has been recorded since the robot was spawned, or since the last cleared read |
| `impact_point` | `Vec3` | m, ground frame; present only when `collided` |

A collision is recorded when a `set_state` or `set_states` with `collide = true` is blocked. Motion by trajectory and by `collide = false` updates is never recorded.

## Sensors

Sensors are children of a robot; every sensor has a `sensor_id`, unique within the robot, starting at 0. Their types are listed under [`SensorType`](./schema-types.md#sensortype). A sensor that a robot does not have yet is created on first use by the per-type [config and data ops](./sensor-ops.md#addressing-and-sensor-types), so `add_sensor` is only needed for additional sensors or a non-default mount.

### AddSensorRequest \{#add_sensor\}

Addressing: robot. Reply: `AddSensorResponse`.

| Request field | Type | Frame | Meaning |
|---|---|---|---|
| `type` | `SensorType` | | the sensor to create. `LIDAR` makes a raster lidar; a Livox lidar is a `LIDAR` whose config has `livox = true` |
| `link` | `string` | | link to attach to; empty or `base_link` is the base link |
| `mount` | `string` | | a named mount of the robot; wins over `link` when given |
| `pose` | `Pose` | relative to the link or mount | the sensor's mount pose; absent keeps the sensor's default mount |

| Response field | Type | Meaning |
|---|---|---|
| `sensor_id` | `int` | id for `Request.sensor_id` |

The first sensor of a type becomes the robot's default sensor for that type. Removing that default clears the designation without promoting another same-type sensor, so a later unaddressed op creates a new sensor even if one remains. Errors: `unknown sensor type N`; `the sensor could not be created`; `sensors attach to base_link only for now, not 'X'` for any other `link`; `the robot has no mount 'X'` for any non-empty `mount`, because robots currently declare no mounts. Takes the robot's state lock.

### RemoveSensorRequest \{#remove_sensor\}

Addressing: sensor, with `sensor_id` **required**. No fields. Reply: none.

A request already running on the sensor finishes first; requests queued behind it fail with `sensor N was removed`. The sensor, its captures and its body mesh are destroyed. Errors: `remove_sensor needs a sensor_id`; `robot R has no sensor S`. Takes the robot's state lock.

### ListSensorsRequest \{#list_sensors\}

Addressing: robot. No fields. Reply: `ListSensorsResponse` with `sensors`, a vector of `SensorInfo`: `id` (`int`), `type` (`SensorType`) and `link` (`string`; currently always `base_link`). Includes sensors that were created by a device or by default-sensor creation.

## Devices

A device is a named bundle of sensors and a body mesh that imitates a real product (a stereo-plus-RGB camera, an Ouster lidar, a Livox lidar, a laser rangefinder, ...). Adding one creates its sensors with preset configs. See [Devices](../guide/sensors/devices.md) for the catalogue.

### AddDeviceRequest \{#add_device\}

Addressing: robot. Reply: `AddDeviceResponse`.

| Request field | Type | Frame | Meaning |
|---|---|---|---|
| `device_name` | `string` | | a name from [`list_devices`](#list_devices), e.g. `realsense_d435i` |
| `link` | `string` | | as for `add_sensor` |
| `mount` | `string` | | as for `add_sensor` |
| `pose` | `Pose` | relative to the link or mount | where the device sits; absent means identity |
| `show_mesh` | `bool` | | whether to show the device's body mesh |

| Response field | Type | Meaning |
|---|---|---|
| `sensors` | `[SensorInfo]` | the sensors the device created, in creation order |

Errors: `unknown device 'X'`; `device 'X' could not be added`; the `link` and `mount` errors of `add_sensor`. Takes the robot's state lock.

### ListDevicesRequest \{#list_devices\}

Addressing: robot by the schema; the server does not look at `robot_id` for this op. No fields. Reply: `ListDevicesResponse` with `devices`, a vector of `DeviceInfo` (`name`, `description`). Answers without a game-thread hop.

## Visuals

### GetMoveLineVisibleRequest \{#get_move_line_visible\}

Addressing: robot. No fields. Reply: `GetMoveLineVisibleResponse` with `visible` (`bool`).

### SetMoveLineVisibleRequest \{#set_move_line_visible\}

Addressing: robot. Reply: none. Field `visible` (`bool`). When on, the robot draws a persistent green debug line in the world along the path of every `set_state` or `set_states` update that moves its base.

### SetPropellerColorRequest \{#set_propeller_color\}

Addressing: robot. Reply: none. Runs on the game thread, so it replies after the next tick. Since API 1.10.

| Request field | Type | Default | Meaning |
|---|---|---|---|
| `color` | `Vec3f` | required | linear RGB, 0 to 1, applied to every propeller of the robot: the frame's own and those of an external model. Negative components are clamped to 0 |

The colour is kept across frame and model changes. The default is bright yellow, linear (1.0, 0.6, 0.0); propellers were black before 1.10. Contrast depends on the background: against the ground, seen from above, yellow blades give an event camera far more events than black ones, but seen from below against a bright sky they almost vanish, so a robot filmed from below may want a dark colour. Segmentation class and instance ids are unchanged. Errors: `set_propeller_color needs a color`.
