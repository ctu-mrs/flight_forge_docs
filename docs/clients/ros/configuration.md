---
title: Configuration
sidebar_position: 3
---

The node is configured by YAML files that its launch file loads in priority order: your `custom_config`, then the
shipped `config/flightforge_simulator.yaml` and `config/uavs.yaml` (see [Launch](launch.md)). Anything you do not
set keeps its shipped default, so a custom file only lists what changes:

```yaml
uav_names: ["uav1", "uav2"]

uav1:
  type: "x500"
  spawn: {x: 0.0, y: 0.0, z: 0.0, heading: 0.0}
uav2:
  type: "x500"
  spawn: {x: 2.0, y: 0.0, z: 0.0, heading: 0.0}

mrs_uav_flightforge_simulator:
  simulator_ip: "localhost"
  world_name: "warehouse"
  time_model: "lockstep"
  sensors:
    rgb:
      n_sensors: 1
```

Positions are metres in the [ground frame](../../guide/concepts/frames-and-units.md) (z = 0 on the floor under the
level's spawn point); mounts are metres and degrees relative to `<uav>/fcu`; headings are radians.

The file has two kinds of keys. Keys under `mrs_uav_flightforge_simulator:` are read by this node. Keys at the top
level (`uav_names`, `<uav>`, `ground`, `frames`, `g`, `subscribers`, ...) are read
by the MRS multirotor dynamics (`mrs_multirotor_simulator`) that the node embeds, except `ground/enabled` and
`ground/from_simulator`, which the node reads too.

## `uavs.yaml`

| Key | Default | Meaning |
|---|---|---|
| `uav_names` | `["uav1"]` | UAVs to create. Each name needs a block of the same name. |
| `<uav>/type` | `x500` | The dynamics model: any file under `mrs_multirotor_simulator/config/uavs/` (`a300`, `f330`, `f450`, `f550`, `naki`, `robofly`, `t650`, `x500`). It sets mass, arm length, propulsion and motor constants. |
| `<uav>/spawn/x`, `y`, `z` | 0, 0, 0 | Spawn position, m, ground frame. With `ground/from_simulator`, the UAV is placed on the surface found at `(x, y)` and `z` is the height it is lifted to if above the surface. |
| `<uav>/spawn/heading` | 0 | Spawn heading, rad. |

:::caution
Every UAV is spawned in FlightForge as the `x500` robot, whatever its `type`; the type only selects the dynamics.
The `frame` key some configurations carry is not read.
:::

All UAVs get the same sensors and devices from `sensors:` and `devices:` below.

## Simulator node, `flightforge_simulator.yaml`

### Connection and world

All under `mrs_uav_flightforge_simulator:`.

| Parameter | Default | Meaning |
|---|---|---|
| `simulator_ip` | a remote address in the shipped file | Host of the FlightForge simulator. Set `"localhost"` for a local one. Must not be empty. |
| `simulator_port` | `8600` | TCP port. Must be 1 to 65535. |
| `world_name` | `"valley"` | World to switch to at start: a name from the simulator's [`ListWorlds`](../../api/sim-ops.md#list_worlds), a package path, or a map name that is unique ignoring case. Empty or `"current"` (case-sensitive) skips the switch and keeps whatever world the simulator has loaded; the node first waits up to 30 minutes for the simulator to finish loading a world. A failed switch (an unknown name included) logs the worlds the build offers and exits. The shipped file sets `"valley"`. Needs API 1.7 or newer. See [Built-in worlds](../../guide/worlds/built-in-worlds.md). |
| `graphics_settings` | `"low"` | `low`, `medium`, `high`, `epic` or `cinematic` (case-insensitive). |
| `weather_type` | `"cloudy"` | `sunny`, `cloudy`, `foggy`, `rain`, `rain_light`, `rain_thunderstorm`, `sand_dust_calm`, `sand_dust_storm`, `snow`, `snow_blizzards` or `overcast` (case-insensitive). See [Weather and daytime](../../guide/worlds/weather-and-daytime.md). |
| `daytime/hour`, `daytime/minute` | 18, 25 | Time of day set at start: hour 0–23, minute 0–59. Invalid values or a rejected sky operation only log a warning; startup continues with the existing lighting. |
| `uavs_mutual_visibility` | `true` | Whether UAVs see (and collide with) each other. |
| `forest_density` | 6 | `infinite_forest` only: 1 (dense) to 10 (sparse). |
| `forest_hilly_level` | 3 | `infinite_forest` only: 1 (flat) to 5 (most hilly). |
| `scene_files` | `[]` | YAML scene files placed at start, in the ground frame, with z = 0 on the floor unless the file sets its own `frame`. Relative paths start from the launch directory. Removal of previously spawned objects is requested first, but its return status is ignored, so a failed removal can leave duplicates. Format: [Scene YAML](../../api/scene-yaml.md). |
| `libraries` | `[]` | Object libraries loaded on the simulator's machine before the scenes, each a manifest or a directory of `.glb` files. Scenes name their objects `lib:<library>/<id>`. See [Object library](../../guide/worlds/object-library.md). |

### Time

| Parameter | Default | Meaning |
|---|---|---|
| `time_model` | `"free_running"` | `free_running` or `lockstep`; anything else exits. See [Time, lockstep and capture rates](../../guide/concepts/time-and-lockstep.md#how-the-ros-node-schedules-sensors). |
| `simulation_rate` | 100.0 Hz | Rate of one dynamics step and the upper bound on each sensor/device publish rate. Not locally checked for positivity; use a positive value. |
| `clock_rate` | 400.0 Hz | Rate at which `/clock` ticks. Must be at least `simulation_rate`, and in lockstep a whole multiple of it, or the node exits. Not separately checked for positivity; use a positive value. |
| `sim_time_from_wall_time` | `true` | `true` starts the simulated clock at the current time of the node's clock; `false` starts it at 0. |

### Run-time parameters

These are registered as dynamic parameters, so they can be changed while the node runs (for example with
`rqt_reconfigure`). Their YAML defaults are read at start.

| Parameter | Default | Range | Meaning |
|---|---|---|---|
| `realtime_factor` | 1.0 | 0.01 to 10 | Target ratio of simulated to wall time. In lockstep it caps the speed, never raises it above what the GPU allows. |
| `dynamic_rtf` | `true` | | Free running only: lower the target to what FlightForge's frame rate sustains (frame rate divided by the fastest sensor rate), and set the simulator's time dilation to match. |
| `collisions/enabled` | `true` | | Collision-check the poses sent to FlightForge, and (with `crash`) detect crashes. |
| `collisions/crash` | `true` | | A UAV that collides crashes: its dynamics stop. |
| `collisions/rebounce` | 100.0 | 0.1 to 1000 | Registered but not used by the node. |
| `collisions/max_touchdown_speed` | 2.0 m/s | 0 to 100 | Touching the ground under the UAV no faster than this is a landing; faster is a crash. |
| `paused` | `false` | | Pauses the main timer, so the clock and the dynamics stop. Always `false` at start. |

### Ground and takeoff

Top-level keys.

| Parameter | Default | Meaning |
|---|---|---|
| `ground/enabled` | `true` | The UAV cannot sink below the ground. `false` removes the ground altogether (and with it `ground/from_simulator`). |
| `ground/from_simulator` | `true` | The ground under each UAV is the highest surface FlightForge reports below the centre and corners of its footprint (a square of half-side `arm_length`), queried at most once per simulation step. Needs API 1.1 or newer. See [Using the MRS UAV System](mrs-uav-system.md#ground-landing-and-crashes). |
| `ground/z` | 0.0 m | The flat ground height used when `from_simulator` is `false`. |
| `individual_takeoff_platform/enabled` | `true` | On by default. A temporary patch of ground is placed under the spawn point until total thrust passes 90 % of hover thrust, so a spawn above the ground is not a crash. With the ground from the simulator it only matters for a spawn in the air. |
| `randomization/enabled` | `false` | Adds a random offset to each UAV's spawn point and a random heading in plus or minus 3.14 rad. |
| `randomization/bounds/x`, `y`, `z` | 15.0 m each | Half-widths of the spawn offset. |

### Dynamics and the hardware API interface

Top-level keys read by the embedded multirotor model.

| Parameter | Default | Meaning |
|---|---|---|
| `g` | 9.81 | Gravity, m/s^2. |
| `iterate_without_input` | `true` | Keep stepping the model while no command has arrived. |
| `input_timeout` | 1.0 s | Without a command for this long the input is dropped. |
| `subscribers/<command>/enabled` | only `attitude_rate_cmd` is `true` | Which command topics the dynamics subscribe to on `/flightforge_simulator/<uav>/`: `tracker_cmd`, `position_cmd`, `velocity_hdg_cmd`, `velocity_hdg_rate_cmd`, `acceleration_hdg_cmd`, `acceleration_hdg_rate_cmd`, `attitude_cmd`, `attitude_rate_cmd`, `control_group_cmd`, `actuators_group_cmd`. Must match `inputs` of `hw_api.yaml`. Note that the YAML key is `actuators_group_cmd`, but its command topic is `actuators_cmd`. |
| `publishers/odometry/enabled`, `publishers/imu/enabled`, `publishers/rangefinder/enabled` | `true` | Which of `odom`, `imu`, `rangefinder` the dynamics publish. |
| `frames/world/name` | `"simulator_origin"` | World frame name of odometry and the pose array. |
| `frames/world/prefix_with_uav_name` | `false` | Prefix it with `<uav>/`. |
| `frames/fcu/name` | `"fcu"` | UAV body frame, published as `<uav>/fcu`. |
| `frames/fcu/publish_tf` | `false` | Publish the `world` to `<uav>/fcu` transform from the dynamics. |
| `frames/rangefinder/name` | `"garmin"` | Frame of the dynamics' own rangefinder, `<uav>/garmin`. |
| `frames/rangefinder/publish_tf` | `true` | Publish `<uav>/fcu` to `<uav>/garmin`. |

## Sensors

Under `mrs_uav_flightforge_simulator/sensors:` there is one block per sensor type: `rgb`, `rgb_segmented`,
`depth`, `instance_seg`, `fisheye`, `stereo`, `event`, `lidar`, `rangefinder`. Each has:

- `n_sensors` (default 0): how many to create on every UAV.
- `default`: the values every instance starts from.
- `sensor_<i>` (`i` from 0 to `n_sensors - 1`): overrides of any key of `default` for that instance.

`rgb_segmented` is still accepted, but FlightForge retired the legacy segmentation camera in API 1.5: the node logs a warning and skips every `rgb_segmented` camera. Use `instance_seg`.

```yaml
sensors:
  rgb:
    n_sensors: 2
    sensor_1: {rate: 10.0, width: 320, height: 240, rotation: {pitch: 30.0}}
```

An unknown sensor type, a `sensor_<i>` outside the count, or a key that is not in the type's `default` stops the
node with a message naming the offending path. Counts must be nonnegative and lidar ray counts positive. Rates, sizes, camera/fisheye/stereo/event FOV, baseline, beam length and event thresholds must be positive. Lidar FOV angles, motion-blur ranges, `lens_model`, and noise deviations/slopes are **not locally validated**; the simulator may reject some invalid values later. No sensor/device can publish faster than `simulation_rate`. Topics are `/<uav>/<type>_<i>/...` and TF frames `<uav>/<type>_<i>` (see [Topics and services](topics-and-services.md)).

:::note Partial high-priority `default` blocks
The key validator uses only the highest-priority `default` block as its schema. If a custom `default` is partial, a `sensor_<i>` key inherited from the shipped lower-priority default can be rejected even though value merging itself supports per-key fallback. Include the complete default block when relying on per-instance overrides.
:::

Common keys: `rate` (Hz, the rate at which the node publishes; cameras also render at it, as `capture_rate`),
`offset` (`x`, `y`, `z`, m, relative to `<uav>/fcu`, x forward, y left, z up) and `rotation` (`roll`, `pitch`,
`yaw`, degrees).

### Cameras: `rgb`, `depth`, `instance_seg`

Output: `rgb` is `bgr8`; `depth` is `16UC1` millimetres; `instance_seg` is
`32SC1` instance ids.

| Key | `rgb` default | `depth`, `instance_seg` default | Meaning |
|---|---|---|---|
| `rate` | 30.0 | 5.0 | Hz |
| `width`, `height` | 640, 480 | 640, 480 | px |
| `fov` | 120.0 | 120.0 | Horizontal field of view, degrees |
| `offset` | `{x: 0.14, y: 0, z: 0}` | same | m |
| `rotation` | all 0 | all 0 | degrees |
| `enable_hdr` | `true` | `true` | |
| `enable_temporal_aa` | `true` | `true` | |
| `enable_raytracing` | `true` | `true` | |
| `enable_motion_blur` | `true` | `false` | |
| `motion_blur_amount` | 0.5 | 0.5 | nominally 0.0 to 1.0; not locally validated |
| `motion_blur_distortion` | 50.0 | 50.0 | nominally 0 to 100; not locally validated |

The render settings reach the simulator's camera config; see [RGB camera](../../guide/sensors/rgb-camera.md),
[Depth camera](../../guide/sensors/depth-camera.md) and [Segmentation](../../guide/sensors/segmentation.md).

### `fisheye`

| Key | Default | Meaning |
|---|---|---|
| `rate` | 10.0 | Hz |
| `width`, `height` | 640, 640 | px |
| `fov` | 180.0 | degrees |
| `lens_model` | 0 | 0 equidistant, 1 equisolid, 2 stereographic, 3 Kannala-Brandt; not locally validated |
| `full_frame` | `false` | |
| `offset` | `{x: 0.1, y: 0, z: 0}` | m |
| `rotation` | all 0 | degrees |

See [Fisheye camera](../../guide/sensors/fisheye-camera.md).

### `stereo`

| Key | Default | Meaning |
|---|---|---|
| `rate` | 10.0 | Hz |
| `width`, `height` | 640, 480 | px, per eye |
| `fov` | 90.0 | degrees |
| `baseline` | 0.075 | m; the eyes sit at plus and minus `baseline / 2` along y of the rig's frame, around `offset` |
| `offset` | `{x: 0.3, y: 0, z: 0}` | m, the middle of the rig |
| `rotation` | `{roll: 0, pitch: 20, yaw: 0}` | degrees |
| `enable_hdr`, `enable_temporal_aa`, `enable_raytracing` | all `true` | |

See [Stereo camera](../../guide/sensors/stereo-camera.md).

### `event`

| Key | Default | Meaning |
|---|---|---|
| `rate` | 100.0 | Hz, how often the node drains the event buffer and publishes a packet |
| `width`, `height` | 346, 260 | px |
| `fov` | 90.0 | degrees |
| `contrast_threshold_pos`, `contrast_threshold_neg` | 0.2, 0.2 | Log-intensity thresholds for brighter and darker events |
| `max_events_per_frame` | 1048576 | Readout cap per simulator frame; events beyond it are dropped and counted |
| `offset` | `{x: 0.1, y: 0, z: 0}` | m |
| `rotation` | all 0 | degrees |

The camera uses simulated time. See [Event camera](../../guide/sensors/event-camera.md).

### `lidar`

| Key | Default | Meaning |
|---|---|---|
| `rate` | 10.0 | Hz, the scan rate |
| `livox` | `false` | Use a non-repetitive Livox pattern instead of the raster grid |
| `livox_sensor` | `"mid360"` | `mid360` or `avia`, when `livox` is `true` |
| `backend` | `"auto"` | `auto`, `cpu` or `gpu`; anything else fails the start. `auto` is the GPU when the simulator has hardware ray tracing, else the CPU; `gpu` traces visible geometry and needs `r.RayTracing` in the simulator. Passed to the simulator as the lidar's `backend`; see [`SetLidarConfigRequest`](../../api/sensor-ops.md#set_lidar_config). Needs API 1.4 or newer. |
| `intensity` | `false` | Add an `intensity` field (the hit material's class) |
| `labels` | `false` | Add `class_id` and `instance_id` fields |
| `publish_free` | `true` | Also publish the unit directions of rays without a return on `points_free` |
| `horizontal_rays`, `vertical_rays` | 128, 64 | Raster grid size |
| `horizontal_fov_left`, `horizontal_fov_right` | 180.0, 180.0 | degrees, each side of the x axis |
| `vertical_fov_up`, `vertical_fov_down` | 45.0, 45.0 | degrees |
| `beam_length` | 20.0 | Maximum range, m |
| `offset` | `{x: 0, y: 0, z: 0.25}` | m |
| `rotation` | all 0 | degrees |
| `environment/weather`, `environment/sun` | `true`, `true` | The simulator's weather and sun on the returns; needs API 1.9. See [Weather and sun](../../guide/sensors/lidar.md#weather-and-sun) |
| `environment/seed`, `environment/visibility_m` | 0, 0.0 | Random seed; fixed visibility in m, 0 takes it from the weather |
| `environment/clutter_scale`, `environment/sun_scale` | 1.0, 1.0 | Scale the particle density and the sun's brightness |
| `noise/enabled` | `true` | Perturb each return along its ray |
| `noise/std_at_1m` | 0.01 | m |
| `noise/std_slope` | 0.2 | Dimensionless |

The noise is Gaussian on the range with a standard deviation of `std_at_1m * std_slope * range`, so it grows
linearly with distance. Noise is enabled by default and its generator is seeded from `std::random_device`; set `noise.enabled: false` for repeatable lockstep clouds. No seed parameter or local deviation/slope validation exists. `points_free` stays empty for a Livox scan, which has no beam grid. See [Lidar](../../guide/sensors/lidar.md).

### `rangefinder`

| Key | Default | Meaning |
|---|---|---|
| `rate` | 10.0 | Hz |
| `offset` | `{x: 0, y: 0, z: 0}` | m |
| `rotation` | `{roll: 0, pitch: 90, yaw: 0}` | degrees; the ray goes along the frame's x, so the default looks straight down |

See [Rangefinder](../../guide/sensors/rangefinder.md).

## Devices

`devices:` adds real sensors from the simulator's [device library](../../guide/sensors/devices.md): datasheet
parameters, mounting offsets and housing meshes. Same structure as the sensors: `n_devices` (default 0),
`default`, and `device_<i>` overrides.

```yaml
devices:
  n_devices: 2
  device_0: {type: "livox_mid360", offset: {x: 0.0, y: 0.0, z: 0.12}}
  device_1: {type: "realsense_d435i", offset: {x: 0.2}, rotation: {pitch: 15.0}}
```

| Key | Default | Meaning |
|---|---|---|
| `type` | `""` | Required. Any simulator device whose returned roles are supported: examples include `livox_mid360`, `livox_avia`, `ouster_os0_32`, `ouster_os1_64`, `odin1`, `realsense_d435i` and `fisheye_220`. An unknown name lists what the simulator has. |
| `camera_rate` | 30.0 | Hz, for the device's cameras (positive) |
| `lidar_rate` | 0.0 | Hz; 0 keeps the device's own rate |
| `show_mesh` | `true` | Render the device's housing |
| `offset` | `{x: 0, y: 0, z: 0.1}` | m, the base of the housing |
| `rotation` | all 0 | degrees |
| `intensity`, `labels` | `false` | As for the lidar |
| `publish_free` | `false` | As for the lidar |
| `noise/enabled`, `noise/std_at_1m`, `noise/std_slope` | `true`, 0.01, 0.2 | As for the lidar |

A device publishes one topic set per role it provides (`lidar`, `rgb`, `stereo`, `fisheye`); a device with any
other sensor type fails the start. Roles per device: the Livox and Ouster models `lidar`; `odin1` `lidar` and
`fisheye`; `realsense_d435i` `stereo` and `rgb`; `fisheye_220` `fisheye`. The `k` in the topic counts devices of the same type. Device cameras run at `camera_rate`, and that rate also counts towards the lockstep grid. Device/sensor rates above `simulation_rate` are silently capped by once-per-step dispatch.

## `hw_api.yaml`

This file configures the MRS hardware API manager loading this package's plugin. It has the usual `mrs_uav_hw_api`
keys, here with these values:

| Key | Value | Meaning |
|---|---|---|
| `hw_interface_plugin` | `mrs_uav_flightforge_hw_api_plugin::Api` | The plugin from this package. |
| `inputs/attitude_rate` | `true` | The only command type the plugin accepts by default; all other `inputs/*` (`actuators`, `control_group`, `attitude`, `acceleration_hdg_rate`, `acceleration_hdg`, `velocity_hdg_rate`, `velocity_hdg`, `position`, `feedforward`) are `false`. |
| `outputs/distance_sensor`, `gnss`, `rtk`, `ground_truth`, `imu`, `altitude`, `magnetometer_heading`, `rc_channels`, `battery_state`, `position`, `orientation`, `velocity`, `angular_velocity`, `odometry` | `true` | Produced. |
| `outputs/gnss_status`, `magnetic_field`, `rc_rssi` | `false` | Not supported. |
| `plugin/gnss/utm_zone` | `"32T"` | UTM zone used to turn the local position into latitude and longitude. |
| `plugin/gnss/utm_x`, `utm_y` | 465710.758973, 5249465.43086 | UTM easting and northing of the local origin, m. |
| `plugin/gnss/amsl` | 340.0 | Altitude above mean sea level of z = 0, m. |
| `plugin/input_timeout` | 1.0 s | Without a command for this long the plugin leaves offboard mode. |

If you enable another input, enable the matching `subscribers/<command>/enabled` above as well. See
[Using the MRS UAV System](mrs-uav-system.md).
