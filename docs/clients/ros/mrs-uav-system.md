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
- **Arming and offboard.** `arming` sets a flag. `offboard` is refused when the UAV is not armed or no ordinary command timestamp is recent enough under `input_timeout` (1 s). Without timestamped commands for that period, the plugin leaves offboard. **Current limitations:** feedforward callbacks do not refresh `last_cmd_time_`, so feedforward alone cannot reliably maintain offboard. The timestamp also starts at zero: enabling offboard during the first timeout interval at sim time zero can both admit an initial no-command request and prevent the later timeout from firing.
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
   that UAV's ground. With FlightForge API 1.8 or newer each UAV's query leaves out only that UAV (`robot_ids` of [`GetSurfaceHeightRequest`](../../api/sim-ops.md#get_surface_height)), so it can land on another UAV or on a crashed one; against API 1.1 to 1.7 every robot is left out.
3. The node sets each UAV's dynamics ground to that surface plus `clearance` (`setGroundZ`). The UAV therefore
   lands where its airframe touches: floors, boxes, rooftops, terrain. Where nothing is below, there is no ground.

Crash rules, with `collisions/enabled` and `collisions/crash` both `true`:

- Touching down on the ground: a descent that the dynamics stop at the ground is a landing when its vertical speed
  is at most `collisions/max_touchdown_speed` (2 m/s); a faster one crashes the UAV.
- Any collision FlightForge reports other than a touch of the ground under the UAV (within 5 cm of the surface and
  no faster than `max_touchdown_speed`) crashes it. Without the ground from the simulator, any collision crashes it.

A crash stops only that UAV. Its motors cut, it falls onto the surface below it (after hitting an obstacle, straight down beside it) and stays there on its landing gear; there is no restart. The simulation, the other UAVs and the crashed UAV's odometry keep running. A crash is reported three ways:

- The node logs the reason, for example `hit an obstacle at [x, y, z] at <speed> m/s` or `hit the ground at <speed> m/s, faster than collisions/max_touchdown_speed`.
- It latches `true` on `/flightforge_simulator/<uav>/crashed` and puts an `ERROR` status for that UAV on `/diagnostics` (the others stay `OK`). See [Topics and services](topics-and-services.md#diagnostics).
- The hardware API plugin subscribes to that topic. A crashed UAV is reported disarmed and out of offboard, in mode `CRASHED`, and the plugin refuses to arm it again (`cannot arm, the UAV has crashed`), as a flight controller does after a crash.

With `ground/enabled: false` a crashed UAV is no longer stepped, since it would fall for ever.

`ground/from_simulator: false` uses the dynamics' flat ground at `ground/z`; `ground/enabled: false` removes the
ground altogether. The surface query needs FlightForge API 1.1 or newer.

:::note
The node calls `UavSystemRos::setGroundZ()`, and for crash handling `UavSystemRos::setState()`, in `mrs_multirotor_simulator`. The node's README says neither is upstream yet, so the node needs those source additions to compile; `ground/from_simulator: false` avoids the runtime surface query, not the compile-time dependency. See [Install](./install.md).
:::

The `individual_takeoff_platform` patch, on by default, holds a UAV at its spawn height until total thrust passes 90 % of hover, so a spawn above the ground is not a crash.

## Several UAVs

Put every name in `uav_names` and give each a block in the configuration. The node spawns them all in one
simulator, each with its own sensors; the same `sensors:` and `devices:` apply to every UAV. Start one
`hw_api.launch.py uav_name:=<uav>` per UAV.

- With more than one UAV, poses go to FlightForge in a single `SetStates` message per update.
- `uavs_mutual_visibility` only partly controls inter-UAV visibility in current 1.x: disabling it affects robots spawned afterward, RGB cameras that already exist at that spawn, Pawn-channel collisions and lidar visibility. Other camera types and later-created RGB cameras still see UAVs, and re-enabling does not update existing robots. See [Mutual visibility](../../guide/concepts/robots.md#mutual-visibility).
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
  `ON_DEMAND`. After each grid step it sends the poses, calls `Step` and fetches every due sensor. It waits up to
  15 s for them, then warns and continues; busy sensors skip slots. Frames are stamped with the step's ROS time.
  Scheduling is repeatable under normal completion, not arbitrary sensor output: ROS lidar noise is enabled and
  randomly seeded by default, and the timeout path breaks repetition. Set `noise.enabled: false` for ideal clouds.
  Rates above `simulation_rate` are not attainable because fetches occur at most once per dynamics step. Speed
  is limited by the GPU. The grid is `max(1, floor(simulation_rate / max(fastest sensor rate, 30 Hz)))` simulation steps. See
  [Time, lockstep and capture rates](../../guide/concepts/time-and-lockstep.md#how-the-ros-node-schedules-sensors).
- On start the node resets the simulator's time model (leaves lockstep, clears the fixed timestep) so a previous
  run's lockstep cannot freeze the world, and on shutdown it leaves lockstep and removes its robots.
- Setting the `paused` parameter stops the clock and the dynamics.

:::note
Other clients that control the same simulator (a Python script in lockstep, for example) fight the node for the
clock. Use one time owner at a time.
:::
