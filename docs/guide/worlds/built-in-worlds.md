---
title: Built-in worlds
sidebar_position: 1
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

A FlightForge world is an ordinary Unreal level. You load one with the `switch_world` op (`SwitchWorldRequest`), which takes a name from `list_worlds`, a package path, or a short level name that is unique ignoring case. The clients keep no name tables: the names come from the simulator you are connected to.

![Six built-in worlds: desert oasis, airbase, sea cliffs, canyon, forest and open-pit mine.](/img/shots/gallery-worlds.jpg)

*Six built-in worlds (DesertOasis, erding_airbase, EtretatCliffs, dead_spruce_forest, infinite_forest, kayenta_mine) at CINEMATIC quality, each from a 1280x720 or 1600x900 RGB camera on a second x500 near a hovering x500; dead_spruce_forest is the lake shot at 17:15.*

## Switching worlds

<Tabs groupId="client">
<TabItem value="python" label="Python">

```python
from flightforge import Simulator

sim = Simulator()                 # 127.0.0.1, port FLIGHTFORGE_PORT or 8600
worlds = sim.list_worlds()        # .worlds (name, package, display_name), .current, .loading
print([w.name for w in worlds.worlds])

result = sim.switch_world("warehouse")   # returns once the new world ticks
print(result.package, result.removed_robots)
```

</TabItem>
<TabItem value="cpp" label="C++">

```cpp
#include <flight_forge_connector/simulator_client.h>

flightforge::SimulatorClient sim;  // 127.0.0.1:8600
sim.Connect();

const auto worlds = sim.ListWorlds();  // ->worlds (name, package, display_name), ->current, ->loading
const auto result = sim.SwitchWorld("warehouse");  // returns once the new world ticks
if (!result) {
  std::cerr << result.error << "\n";
}
// result->package, result->removed_robots
```

</TabItem>
<TabItem value="ros" label="ROS 2">

```yaml
mrs_uav_flightforge_simulator:
  world_name: "warehouse"   # a name from list_worlds; empty or "current" keeps the loaded world
```

The node waits until `list_worlds` shows a world up and no switch loading, switches if a name is set, and spawns the UAVs only after the switch has answered. A failed switch is fatal: the node logs the names the build has. See [ROS configuration](../../clients/ros/configuration.md).

</TabItem>
</Tabs>

How a switch behaves:

- `switch_world` resolves the name before it touches the level: a package path, an exact short name, or a short name that is unique ignoring case. Anything else is refused as unknown or ambiguous, and the world stays as it was.
- The simulator answers only once the new world's game mode is attached and it has ticked, so the reply means the new world is up. It holds the world for the whole switch: spawn and every other world-changing op queue behind it and then run on the new world. It fails if the load fails or a different map comes up, and gives up after 30 minutes; the clients wait 31 (`switch_timeout` in Python, `SetSwitchTimeout` in C++).
- A client that connects while a switch is under way can read `current` (the world that has begun play) and `loading` (the target of the switch) from `list_worlds`.
- The reply lists the robots that went with the old world in `removed_robots`. A later op on one of them fails with `no robot N: it went with its world when switch_world loaded <package>`. Spawn again in the new world.
- A **name** is a map's short name. Where two maps share a short name, `list_worlds` gives the package path as the name instead.
- A **package path** (anything containing `/`, such as `/Game/Worlds/IndustrialWarehouse/Maps/industrial_warehouse`) always names one map.
- Every switch goes through an empty entry map, which keeps the game thread ticking while the target loads in the background, and then opens the target.
- Either way the new level runs FlightForge's own game mode (`AFlightForgeGameModeBase`), whatever game mode the map itself names.
- A switch starts the new world from scratch: robots (see `removed_robots`), [spawned objects](./scene-editing.md), libraries added with `load_library`, weather, time of day and the [forest settings](./procedural-forest.md) are all gone, and object ids start again at 0. Lockstep, the fixed timestep and time dilation start over too. The TCP connection itself stays open.

## World names

