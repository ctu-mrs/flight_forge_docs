---
title: Procedural forest
sidebar_position: 3
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

`infinite_forest` (level `infinite_forest`) is a forest with no edge. It is not a fixed map: terrain and trees are generated in square tiles around every robot as they move. Two sim ops tune the generator:

![Aerial view of a procedurally generated pine forest on rolling terrain.](/img/shots/forest-aerial.jpg)

*infinite_forest at 16:45, HIGH quality, set_forest_density 2 and set_forest_hilly_level 3, from a 1600x900, 75 degree RGB camera 45 m above the ground.*

- `set_forest_density` (`SetForestDensityRequest`, field `level`)
- `set_forest_hilly_level` (`SetForestHillyLevelRequest`, field `level`)

The world uses Ultra Dynamic Sky, so [weather and time of day](./weather-and-daytime.md) work there as well.

## How the forest is generated

- **Tiles.** The forest is made of tiles 50 m × 50 m. Around each robot, and around the free-flying spectator camera, the generator keeps a 5 × 5 block of tiles (250 m × 250 m, the current tile plus two in every direction). Tiles that no robot is near any more are destroyed, and a tile created again later is regenerated.
- **Terrain.** The ground of each tile is a mesh built from fractal Perlin noise. The noise has a feature size of about 100 m; the hilliness setting scales its height.
- **Trees.** Vegetation is scattered on the terrain by a PCG graph. The density setting chooses which band of the graph's density values is kept.
- **Reaction to settings.** The generator reads both settings on every tick and applies a change to every live tile.
  - A hilliness change rebuilds the terrain mesh of every live tile.
  - A density change re-runs the vegetation scatter.

## Settings

| Op | Range | Default | Meaning |
|---|---|---|---|
| `set_forest_density` | 1–10 | 5 | Tree density. The ROS node's configuration documents 1 as the most cluttered and 10 as the least. |
| `set_forest_hilly_level` | 1–5 | 3 | Terrain relief, from 1 (flat) to 5 (most hilly). See the table below. |

A value outside the range is accepted by the simulator but ignored by the generator. An out-of-range density falls back to level 4, an out-of-range hilliness to level 3.

| Hilly level | Height scale of the noise | Terrain height |
|---|---|---|
| 1 | 0 | flat |
| 2 | 5 m | ±5 m at most |
| 3 | 10 m | ±10 m at most |
| 4 | 50 m | ±50 m at most |
| 5 | 100 m | ±100 m at most |

The density levels select these bands of the PCG density value:

| Density level | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|---|---|---|---|---|---|---|---|---|---|---|
| Band | 0.50–0.51 | 0.50–0.52 | 0.50–0.53 | 0.50–0.54 | 0.50–0.55 | 0.40–0.60 | 0.30–0.70 | 0.20–0.80 | 0.10–0.90 | 0.00–1.00 |

A band is a filter on the PCG graph's density value, not a direct trees-per-hectare setting. The resulting tree count depends on the PCG graph and content in the host project, which are not part of the plugin repository; measure a specific host content version if you need a numerical trees-per-hectare figure.

## Using it

Set both values **after** the world has loaded and **before** you spawn robots. A [world switch](./built-in-worlds.md#switching-worlds) creates a new game mode, which starts again from the defaults (5 and 3). A hilliness change under a robot that is already flying moves the ground under it.

<Tabs groupId="client">
<TabItem value="python" label="Python">

```python
from flightforge import Simulator

sim = Simulator()
sim.switch_world("infinite_forest")
sim.set_forest_density(3)
sim.set_forest_hilly_level(2)

robot = sim.spawn_robot((0.0, 0.0, 2.0))
```

</TabItem>
<TabItem value="cpp" label="C++">

```cpp
flightforge::SimulatorClient sim;
sim.Connect();
sim.SwitchWorld("infinite_forest");
sim.SetForestDensity(3);
sim.SetForestHillyLevel(2);
```

</TabItem>
<TabItem value="ros" label="ROS 2">

```yaml
mrs_uav_flightforge_simulator:
  world_name: "infinite_forest"
  forest_density: 6       # 1 [high clutter] to 10 [low]
  forest_hilly_level: 3   # 1 [flat] to 5 [most hilly]
```

The node sends both settings only when `world_name` is `infinite_forest`, after the switch and before it spawns the UAVs.

</TabItem>
</Tabs>

:::note
In every other world, both ops succeed and change nothing. The values are stored on the game mode, and only the procedural forest's generator reads them.
:::

## Ground truth in a generated world

The forest changes as robots move, so ground truth is only valid for the tiles that exist when you query it.

- **Terrain height.** [`get_surface_height`](./world-queries.md#surface-height) traces collision, so it finds the generated ground.
- **World mesh.** [`get_world_mesh`](./world-queries.md#world-mesh) exports static meshes and landscapes only. The generated terrain is a procedural mesh, so it is **not** in the export.
