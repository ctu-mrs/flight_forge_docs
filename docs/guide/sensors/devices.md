---
title: Devices
sidebar_position: 10
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

A **device** is a named preset of a real sensor product: one or more [sensors](./overview.md) that `add_device` creates in a single call, already configured with datasheet-style values (resolution, field of view, range, rate), at the right offsets inside the housing, optionally with the housing's mesh. Use a device when you want "a RealSense D435i" or "an Ouster OS0-32" instead of assembling the sensors and their numbers yourself.

Devices are approximations: the geometry and the main parameters follow the datasheet, but the sensor models stay the ideal ones of this guide (no depth noise for the Azure Kinect's time of flight, for example).

## Adding and listing

- `list_devices` (`ListDevicesRequest`) returns the library: one `DeviceInfo` (`name`, `description`) per device.
- `add_device` (`AddDeviceRequest`) adds a device to a robot: `device_name` (case-insensitive), `pose`, `show_mesh`, and `link`/`mount` as for `add_sensor` (leave both empty in 1.x: every sensor sits on `base_link`). The reply, `AddDeviceResponse`, lists the created sensors (`id`, `type`, `link`) **in creation order**.

The `pose` is where the housing's **base** sits, relative to the base link, in metres, with the device looking along +x. Each sensor inside the device is offset from it by the device's own layout, rotated with the pose. **Exception:** for `garmin_lidar_lite_v3`, the rotated offset is applied but the rangefinder orientation remains identity, so its beam stays along `base_link` −z regardless of the device-pose rotation. An unknown name fails with `unknown device 'X'`.

The sensors a device creates are ordinary sensors: address them by the returned ids, read them with the usual ops, change them with the config ops, remove them with `remove_sensor`. Cameras created by a device take the default `capture_rate` of 30 Hz, which you can change per sensor.

<Tabs groupId="client">
<TabItem value="python" label="Python">

```python
from flightforge import Pose, SensorType, Simulator

sim = Simulator()
uav = sim.spawn_robot((0.0, 0.0, 2.0), "x500")

for name, description in uav.devices().items():
    print(name, "-", description)

sensors = uav.add_device("realsense_d435i", Pose.at(0.15, 0.0, 0.05), show_mesh=True)
stereo = next(s.id for s in sensors if s.type == SensorType.STEREO_CAMERA)
rgb = next(s.id for s in sensors if s.type == SensorType.RGB_CAMERA)

left, right, stamp = uav.stereo(stereo)
image, stamp = uav.rgb(rgb)

mid360 = uav.add_device("livox_mid360", Pose.at(0.0, 0.0, 0.1))
scan = uav.lidar_scan(sensor_id=mid360[0].id)
```

`show_mesh` defaults to true in Python.

</TabItem>
<TabItem value="cpp" label="C++">

```cpp
for (const auto& device : *uav.ListDevices()) { /* device.name, device.description */ }

const auto sensors = uav.AddDevice("realsense_d435i", Pose::At(0.15, 0.0, 0.05), /*show_mesh=*/true);
for (const auto& s : *sensors) { /* s.id, s.type, s.link */ }

const auto mid360 = uav.AddDevice("livox_mid360", Pose::At(0.0, 0.0, 0.1));
const auto scan   = uav.GetLidarScan(false, false, mid360->front().id);
```

`show_mesh` defaults to false in C++ (and on the wire).

</TabItem>
<TabItem value="ros" label="ROS 2">

```yaml
mrs_uav_flightforge_simulator:
  # `devices` is a sibling of `sensors`, not a sensor type nested inside it
  devices:
    n_devices: 2
    default:
      type: ""
      camera_rate: 30.0              # Hz
      lidar_rate: 0.0                # Hz, 0 keeps the device's own rate
      show_mesh: true
      offset: {x: 0.0, y: 0.0, z: 0.1}             # m, of the housing base
      rotation: {roll: 0.0, pitch: 0.0, yaw: 0.0}  # deg
      intensity: false
      labels: false
      publish_free: false
      noise: {enabled: true, std_at_1m: 0.01, std_slope: 0.2}
    device_0: {type: realsense_d435i}
    device_1: {type: livox_mid360, offset: {x: 0.0, y: 0.0, z: 0.2}}
```

The node adds each device at start-up and publishes its sensors: topics `/<uav>/<type>_<k>/<role>/...` (with `k` counting devices of that type, `<role>` one of `lidar`, `rgb`, `stereo`, `fisheye`) and TF frames `<uav>/<type>_<k>_<role>`. See [Lidar](./lidar.md) for the point cloud options.

The node publishes only RGB, stereo, fisheye and lidar sensors from a device. A device that creates a depth camera, a rangefinder or an event camera (`azure_kinect_dk`, `garmin_lidar_lite_v3`, `davis346`, `prophesee_evk4`) makes the node fail its set-up for that UAV. Use the plain `depth`, `rangefinder` and `event` blocks for those sensors.

</TabItem>
</Tabs>

## The device library

`list_devices` returns this library. Poses inside a device are relative to its housing base.

| Device | Sensors it creates | Parameters |
|---|---|---|
| `realsense_d435i` | stereo camera, RGB camera | Stereo pair 848 × 480, 87° horizontal, 5 cm baseline. RGB 1280 × 720, 69°, 4 cm to the left of the stereo pair. |
| `azure_kinect_dk` | depth camera, RGB camera | Depth 640 × 576, 75° (ideal depth, no time-of-flight noise). RGB 1280 × 720, 90°, 3.2 cm to the left. |
| `ouster_os0_32` | lidar | 1024 columns × 32 channels, 360° × 90° (±45°), range 50 m, 10 Hz. |
| `ouster_os1_64` | lidar | 1024 columns × 64 channels, 360° × 45° (±22.5°), range 120 m, 10 Hz. |
| `ouster_os0_128` | lidar | Rev7. 1024 columns × 128 channels, 360° × 90.8° (±45.4°), range 75 m, 10 Hz. |
| `ouster_os1_128` | lidar | Rev7. 1024 columns × 128 channels, 360° × 42.4° (±21.2°), range 170 m, 10 Hz. |
| `ouster_os2_128` | lidar | Rev7. 1024 columns × 128 channels, 360° × 22.5° (±11.25°), range 350 m, 10 Hz. |
| `livox_mid360` | lidar | Livox pattern `mid360`, range 40 m, 10 Hz. |
| `livox_avia` | lidar | Livox pattern `avia`, range 190 m, 10 Hz. |
| `odin1` | lidar, fisheye camera | Lidar 240 columns × 180 rows, 120° × 90°, range 70 m, 10 Hz. Fisheye 1600 × 1296, 173° diagonal, equidistant, image circle fitted to the frame corners. |
| `garmin_lidar_lite_v3` | rangefinder | 40 m, looking down. |
| `davis346` | event camera | 346 × 260, 70°; see [Event camera](./event-camera.md). |
| `prophesee_evk4` | event camera | 1280 × 720, 70°; see [Event camera](./event-camera.md). |
| `fisheye_220` | fisheye camera | 1024 × 1024, 220°, equidistant. |

The lidar rows are [raster](./lidar.md#raster-geometry) or Livox configs of the lidar sensor; the camera rows are the configs of the [RGB](./rgb-camera.md), [stereo](./stereo-camera.md), [depth](./depth-camera.md) and [fisheye](./fisheye-camera.md) cameras. After adding a device, read the real values with `get_*_config` and `get_camera_info`.

## Housing meshes

With `show_mesh = true` the robot gets a housing for the device, placed with its base on the pose. It is first a box or cylinder of the device's real dimensions, so it appears at once; then the real mesh replaces it:

- Meshes are glTF binary (`.glb`) files in metres, loaded once per session in the background and shared by every robot that mounts the same device.
- The plugin ships housings for the Ouster OS0, the Livox Mid-360, the Odin1 and the Garmin LIDAR-Lite. The other devices keep the box or cylinder.
- A project can override or add a housing without touching the plugin: put the housing's file (for example `Mid360.glb`) in `<project>/FlightForge/Models/Sensors/`, which is searched before the plugin's own `Content/Meshes/Sensors/`. If neither has the file, the box or cylinder stays and a warning is logged.

The housing is visual only: it has no collision, so it never blocks beams or physics.

Packaged builds stage the shipped housings with the plugin, so `show_mesh` works in a cooked simulator.

## Adding your own device

A device is one entry in the plugin's device library: the sensors it creates, their offsets and a configuration callback that applies the datasheet values. That is a plugin change; see [Adding a sensor](../../development/adding-a-sensor.md).