`list_worlds` returns the maps this build can open: the `.umap` files under `/Game` in the editor, and in a package the worlds of the cooked asset registry whose package is mounted. The table below lists the worlds of the reference host project with their short names; what a build offers depends on its cook list, so ask `list_worlds`.

The **Sky** column says what [`set_weather` and `set_daytime`](./weather-and-daytime.md) can drive in that world:

- **UDS**: Ultra Dynamic Sky and Weather. Supports time of day, the animated day cycle, and all weather types.
- **SunSky**: the SunPosition plugin's sky. Supports time of day only.
- **Lights**: the level's own movable lights. Supports time of day only.
- **None**: both ops are refused with `has no sky system`.

| `name` | Map | Description | Sky | Notes |
|---|---|---|---|---|
| `valley` | `Valley` | Outdoor valley landscape with dense foliage | UDS | The most expensive world per camera, because every capture redraws the foliage. See [Performance](../performance.md). |
| `forest` | `Forest` | Static forest | UDS | |
| `infinite_forest` | `infinite_forest` | Unbounded procedural forest generated around the robots | UDS | The only world that uses `set_forest_density` and `set_forest_hilly_level`. See [Procedural forest](./procedural-forest.md). |
| `warehouse` | `Warehouse` | Indoor warehouse | Lights | Weather is refused. |
| `cave` | `cave` | Underground cave | None | The level hides its sun and sky light, so both sky ops are refused. Switching into `cave` from another world has crashed the simulator; starting the simulator directly in `cave` works. |
| `erding_airbase` | `erding_airbase` | Airbase | UDS | Switching **away** from this world has crashed the simulator. Restart the simulator instead of switching out of it. |
| `Temesvar_annotated` | `Temesvar_annotated` | Large outdoor landscape | UDS | |
| `electric_towers` | `electric_towers` | Power transmission towers | UDS | |
| `race_1`, `race_2`, `race_3` | `Race_1`, `Race_2`, `Race_3` | Indoor race courses | Unverified | Check with `get_daytime` after loading. |
| `industrial_warehouse` | `/Game/Worlds/IndustrialWarehouse/Maps/industrial_warehouse` | Industrial warehouse interior | SunSky | Given as a full path because another map differs from it only in case. Lit from inside, so night is not much darker than noon. Weather is refused. |
| `service_tunnel` | `service_tunnel` | Service tunnel | SunSky | Weather is refused. |
| `dead_spruce_forest` | `dead_spruce_forest` | Dead spruce forest | Unverified | Slow to load: a first load has taken over ten minutes. Check its sky with `get_daytime`. |
| `mala_skala` | `mala_skala` | Town | UDS | |
| `kayenta_mine` | `kayenta_mine` | Mine | Unverified | Check with `get_daytime` after loading. |
| `sprind_lab` | `sprind_lab` | Indoor laboratory | None | Both sky ops are refused. |

:::note Which worlds ship
The levels above come from the separate host project; the plugin repository does not contain their maps. Which levels are included therefore depends on the host package's cook list, and no public 1.x host package is currently available to provide a definitive shipping list. **Unverified** means the sky system was not recorded in the world-sky sweep, not that the world has no sky. `switch_world` refuses a name the build does not have. Call `get_daytime` after a switch to find out which sky system a world has.
:::

## Frames in every world

Every world has its own [ground frame](../concepts/frames-and-units.md). Its origin is the level's PlayerStart (the one tagged `UAV` when there are several), lowered 0.9212 m onto the floor, so `z = 0` is the floor the robots start on. A level without a PlayerStart uses the level origin. `get_world_origin` reports where that origin sits in Unreal coordinates (see [World queries](./world-queries.md)).

## Your own worlds

Any level built with the FlightForge plugin can be loaded by name or package path; it does not need to be in the table. To make a level work fully (ground frame, segmentation, weather, a world name for the ROS node), see [Custom worlds](./custom-worlds.md). For scenes captured as Gaussian splats, see [Gaussian splats](./gaussian-splats.md).
