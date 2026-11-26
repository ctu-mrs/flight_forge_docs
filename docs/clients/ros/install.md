---
title: Install
sidebar_position: 1
---

The ROS 2 client is the package `mrs_uav_flightforge_simulator` (version 2.0.0, `ament_cmake`) from the
[`mrs_uav_unreal_simulation`](https://github.com/ctu-mrs/mrs_uav_unreal_simulation) repository; the 1.x node is on
its `v1.0` branch. It builds two things: the `FlightforgeSimulator` component (the node that owns the clock,
integrates the UAV dynamics and publishes the sensors) and the `mrs_uav_flightforge_hw_api_plugin::Api` plugin
that connects it to the MRS UAV System (see [Using the MRS UAV System](mrs-uav-system.md)).

No public 1.x binary package or public `v1.0` branch is published as of 2026-11-26. Build from source with access to the development branches.

## Requirements

- ROS 2 Jazzy.
- The [MRS UAV System](https://github.com/ctu-mrs/mrs_uav_system) (`ros2` branch), including these packages the
  node depends on: `mrs_lib`, `mrs_msgs`, `mrs_uav_hw_api` and `mrs_multirotor_simulator`.
- A `mrs_multirotor_simulator` that provides `UavSystemRos::setGroundZ()` and `UavSystemRos::setState()`. The node uses the first to give each UAV's
  dynamics the surface height found by FlightForge and the second to settle a crashed UAV. The node's README says neither is in the public `ros2` branch yet. Apply those additions (to `UavSystemRos` and the underlying `UavSystem`) before building the node. Setting `ground/from_simulator: false` selects flat ground at runtime, but does not remove this compile-time dependency.
- Mandatory event-camera dependencies: `event_camera_msgs` and `event_camera_codecs`. They are unconditional `find_package(... REQUIRED)` dependencies even with `n_sensors: 0` for every event camera.
- Standard ROS packages: `rclcpp`, `rclcpp_components`, `rclcpp_lifecycle`, `sensor_msgs`, `nav_msgs`,
  `geometry_msgs`, `std_msgs`, `std_srvs`, `diagnostic_msgs`, `rosgraph_msgs`, `image_transport`, `cv_bridge`, `tf2`, `tf2_ros`,
  `pcl_ros`, `pcl_conversions`, `stereo_image_proc`, `backward_ros`, `eigen` and `yaml-cpp`; the system package
  `libomp-dev`. The launch files also import Python's `ament_index_python`, and the image-saving tutorial uses
  `image_view`.

:::caution Manifest coverage
The current `package.xml` omits direct declarations for `cv_bridge`, `tf2`, `tf2_ros` and `ament_index_python`, so a clean `rosdep` install is not sufficient by itself. Install the explicit requirements above until the manifest is fixed.
:::
- A FlightForge simulator that speaks API 1.x (see [Run the simulator](../../guide/getting-started/run-the-simulator.md)).
  The node uses `ListWorlds` and needs API 1.7 or newer (1.8 lets each UAV's ground query leave out only itself); it exits naming both
  versions when the major version differs.

For the example `one_drone` session you also need `tmuxinator`, the MRS packages `mrs_uav_core`,
`mrs_uav_autostart` and `mrs_uav_status`, `rviz2`, `rqt_reconfigure`, `stereo_image_proc` and the Zenoh RMW
`rmw_zenoh_cpp`.

## Build

The node reuses the C++ [connector](../cpp/build.md) by compiling its sources, not by linking an installed
library. The repository keeps symlinks to a gitman checkout of the connector:

| Symlink in the node repository | Points to |
|---|---|
| `include/flight_forge_connector` | `.gitman/mrs_flight_forge_connector/include/flight_forge_connector` |
| `include/flatbuffers` | `.gitman/mrs_flight_forge_connector/include/flatbuffers` |
| `src/flight_forge_connector/connection.cpp`, `robot_client.cpp`, `simulator_client.cpp`, `reply_helpers.h` | `.gitman/mrs_flight_forge_connector/src/...` |

`.gitman.yaml` pins the connector repository (`mrs_flight_forge_connector`, sparse paths `src/` and `include/`).
The checkout directory `.gitman/` is git-ignored, so fetch it before the first build or the symlinks dangle.

:::note Connector pin
The checked-in 1.x manifest pins connector commit `5e5d3e8dc49c974483143626913fa8467fe8f326` (API 1.8, the head of the connector's `v1.0` branch) in both `rev:` fields. Older pins predate the FlatBuffers client or lack calls the node uses (`ListWorlds` needs 1.7, the per-robot ground query 1.8), so re-run `gitman install` after a node update changes the pin. Access to the connector's development history is required.
:::

```bash
cd ~/ws/src
git clone -b v1.0 https://github.com/ctu-mrs/mrs_uav_unreal_simulation.git
cd mrs_uav_unreal_simulation
pip install gitman
gitman install                       # populates .gitman/ with the connector

cd ~/ws
colcon build --packages-select mrs_uav_flightforge_simulator
source install/setup.bash
```

The connector sources become the shared library `MrsUavFlightforgeSimulator_FlightforgeConnector`; the other
libraries are `MrsUavFlightforgeSimulator_Sensors`, `MrsUavFlightforgeSimulator_FlightforgeSimulator` and
`MrsUavFlightforgeSimulator_HwApiPlugin`. The package also generates the [`InstanceMap` message and `SetOrientation`
service](topics-and-services.md).

Re-run `gitman install` whenever `.gitman.yaml` changes the connector revision. A node built against a connector
of a different API major version than the simulator refuses to start.

### Tests

```bash
colcon build --packages-select mrs_uav_flightforge_simulator --cmake-args -DBUILD_TESTING=ON
colcon test --packages-select mrs_uav_flightforge_simulator
```

The `test_sensors` gtest covers sensor config parsing, image, lidar and event conversions, the sensor scheduler, the
ground logic and the world-name handling. It needs no simulator.

`test/takeoff_landing` is a launch test (300 s timeout) that needs a FlightForge build and `mrs_uav_testing`. It starts the simulator headless with `-nullrhi`, then the MRS UAV System, the node and the hardware API plugin, takes the UAV `uav1` off, checks it flies normally for 5 s and lands it. The simulator executable comes from `FLIGHTFORGE_PATH`, else `mrs_flight_forge` or `flightforge` on `PATH`, else `/opt/flightforge/mrs_flight_forge.sh`. When the test runs as root (a CI container), it starts the simulator as the unprivileged user `ubuntu` (created if missing), because Unreal Engine refuses to run as root.

## Next

[Launch files](launch.md) start the node and the hardware API plugin; [Configuration](configuration.md) lists every
parameter.
