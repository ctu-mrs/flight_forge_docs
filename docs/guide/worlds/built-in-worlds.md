---
title: Built-in worlds
sidebar_position: 1
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

A FlightForge world is an ordinary Unreal level. You load one with the `switch_world` op (`SwitchWorldRequest`), which takes a level name or a full package path. The clients also accept a set of short, lower-case **world names** and translate them to level names before sending the request.

## Switching worlds

<Tabs groupId="client">
<TabItem value="python" label="Python">

```python
import time
from flightforge import Simulator, FlightForgeError

sim = Simulator()                 # 127.0.0.1, port FLIGHTFORGE_PORT or 8600
sim.switch_world("warehouse")     # a world name, a level name or a /Game/... package path

# the reply comes back before the old level unloads; wait until the new one ticks
time.sleep(2.0)
while True:
    try:
        if sim.fps() > 0:
            break
    except FlightForgeError:      # "no world is loaded" while the level loads
        pass
    time.sleep(1.0)
```

</TabItem>
<TabItem value="cpp" label="C++">

```cpp
#include <flight_forge_connector/simulator_client.h>

flightforge::SimulatorClient sim;  // 127.0.0.1:8600
sim.Connect();

// the C++ client sends the string as it is: map a world name yourself
const auto& names = flightforge::WorldName::Name2Level();
const auto  status = sim.SwitchWorld(names.at("warehouse"));  // "Warehouse"
if (!status) {
  std::cerr << status.error << "\n";
}
```

</TabItem>
<TabItem value="ros" label="ROS 2">

```yaml
mrs_uav_flightforge_simulator:
  world_name: "warehouse"   # must be a key of the world-name table below
```

The node switches to the world at startup and waits until the level answers before it spawns the UAVs. See [ROS configuration](../../clients/ros/configuration.md).

</TabItem>
</Tabs>

How a switch behaves:

- The simulator answers `switch_world` **before** the current level unloads. While the next level loads, every op that needs a world fails with `no world is loaded`. Right after the switch the old level can still answer for a moment, so wait for the new level (for example until `get_fps` reports a non-zero rate) before you configure it.
- A **level name** (`Warehouse`) is opened directly. It must match exactly one map in the build, compared case-insensitively.
- A **package path** (anything containing `/`, such as `/Game/Worlds/IndustrialWarehouse/Maps/industrial_warehouse`) is first loaded in the background through an empty transition level, then opened.
- Either way the new level runs FlightForge's own game mode (`AFlightForgeGameModeBase`), whatever game mode the map itself names.
- A switch starts the new world from scratch: robots, [spawned objects](./scene-editing.md), libraries added with `load_library`, weather, time of day and the [forest settings](./procedural-forest.md) are all gone, and object ids start again at 0. The TCP connection itself stays open.

## World names

The table is defined twice, identically: `WORLD_LEVELS` in the Python package and `flightforge::WorldName::Name2Level()` in the C++ library (which the ROS node uses). Python's `switch_world` looks names up automatically and passes anything else through unchanged. The C++ `SwitchWorld` sends its argument verbatim.

The **Sky** column says what [`set_weather` and `set_daytime`](./weather-and-daytime.md) can drive in that world:

- **UDS**: Ultra Dynamic Sky and Weather. Supports time of day, the animated day cycle, and all weather types.
- **SunSky**: the SunPosition plugin's sky. Supports time of day only.
- **Lights**: the level's own movable lights. Supports time of day only.
- **None**: both ops are refused with `has no sky system`.

| World name | Level | Description | Sky | Notes |
|---|---|---|---|---|
| `valley` | `Valley` | Outdoor valley landscape with dense foliage | UDS | The most expensive world per camera, because every capture redraws the foliage. See [Performance](../performance.md). |
| `forest` | `Forest` | Static forest | UDS | |
| `infinite_forest` | `infinite_forest` | Unbounded procedural forest generated around the robots | UDS | The only world that uses `set_forest_density` and `set_forest_hilly_level`. See [Procedural forest](./procedural-forest.md). |
| `warehouse` | `Warehouse` | Indoor warehouse | Lights | Weather is refused. |
| `cave` | `cave` | Underground cave | None | The level hides its sun and sky light, so both sky ops are refused. Switching into `cave` from another world has crashed the simulator; starting the simulator directly in `cave` works. |
| `erding_airbase` | `erding_airbase` | Airbase | UDS | Switching **away** from this world has crashed the simulator. Restart the simulator instead of switching out of it. |
| `temesvar` | `Temesvar_annotated` | Large outdoor landscape | UDS | |
| `electric_towers` | `electric_towers` | Power transmission towers | UDS | Also accepted under the alias `eletric_towers`. |
| `race_1`, `race_2`, `race_3` | `Race_1`, `Race_2`, `Race_3` | Indoor race courses | TBD | |
| `industrial_warehouse` | `/Game/Worlds/IndustrialWarehouse/Maps/industrial_warehouse` | Industrial warehouse interior | SunSky | Given as a full path because another map has the same short name. Lit from inside, so night is not much darker than noon. Weather is refused. |
| `service_tunnel` | `service_tunnel` | Service tunnel | SunSky | Weather is refused. |
| `dead_spruce_forest` | `dead_spruce_forest` | Dead spruce forest | TBD | Slow to load: a first load has taken over ten minutes. |
| `mala_skala` | `mala_skala` | Town | UDS | |
| `kayenta_mine` | `kayenta_mine` | Mine | TBD | |
| `sprind_lab` | `sprind_lab` | Indoor laboratory | None | Also accepted under the alias `spring_lab`. Both sky ops are refused. |

:::note Which worlds ship
Which of these levels are included in a given packaged simulator depends on how that package was built: TBD. `switch_world` does not check that a level exists before it replies, so watch the simulator log if a world does not come up. Call `get_daytime` after a switch to find out which sky system a world has.
:::

## Frames in every world

Every world has its own [ground frame](../concepts/frames-and-units.md). Its origin is the level's PlayerStart tagged `UAV`, lowered 0.9212 m onto the floor, so `z = 0` is the floor the robots start on. A level without that PlayerStart uses the level origin. `get_world_origin` reports where that origin sits in Unreal coordinates (see [World queries](./world-queries.md)).

## Your own worlds

Any level built with the FlightForge plugin can be loaded by name or package path; it does not need to be in the table. To make a level work fully (ground frame, segmentation, weather, a world name for the ROS node), see [Custom worlds](./custom-worlds.md). For scenes captured as Gaussian splats, see [Gaussian splats](./gaussian-splats.md).
