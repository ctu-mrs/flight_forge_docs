---
title: Launch and sessions
sidebar_position: 2
---

Two launch files start the simulation side, and a tmux session ties them to the MRS UAV System. All three are
installed to `share/mrs_uav_flightforge_simulator/`.

| Launch file | Starts | Namespace and node |
|---|---|---|
| `flightforge_simulator.launch.py` | The simulator node: clock, UAV dynamics, FlightForge connection, sensors | Container `/flightforge_simulator_container`, node `/flightforge_simulator` |
| `hw_api.launch.py` | One MRS hardware API manager per UAV, loading this package's plugin | Container `/<uav>/hw_api_container`, node `/<uav>/hw_api` |

Both run their node as a composable node in a `component_container_events_cbg` container.

## `flightforge_simulator.launch.py`

```bash
ros2 launch mrs_uav_flightforge_simulator flightforge_simulator.launch.py custom_config:=./simulator.yaml
```

| Argument | Default | Meaning |
|---|---|---|
| `custom_config` | empty | A YAML file that overrides the shipped configuration. An absolute path is used as is; a relative one is resolved against the current working directory. |

Fixed by the launch file:

- Parameter files, loaded in this order with earlier files taking priority: `custom_config`, then
  `config/flightforge_simulator.yaml`, then `config/uavs.yaml`. The UAV model files from
  `mrs_multirotor_simulator` (controller gains, mixer, and the frames `a300`, `f330`, `f450`, `f550`, `naki`,
  `robofly`, `t650`, `x500`) are passed as `uav_configs` to the dynamics. See [Configuration](configuration.md).
- `use_sim_time` is `true` for the node. The node publishes `/clock` itself.
- Remappings: `~/clock_out` to `/clock`, `~/uav_poses_out` to `~/uav_poses` (that is
  `/flightforge_simulator/uav_poses`).
- The container's thread count is the number of CPU cores.

Start the simulator first: the node retries the connection every second until it connects, then checks the API
version, **attempts** the world switch and spawns the UAVs. A switch failure is currently only logged, and startup continues in the previous world. Graphics, mutual-visibility, weather, forest and daytime failures are also logged rather than made fatal, so inspect the startup log before trusting the configuration.

## `hw_api.launch.py`

```bash
ros2 launch mrs_uav_flightforge_simulator hw_api.launch.py platform_config:=$PLATFORM_CONFIG
```

| Argument | Default | Meaning |
|---|---|---|
| `uav_name` | environment `UAV_NAME`, else `uav1` | Namespace of the hardware API and the UAV it serves. |
| `custom_config` | empty | Overrides for the hardware API, same path rules as above. |
| `platform_config` | empty | The UAV platform file of the MRS UAV System, for example `mrs_multirotor_simulator/config/mrs_uav_system/x500.yaml`. |
| `use_sim_time` | environment `USE_SIM_TIME`, else `true` | Whether the node follows `/clock`. |

The hardware API reads `config/hw_api.yaml` of this package first, then the one of `mrs_uav_hw_api`. It remaps its
simulator inputs and command outputs to `/flightforge_simulator/<uav>/...`; see
[Using the MRS UAV System](mrs-uav-system.md). Start one `hw_api.launch.py` per UAV, each with its own
`uav_name`.

## The `one_drone` tmux session

`tmux/one_drone/` is a [tmuxinator](https://github.com/tmuxinator/tmuxinator) session that brings up one x500 UAV
with the full MRS stack. Copy it to a writable directory first (see
[First flight with ROS 2](../../guide/getting-started/first-flight-ros.md)); `config/` and the scripts are used
relative to it.

```bash
./start.sh        # starts and attaches (tmux socket "mrs", session "simulation")
./kill.sh         # tears the session down
```

The session's `pre_window` sources `~/ws/install/setup.zsh`, so adapt it if your workspace lives elsewhere, and
sets `UAV_NAME=uav1`, `USE_SIM_TIME=true`, `UAV_TYPE=x500`, `PLATFORM_CONFIG` (the `x500` platform file of
`mrs_multirotor_simulator`) and `RMW_IMPLEMENTATION=rmw_zenoh_cpp`. Windows, in order:

| Window | Runs |
|---|---|
| `router` | `rmw_zenohd`, the Zenoh router |
| `simulator` | `flightforge_simulator.launch.py custom_config:=./config/simulator.yaml` |
| `hw_api` | `hw_api.launch.py platform_config:=$PLATFORM_CONFIG` |
| `status` | `mrs_uav_status` |
| `core` | `mrs_uav_core` with `config/world_config.yaml`, `config/custom_config.yaml` and `config/network_config.yaml` |
| `takeoff` | `mrs_uav_autostart` and `takeoff.sh`, which arms through `/uav1/hw_api/arming` and switches to offboard through `/uav1/hw_api/offboard` |
| `stereo` | `stereo_image_proc` in the namespace `uav1/stereo` |
| `rviz` | RViz with `rviz.rviz`, using sim time |
| `reconfigure` | `rqt_reconfigure`, for the node's [run-time parameters](configuration.md#run-time-parameters) |

The `stereo` window runs `stereo_image_proc` in the namespace `uav1/stereo`, which expects `left/image_raw` and `right/image_raw` there. The node publishes the stereo camera as `/uav1/stereo_0/left/image_raw`, so remap the topics or change the namespace to `uav1/stereo_0` to get disparity.

Other files in the session directory:

| File | Purpose |
|---|---|
| `config/simulator.yaml` | The `custom_config` of the node. As shipped: one UAV `uav1`, `simulator_ip: localhost`, `simulator_port: 18581`, `time_model: lockstep`, graphics `medium`, world `warehouse`, daytime 15:30, and one of each sensor type (two RGB cameras, the second at 10 Hz, 320x240, pitched 30 degrees; a Livox lidar at 100 Hz with intensity and labels). |
| `config/custom_config.yaml`, `world_config.yaml`, `network_config.yaml` | MRS core configuration: estimators, takeoff countdown (1 s), world origin and safety area (disabled), robot names. |
| `goto.py` | Calls `/uav1/control_manager/reference` to fly 10 m forward and 10 m left in `fcu_untilted`, heading 1.57 rad. |
| `path.py` | Calls `/uav1/trajectory_generation/path` to fly a 10 m square. |
| `check_sensors.py [duration_s]` | Subscribes to every topic the expected configuration should produce and prints configured/measured simulated-time rates, backward and duplicate stamps, size comparisons and TF presence. Exits with 1 on failures; default 30 s. Limitations: merging ignores a custom sensor `default:` block, and missing `camera_info` can incorrectly count as a size match once images arrive. |
| `layout.json`, `rviz.rviz` | Window layout for i3 and the RViz setup. |

:::warning Port in the shipped session
`config/simulator.yaml` points at port 18581, a development port, and the `flightforge_simulator.yaml` default
`simulator_ip` is a remote address. Set `simulator_ip: "localhost"` and `simulator_port: 8600` (or start the
simulator on the port the session uses) before the first run.
:::

:::note
`config/simulator.yaml` also sets `uav1/type` and `uav1/frame` to `x500`. The type selects the multirotor model;
the `frame` key is not read by the node, which always spawns the `x500` mesh in FlightForge.
:::
