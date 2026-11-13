---
title: Rangefinder
sidebar_position: 8
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

The rangefinder (`SensorType.RANGEFINDER`, id 2) is a single-beam distance sensor, the kind used as an altimeter (a Garmin LIDAR-Lite, a sonar-like downward sensor). Each read traces one ray and returns the distance to the first surface it hits.

## Behaviour

- The beam starts at the sensor's mount and points along the **mount's -z axis**: with an identity mount it looks straight down. To look forward, rotate the mount (see the example).
- Maximum range is **30 m**. Beyond it, or with nothing in the way, the reading is `NaN`.
- The unit is **metres**.
- The default mount is (0, 0, -0.1) m in the base link frame, 10 cm under the origin so the beam leaves below the airframe.
- The trace is a single line trace on the visibility channel. It skips the robot that carries it, but not other robots, and hits collision geometry only.
- The reading is computed when you read it, from the robot's current pose; `stamp` is the simulated time of that read. There is no scan rate or capture rate.
- No noise, dropout or beam width is modelled: the reading is the exact distance along the ray.

## Configuration

The rangefinder has **no config table** and no config ops. Its pose is set when you add it, with `add_sensor`'s `pose` (relative to the base link, metres, quaternion). The 30 m range is fixed; the `garmin_lidar_lite_v3` [device](./devices.md) is the same sensor with a 40 m range and a housing mesh.

## Output: `RangefinderDataResponse`

| Field | Unit | Meaning |
|---|---|---|
| `stamp` | s, sim | Simulated time of the reading. |
| `range` | m | Distance along the beam, `NaN` for no return. |

<Tabs groupId="client">
<TabItem value="python" label="Python">

```python
import math
from flightforge import Pose, SensorType, Simulator

sim = Simulator()
uav = sim.spawn_robot((0.0, 0.0, 5.0), "x500")

down = uav.add_sensor(SensorType.RANGEFINDER)                          # default mount, looks down
ahead = uav.add_sensor(SensorType.RANGEFINDER,
                       Pose.from_rpy((0.2, 0.0, 0.0), pitch=-math.pi / 2))   # looks along +x

altitude, stamp = uav.rangefinder(down)      # m, NaN when nothing is in range
distance, _ = uav.rangefinder(ahead)
```

Without a `sensor_id` the read goes to the robot's first rangefinder, and creates one at the default mount if there is none.

</TabItem>
<TabItem value="cpp" label="C++">

```cpp
const auto down = uav.AddSensor(wire::SensorType::RANGEFINDER);

const auto ahead = uav.AddSensor(wire::SensorType::RANGEFINDER,
                                 Pose{{0.2, 0.0, 0.0}, Quat::FromRpy(0.0, -M_PI / 2, 0.0)});

const auto reading = uav.GetRangefinderData(*down);   // reading->range in m, NaN for no return; reading->stamp
```

</TabItem>
<TabItem value="ros" label="ROS 2">

```yaml
sensors:
  rangefinder:
    n_sensors: 1
    default:
      rate: 10.0                                    # Hz
      offset: {x: 0.0, y: 0.0, z: 0.0}              # m
      rotation: {roll: 0.0, pitch: 90.0, yaw: 0.0}  # deg
```

Publishes `sensor_msgs/Range` (`INFRARED`, `min_range` 0.1 m, `max_range` 30 m) on `/<uav>/rangefinder_<i>/range` in the frame `<uav>/rangefinder_<i>`. As `sensor_msgs/Range` requires, the frame's **x axis is the beam**, so the default `pitch: 90` looks straight down; the node converts that to the plugin's -z convention. No return is `+inf` (REP 117). Rate and mount are applied at start-up.

</TabItem>
</Tabs>

## Performance

One ray trace per read, well under 0.1 ms of game-thread time and no GPU cost (see [Performance](../performance.md)). It is the cheapest sensor.

## Limitations

- Fixed 30 m range, no config ops; use a device for a different range.
- The beam is a perfect ray: no cone, no surface-dependent error, no minimum range.
- Reading rate is up to you; each read traces again, so repeated reads within a tick return the same value.
