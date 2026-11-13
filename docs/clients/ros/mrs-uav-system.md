---
title: Using the MRS UAV System
sidebar_position: 5
---

The package makes FlightForge look like a UAV to the [MRS UAV System](https://github.com/ctu-mrs/mrs_uav_system).
The MRS stack (control manager, estimation, trackers) runs unchanged; this package supplies the vehicle: the
dynamics, the hardware API and the sensors. FlightForge itself only renders, senses and checks collisions.

```mermaid
flowchart LR
  subgraph MRS["MRS UAV System, per UAV"]
    CM[control manager] --> HW["hw_api plugin<br/>mrs_uav_flightforge_hw_api_plugin::Api"]
    HW --> EST[estimation manager]
  end
  subgraph SIM["/flightforge_simulator node"]
    DYN["multirotor dynamics<br/>(mrs_multirotor_simulator)"]
    CON[FlightForge connector]
  end
  HW -- "attitude_rate_cmd" --> DYN
  DYN -- "odom, imu, rangefinder" --> HW
  DYN -- "pose, velocity of each UAV" --> CON
  CON <-- "TCP, API 1.x" --> FF[FlightForge]
  CON -- "images, point clouds, events" --> ROS[ROS topics]
```

## Start it

Start the simulator, then `flightforge_simulator.launch.py`, then one `hw_api.launch.py` per UAV, then the MRS
core (the [`one_drone` session](launch.md#the-one_drone-tmux-session) does all of it). The UAV takes off with the
usual MRS procedure: `mrs_uav_autostart`, or arm and switch to offboard by hand:

```bash
ros2 service call /uav1/hw_api/arming std_srvs/srv/SetBool '{data: true}'
ros2 service call /uav1/hw_api/offboard std_srvs/srv/Trigger '{}'
```

## The hardware API plugin

`plugins.xml` exports the class `mrs_uav_flightforge_hw_api_plugin::Api` as an `mrs_uav_hw_api::MrsUavHwApi`
plugin; `config/hw_api.yaml` selects it as `hw_interface_plugin`. It reports the API name `FlightforgeApi`.

- **Inputs.** `hw_api.yaml` enables only the attitude-rate input, matching the one command topic the dynamics
  subscribe to by default. The plugin forwards a command to `/flightforge_simulator/<uav>/<command>` only while in
  offboard mode. To use another control input, enable it in both `inputs` of `hw_api.yaml` and `subscribers/` of the
  simulator configuration.
- **Arming and offboard.** `arming` sets a flag. `offboard` is refused when the UAV is not armed or no command
  arrived in the last `input_timeout` (1 s). Without commands for `input_timeout`, the plugin leaves offboard.
- **State.** Odometry, IMU and the rangefinder reading come from `/flightforge_simulator/<uav>/odom`, `imu` and
  `rangefinder`. Position, orientation, velocity (in `<uav>/fcu`), angular velocity, odometry and ground truth are
  derived from the simulator's odometry; the plugin adds no noise. The `status` is `connected` once an
  odometry message has arrived.
- **GNSS and RTK.** Computed from the local position by adding the UTM origin of `plugin/gnss` (zone, easting,
  northing) and converting to latitude and longitude; altitude is `z + amsl`. The RTK fix type is always `RTK_FIX`.
- **Heading.** The magnetometer heading is the heading of the odometry orientation.
- **Filled with constants.** `battery_state` (capacity 100, 15.8 V, 10 A, charge 0.8) and `rc_channels` (eight zeros),
  both at 10 Hz.
- **Not supported.** `gnss_status`, `magnetic_field` and `rc_rssi`.

## The dynamics

The node embeds one `UavSystemRos` of `mrs_multirotor_simulator` per name in `uav_names` (`<uav>/type` picks the
model: `x500`, `t650`, `a300`, `f450`, ...). It steps them every `simulation_rate` (100 Hz) and publishes `/clock`
at `clock_rate` (400 Hz). The node sends every UAV's pose and linear and angular velocity to FlightForge, which
moves the robot to it: at `clock_rate` when free running, once before each `Step` in lockstep. With `collisions/enabled` the poses are collision-checked, so the robot
stops at obstacles in the rendered world.

The model is built in, so everything the multirotor simulator offers applies: rate, attitude, velocity and position
controllers with their gains, motor dynamics, drag, takeoff patch and spawn randomisation. See
[Configuration](configuration.md) for the keys and the model files in `mrs_multirotor_simulator/config/`.

:::caution
FlightForge always renders the UAV as the `x500` robot, whatever `<uav>/type` the dynamics use.
:::

## Ground, landing and crashes

With `ground/from_simulator: true` (default) the node asks FlightForge for the surface under each UAV instead of
assuming a flat floor:

1. At start the node queries the surface height under each spawn point (`GetSurfaceHeight`) and spawns the UAV
   on it. It reads where the airframe came to rest to learn how high its base link sits above the ground
   (`clearance`), then lifts the UAV to `spawn/z` if that is higher.
2. After every simulation step, a background thread, on its own connection and at most once per step, sends one
   request for all UAVs: five downward traces at the centre and corners of each UAV's footprint (a square of
   half-side `arm_length`, yawed with the body, starting 5 cm above the gear's bottom). The highest surface hit is
   that UAV's ground.
3. The node sets each UAV's dynamics ground to that surface plus `clearance` (`setGroundZ`). The UAV therefore
   lands where its airframe touches: floors, boxes, rooftops, terrain. Where nothing is below, there is no ground.

Crash rules, with `collisions/enabled` and `collisions/crash` both `true`:

- Touching down on the ground: a descent that the dynamics stop at the ground is a landing when its vertical speed
  is at most `collisions/max_touchdown_speed` (2 m/s); a faster one crashes the UAV.
- Any collision FlightForge reports other than a touch of the ground under the UAV (within 5 cm of the surface and
  no faster than `max_touchdown_speed`) crashes it. Without the ground from the simulator, any collision crashes it.

A crashed UAV is no longer stepped; its dynamics stay stopped until the node restarts. The node logs `crashed at
[x, y, z]` and the speed.

`ground/from_simulator: false` uses the dynamics' flat ground at `ground/z`; `ground/enabled: false` removes the
ground altogether. The surface query needs FlightForge API 1.1 or newer.

:::note
Setting the dynamics' ground from the simulator needs `UavSystemRos::setGroundZ()` in `mrs_multirotor_simulator`,
which is not in an upstream release yet (TBD).
:::

The `individual_takeoff_platform` patch holds a UAV at its spawn height until total thrust passes 90 % of hover.

## Several UAVs

Put every name in `uav_names` and give each a block in the configuration. The node spawns them all in one
simulator, each with its own sensors; the same `sensors:` and `devices:` apply to every UAV. Start one
`hw_api.launch.py uav_name:=<uav>` per UAV.

- With more than one UAV, poses go to FlightForge in a single `SetStates` message per update.
- `uavs_mutual_visibility` makes UAVs visible to each other's cameras and sensors and lets them collide.
- The node uses several TCP connections to the one simulator port: one for world operations, one for poses so a
  lockstep `Step` never delays them, one for ground queries, and one per sensor so slow sensors do not block each
  other. Each sensor has a worker thread; a fetch that runs longer than 15 s logs a warning.
- Sensors scale with UAVs: ten UAVs with one lidar each are ten lidar streams. See [Performance](../../guide/performance.md).

## Clock ownership

The node, not FlightForge, owns time in the ROS system:

- It publishes `/clock`; the launch files set `use_sim_time` to `true` for the node and the hardware API, and the
  MRS stack follows it. Start every other ROS process with `use_sim_time:=true`.
- `time_model: free_running` (default): the simulator runs continuously. The node paces its clock by
  `realtime_factor`; with `dynamic_rtf` it lowers that to the rate the simulator sustains, and sets the
  simulator's time dilation to match, so the simulator's clock follows the ROS rate. Once per second it matches
  the simulator's world time to the ROS clock to stamp frames.
- `time_model: lockstep`: at start the node puts the simulator in lockstep with a fixed timestep and capture mode
  `ON_DEMAND`. After each grid step it sends the poses, calls `Step`, fetches every due sensor and waits for them
  before continuing. Frames are stamped with the step's ROS time. Results are repeatable; speed is limited by the
  GPU. The grid is `max(1, floor(simulation_rate / max(fastest sensor rate, 30 Hz)))` simulation steps. See
  [Time, lockstep and capture rates](../../guide/concepts/time-and-lockstep.md#how-the-ros-node-schedules-sensors).
- On start the node resets the simulator's time model (leaves lockstep, clears the fixed timestep) so a previous
  run's lockstep cannot freeze the world, and on shutdown it leaves lockstep and removes its robots.
- Setting the `paused` parameter stops the clock and the dynamics.

:::note
Other clients that control the same simulator (a Python script in lockstep, for example) fight the node for the
clock. Use one time owner at a time.
:::
