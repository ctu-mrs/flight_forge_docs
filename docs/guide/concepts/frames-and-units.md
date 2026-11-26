---
title: Frames and units
sidebar_position: 2
---

Everything on the FlightForge wire uses one convention, so clients never convert units or handedness. This page defines it and lists the frames sensors report in.

## Units

| Quantity | Unit |
|---|---|
| Length, position, range | metres |
| Time, stamps | seconds of **simulated** time, unless a field says wall time |
| Linear velocity | m/s |
| Angular velocity, joint velocity | rad/s (prismatic joints: m/s) |
| Joint position | rad (prismatic joints: m) |
| Orientation | unit quaternion `(x, y, z, w)` |
| Field of view | degrees (as datasheets state them) |
| Image size, intrinsics `fx`, `fy`, `cx`, `cy` | pixels |
| Depth image | uint16 millimetres; 0 means invalid or too close, 65535 means at or beyond the clamp |
| Lidar points | float32 metres, NaN for no return |
| Rangefinder | metres, NaN for no return |
| Rates (`capture_rate`, lidar `frequency`) | Hz of simulated time |
| Event timestamps | microseconds after the batch's `base_stamp` |

There are no Euler angles on the wire. The client libraries provide helpers to build quaternions from roll, pitch and yaw in radians: Python `quat_from_rpy(roll, pitch, yaw)` and `Pose.at(x, y, z, yaw)`, C++ `Quat::FromRpy(roll, pitch, yaw)` and `Pose::At(x, y, z, yaw)`. Both apply yaw, then pitch, then roll about the parent's z, y and x axes (q = q_yaw · q_pitch · q_roll).

## The ground frame

All world poses are in the **ground frame**:

- right-handed,
- x forward, y left, z up,
- metres,
- origin on the floor under the level's start point.

The origin is the level's PlayerStart (the one tagged `UAV` when there are several), lowered by 0.9212 m so that z = 0 is the floor that PlayerStart stands on. Spawning a robot at z = 0 therefore puts it on the floor.

:::note Custom worlds
Give every level you build a PlayerStart standing on the floor where robots should start; if it has several, set the robots' one's **Player Start Tag** to `UAV`. Without any PlayerStart, FlightForge puts the ground-frame origin at the level origin `(0, 0, 0)` and logs a warning. See [Custom worlds](../worlds/custom-worlds.md).
:::

The ground frame is used by robot poses (`GetState`, `SetState`, `SpawnRobot`, trajectories), the lidar's `sensor_pose`, collision impact points, scene objects, and the world queries (`GetWorldMesh`, `GetDistanceBatch`, `GetSurfaceHeight`). A switch to another world defines a new ground frame for that world.

### Relation to Unreal coordinates

Unreal Engine itself works in centimetres in a left-handed frame (X forward, Y right, Z up). The simulator converts at the boundary, in one place:

| | Unreal | Ground frame |
|---|---|---|
| Handedness | left-handed | right-handed |
| Unit | cm | m |
| x | +X | +X / 100 |
| y | +Y (right) | −Y / 100 (left) |
| z | +Z | +Z / 100 |
| Origin | level origin | PlayerStart (`UAV`-tagged first) − 92.12 cm in Z |
| Quaternion `(x, y, z, w)` | `(qx, qy, qz, qw)` | `(−qx, qy, −qz, qw)` |
| Roll, pitch, yaw | Unreal `FRotator` degrees | roll, −pitch, −yaw (then in radians) |

Mirroring y reverses the sense of rotations about x and z, so a positive yaw in the ground frame turns from +x toward +y (counter-clockwise seen from above), the opposite of Unreal's yaw.

The only Unreal-space value left on the wire is `GetWorldOrigin`: the ground frame's origin in Unreal centimetres, for aligning with coordinates read in the Unreal Editor. Scene YAML files may also use `frame: unreal` for absolute Unreal coordinates; see [Scene YAML](../../api/scene-yaml.md).

## Body and link frames

Robot links and the base follow [REP-103](https://www.ros.org/reps/rep-0103.html): x forward, y left, z up. A quaternion is the rotation from the body (or link, or sensor) frame to its parent frame. A positive pitch therefore tips the nose down, and a positive yaw turns left.

- `RobotState.base` is the base link's pose in the ground frame.
- `RobotState.link_poses` are in the ground frame.
- `LinkInfo.origin` is a link's pose relative to its parent link at joint zero; joint axes are unit vectors in the link frame.
- `base_linear_velocity` is in the ground frame, `base_angular_velocity` in the body frame.
- Continuous joints spin counter-clockwise about their axis for a positive velocity (right-hand rule).

## Sensor frames

A sensor's mount pose is relative to the link it is attached to (or, in the reserved description model, to a named mount relative to that link). With an identity mount a sensor is aligned with its link. Current robots support sensors on `base_link` only and declare no named mounts.

| Sensor | Frame of the data |
|---|---|
| Cameras (RGB, depth, segmentation, event, fisheye) | The mount frame's **x** is the optical axis. Images use the optical frame below. |
| Stereo camera | Two mounts, `mount_left` and `mount_right`, each relative to the link; `CameraInfo.baseline_m` is their distance. |
| Lidar | Points in the sensor frame (x forward, y left, z up). Raster scans are organised row-major, row 0 the top beam and column 0 the leftmost. `sensor_pose` gives the sensor frame in the ground frame at scan time. |
| Rangefinder | The beam points along the sensor frame's **−z** (straight down with an identity mount). The ROS node rotates its mount so that its published frame's x is the beam. |

### Optical frame

Images follow the OpenCV convention. The optical frame is derived from the camera's mount frame as:

- optical z = mount x (into the scene),
- optical x = mount −y (right in the image),
- optical y = mount −z (down in the image).

Pixel rows are stored top row first. The principal point follows OpenCV's pixel-centre convention: a centred camera has `cx = W/2 − 0.5`, `cy = H/2 − 0.5`. Distortion uses the Brown-Conrady (`plumb_bob`) model for pinhole cameras and the equidistant model for every fisheye. `GetCameraInfo` returns all of this per camera (and per eye for stereo), ready to fill a `sensor_msgs/CameraInfo`. See [RGB camera](../sensors/rgb-camera.md).

## Image encodings

| Sensor | Format | Notes |
|---|---|---|
| RGB, stereo, fisheye | JPEG by default (quality 90); PNG or raw on request | Raw colour frames are `BGRA8` or `BGR8`. |
| Depth | `MONO16`, uncompressed | millimetres |
| Instance segmentation | `RGBA8`, always PNG | instance id = R + (G ≪ 8) + (B ≪ 16), 0 background; A is the class id |

## Common mistakes

- Feeding Unreal centimetres or degrees to the API. Everything is metres and quaternions.
- Building a quaternion as `(w, x, y, z)`. The wire order is `(x, y, z, w)`.
- Leaving an orientation zeroed. A zero quaternion in a pose is treated as identity, but write a valid unit quaternion anyway.
- Treating a depth value of 0 as "very close". It means no valid depth.
- Expecting a rangefinder to read −1 or a large number when nothing is in range. It reads NaN on the wire (the ROS node publishes `+inf`).
