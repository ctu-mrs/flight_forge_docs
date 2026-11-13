---
title: Install
sidebar_position: 1
---

The ROS 2 client is the package `mrs_uav_flightforge_simulator` (version 2.0.0, `ament_cmake`) from the
[`mrs_uav_unreal_simulation`](https://github.com/ctu-mrs/mrs_uav_unreal_simulation) repository; the 1.x node is on
its `v1.0` branch. It builds two things: the `FlightforgeSimulator` component (the node that owns the clock,
integrates the UAV dynamics and publishes the sensors) and the `mrs_uav_flightforge_hw_api_plugin::Api` plugin
that connects it to the MRS UAV System (see [Using the MRS UAV System](mrs-uav-system.md)).

A binary package for 1.x: TBD. Until then, build it from source.

## Requirements

- ROS 2 Jazzy.
- The [MRS UAV System](https://github.com/ctu-mrs/mrs_uav_system) (`ros2` branch), including these packages the
  node depends on: `mrs_lib`, `mrs_msgs`, `mrs_uav_hw_api` and `mrs_multirotor_simulator`.
- A `mrs_multirotor_simulator` that provides `UavSystemRos::setGroundZ()`. The node uses it to give each UAV's
  dynamics the surface height found by FlightForge; this function is not in a released version yet (TBD).
- Event camera support: `event_camera_msgs` and `event_camera_codecs`.
- Standard ROS packages: `rclcpp`, `rclcpp_components`, `rclcpp_lifecycle`, `sensor_msgs`, `nav_msgs`,
  `geometry_msgs`, `std_msgs`, `std_srvs`, `rosgraph_msgs`, `image_transport`, `cv_bridge`, `pcl_ros`,
  `pcl_conversions`, `stereo_image_proc`, `backward_ros`, `eigen` and `yaml-cpp`; the system package
  `libomp-dev`.
- A FlightForge simulator that speaks API 1.x (see [Run the simulator](../../guide/getting-started/run-the-simulator.md)).
  The node needs API 1.1 or newer when `ground/from_simulator` is on (the default), and exits naming both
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
The checkout directory `.gitman/` is git-ignored, so fetch it before the first build or the symlinks dangle:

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

The `test_sensors` gtest covers sensor config parsing, image, lidar and event conversions, the sensor scheduler
and the ground logic. It needs no simulator.

## Next

[Launch files](launch.md) start the node and the hardware API plugin; [Configuration](configuration.md) lists every
parameter.
