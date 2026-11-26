---
title: First flight with ROS 2
sidebar_position: 5
---

The ROS 2 package `mrs_uav_flightforge_simulator` connects the [MRS UAV System](https://github.com/ctu-mrs/mrs_uav_system) to FlightForge: it simulates the multirotor dynamics, sends the resulting poses to FlightForge and publishes the sensors as ROS topics. This page takes you from a running simulator to a UAV that has taken off and flown, and a camera image saved to disk.

It assumes the simulator is [running](./run-the-simulator.md) on the same machine with the default port, 8600.

## 1. Install

You need ROS 2 Jazzy, the MRS UAV System and `mrs_uav_flightforge_simulator`. Follow [Install](../../clients/ros/install.md). No public binary package or public `v1.0` branch is currently published; build it from source in a colcon workspace with access to the development branch.

:::warning Ground from the simulator
The 1.x node feeds the surface height under each UAV to the dynamics through `setGroundZ()` of `mrs_multirotor_simulator`. That function is not yet in the public `ros2` branch, so the node requires the source addition described in [Install](../../clients/ros/install.md) even when `ground/from_simulator` is disabled.
:::

## 2. Start the example session

The package ships a tmux session, `one_drone`, that starts everything for one x500 UAV: the FlightForge node, the hardware API plugin, the MRS UAV core, automatic takeoff and RViz. Copy it somewhere writable so you can edit its configuration:

```bash
cp -r "$(ros2 pkg prefix mrs_uav_flightforge_simulator)/share/mrs_uav_flightforge_simulator/tmux/one_drone" ~/ff_one_drone
cd ~/ff_one_drone
```

In `config/simulator.yaml` set the world to one that the packaged simulator contains and make the port match the running simulator. **The supplied session uses 18581**, not the tutorial's assumed 8600:

```yaml
mrs_uav_flightforge_simulator:
  world_name: "warehouse"
  simulator_ip: "localhost"
  simulator_port: 8600  # alternatively start FlightForge with -FlightForgePort=18581
```

The same file gives the UAV an RGB camera, a stereo camera and a lidar (`sensors:` block). Start the session:

```bash
./start.sh
```

With the port corrected as above, the node connects to `localhost:8600`, attempts to switch the simulator to the world, spawns `uav1` on the floor under its spawn point and starts publishing. Currently a failed world switch is only logged and startup continues in the existing world, so check the startup log. The `takeoff` window arms the UAV, switches it to offboard and takes off automatically.

:::note RMW
The session runs ROS 2 over Zenoh (`RMW_IMPLEMENTATION=rmw_zenoh_cpp`, with a `rmw_zenohd` router in the `router` window). Use the same RMW in any other terminal, or the topics will not be visible:

```bash
export RMW_IMPLEMENTATION=rmw_zenoh_cpp
```
:::

## 3. Fly

Once the UAV hovers, send it to a new position with the script that comes with the session; it asks the MRS control manager to fly 10 m forward and 10 m left, turning to a heading of 1.57 rad:

```bash
python3 goto.py
```

The UAV flies there in the simulator window and in RViz.

## 4. Save an image

Install the `image_view` package if it is not already in your ROS workspace. The RGB camera publishes on `/uav1/rgb_0/image_raw` (with `/uav1/rgb_0/camera_info`). Save frames with `image_view`:

```bash
ros2 run image_view image_saver --ros-args -r image:=/uav1/rgb_0/image_raw
```

It writes numbered image files into the current directory; stop it with `Ctrl+C` after the first one.

## What happened

- The node talks to the simulator through one TCP port, `simulator_port` (8600) at `simulator_ip`. It checks the API version first and shuts down, naming both versions, if the major version differs.
- Each configured sensor becomes topics under `/<uav>/<type>_<index>/`, for example `/uav1/stereo_0/left/image_raw` and `/uav1/lidar_0/points`. TF frames are `<uav>/<type>_<index>`, except stereo's `<uav>/stereo_<i>_left` and `<uav>/stereo_<i>_right`.
- All stamps are simulated time; the node publishes `/clock`. See [Time, lockstep and capture rates](../concepts/time-and-lockstep.md#how-the-ros-node-schedules-sensors).
- Positions in the node's configuration (spawn points, sensor offsets, scene files) are in metres in the ground frame, z = 0 on the floor. See [Frames and units](../concepts/frames-and-units.md).

## Next steps

- [Launch files](../../clients/ros/launch.md) and the full [configuration](../../clients/ros/configuration.md): sensors, device presets, time model, weather, scene files.
- [Topics and services](../../clients/ros/topics-and-services.md).
- [Using the MRS UAV System](../../clients/ros/mrs-uav-system.md) with FlightForge.
