---
title: World queries
sidebar_position: 6
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

Five sim ops read the geometry and labels of the loaded world without a robot or a sensor. They are meant for ground truth: evaluating a map or a planner against the real geometry, finding the floor under a point, or mapping segmentation ids to names.

| Op | Request / reply | Returns | Since |
|---|---|---|---|
| `get_world_origin` | `GetWorldOriginRequest` / `GetWorldOriginResponse` | Where the [ground frame](../concepts/frames-and-units.md#the-ground-frame) origin sits in Unreal coordinates | 1.0 |
| `get_world_mesh` | `GetWorldMeshRequest` / `GetWorldMeshResponse` | The world's static geometry as a triangle soup | 1.0 |
| `get_distance_batch` | `GetDistanceBatchRequest` / `GetDistanceBatchResponse` | Distance from points to the nearest collision surface | 1.0 |
| `get_surface_height` | `GetSurfaceHeightRequest` / `GetSurfaceHeightResponse` | Height of the first surface below each point (per-point `robot_ids` since 1.8) | 1.1 |
| `get_class_map` | `GetClassMapRequest` / `GetClassMapResponse` | The segmentation class tree | 1.0 |

All points and results are in the ground frame, in **metres**, right-handed, z up, unless stated otherwise. Every query runs on the simulator's game thread: it holds up the frame for as long as it takes, so use the large ones between flights, not during one.

A query fails with `no world is loaded` while a [world switch](./built-in-worlds.md#switching-worlds) is in progress.

## World origin

`get_world_origin` returns a `Vec3` in **Unreal centimetres**: the position of the ground frame's origin in the Unreal level. It is the one Unreal-space value on the wire. Use it to turn coordinates read in the Unreal Editor into the ground frame:

```text
ground (m) = ( ue_x - origin_x,  -(ue_y - origin_y),  ue_z - origin_z ) / 100
```

For a level with a PlayerStart (the one tagged `UAV` when there are several) the origin is that PlayerStart's location lowered by 92.12 cm; without one it is `(0, 0, 0)` and the simulator logs a warning. See [Custom worlds](./custom-worlds.md#ground-frame).

<Tabs groupId="client">
<TabItem value="python" label="Python">

```python
from flightforge import Simulator

sim = Simulator()
origin = sim.world_origin()          # numpy array [x, y, z] in Unreal cm
print(origin)
```

</TabItem>
<TabItem value="cpp" label="C++">

```cpp
#include <flight_forge_connector/simulator_client.h>

flightforge::SimulatorClient sim;
sim.Connect();

const auto origin = sim.GetWorldOrigin();   // Expected<Vec3>, Unreal cm
if (origin) {
  std::cout << origin->x << " " << origin->y << " " << origin->z << "\n";
}
```

</TabItem>
</Tabs>

## World mesh

`get_world_mesh` collects the static geometry of the level as one indexed triangle list, for comparing a map built by your SLAM or mapping pipeline with the truth.

| Request field | Unit | Meaning |
|---|---|---|
| `center` | m | Centre of the box to export. |
| `extent` | m | Half-size of the box in x, y, z. If **any** component is 0 or negative the box is ignored and the whole world is exported. |
| `max_triangles` | | Cap on the triangle count; 0 takes the server default of 2 000 000. |

| Reply field | Meaning |
|---|---|
| `vertices` | `Vec3f` positions, float32, ground frame, metres |
| `indices` | `uint32`, three per triangle, indexing `vertices` |
| `truncated` | true if `max_triangles` stopped the export early |
| `source_count` | number of mesh components that contributed |

What is included:

- The highest level of detail (LOD 0) of every visible static mesh component that has collision enabled, including each instance of an instanced component, and landscape height fields.
- Objects spawned with the [scene editor](./scene-editing.md).

What is not:

- Robots, and anything attached to one.
- Meshes with collision switched off (skyspheres and other cosmetic shells), hidden meshes, and BSP brushes.
- Skeletal meshes.

Where a mesh has no CPU copy of its render data (a cooked, packaged build), the simulator falls back to the mesh's collision geometry. That is a simplified version of the visible surface.

<Tabs groupId="client">
<TabItem value="python" label="Python">

```python
from flightforge import Simulator

sim = Simulator()

# 40 m x 40 m x 10 m box around the origin, at most 500 000 triangles
vertices, faces, truncated, sources = sim.world_mesh(
    center=(0.0, 0.0, 5.0), extent=(20.0, 20.0, 5.0), max_triangles=500_000
)
print(vertices.shape, faces.shape, truncated, sources)   # (N, 3) float32, (M, 3) uint32

# the whole world
vertices, faces, truncated, sources = sim.world_mesh()
```

</TabItem>
<TabItem value="cpp" label="C++">

```cpp
const auto mesh = sim.GetWorldMesh({0.0, 0.0, 5.0}, {20.0, 20.0, 5.0}, 500000);
if (mesh) {
  // mesh->vertices: std::vector<std::array<float, 3>>, metres
  // mesh->indices:  std::vector<uint32_t>, three per triangle
  std::cout << mesh->vertices.size() << " vertices, truncated: " << mesh->truncated << "\n";
}

const auto whole = sim.GetWorldMesh();   // any extent <= 0 takes the whole world
```

</TabItem>
</Tabs>

:::note Size
A large world is millions of triangles and tens of megabytes on the wire. Export boxes where you can.
:::

## Distance to the nearest surface

`get_distance_batch` gives the exact Euclidean distance from each query point to the nearest **collision** surface, with no voxel grid in between: the ground truth for an ESDF. It uses the same collision geometry the lidar and rangefinder hit.

| Request field | Default | Unit | Meaning |
|---|---|---|---|
| `points` | | m | `Vec3f` ground-frame points. Between 1 and 2 000 000. |
| `max_radius` | 5 | m | Search radius, must be positive. |
| `tolerance` | 0.001 | m | Accuracy of the answer, clamped to the range 0.0001 m to `max_radius`. |
| `terrain_only` | false | | Only count landscape and actors tagged `terrain`. |

The reply holds one float32 per point, in the order of the request:

| Value | Meaning |
|---|---|
| `0` | The point is inside geometry. |
| `max_radius` | Nothing within `max_radius` (the answer is capped, not infinite). |
| otherwise | Distance in m, to within `tolerance`. |

Robots are ignored. A request outside the point limit, or with a `max_radius` of 0 or less, fails with `get_distance_batch needs 1 to 2000000 points and a positive max_radius`.

The cost is several physics overlap tests per point, so a large batch with a big `max_radius` and a small `tolerance` takes a while (one measured batch took 365 ms). Requests that need no game thread, such as `ping` and `get_time`, are still answered while it runs.

<Tabs groupId="client">
<TabItem value="python" label="Python">

```python
import numpy as np
from flightforge import Simulator

sim = Simulator()

xs, ys = np.meshgrid(np.arange(-10, 10, 0.5), np.arange(-10, 10, 0.5))
points = np.column_stack([xs.ravel(), ys.ravel(), np.full(xs.size, 1.5)])   # a slice at z = 1.5 m

d = sim.distance_batch(points, max_radius=3.0, tolerance=0.01)   # (N,) float32 m
inside = d == 0.0
clear = d >= 3.0
```

</TabItem>
<TabItem value="cpp" label="C++">

```cpp
std::vector<std::array<float, 3>> points = {{0.f, 0.f, 1.5f}, {4.f, 2.f, 1.5f}};

const auto d = sim.GetDistanceBatch(points, /*max_radius=*/3.0, /*tolerance=*/0.01);
if (d) {
  for (float distance : *d) {   // std::vector<float>, metres
    std::cout << distance << "\n";
  }
}
```

</TabItem>
</Tabs>

## Surface height

`get_surface_height` answers "how high is the ground under here": for each point it traces straight down and returns the height of the first upward-facing surface it meets. The ROS node uses it every step to land UAVs on floors, boxes, rooftops and slopes (see [ROS configuration](../../clients/ros/configuration.md)).

| Request field | Default | Meaning |
|---|---|---|
| `points` | | `Vec3` ground-frame points in m, at most **100 000** per request. |
| `ignore_robots` | true | Leave every robot out of the trace, so a robot never reads itself or another robot as ground. |
| `robot_ids` | empty | Since 1.8. One robot id per point, `-1` for none: each point leaves out only its own robot and counts every other robot as surface. Overrides `ignore_robots`. An unknown id, or a count that differs from `points`, fails the request. |

The reply `heights` holds one float64 per point, in m (ground frame, so 0 is the floor at the origin), in request order.

Rules:

- **What counts as a surface.** Whatever blocks a robot's airframe, the same simple collision geometry the robot's own movement is checked against. It is not the render mesh, and a thin visual-only object does not count.
- **NaN means no ground.** Nothing was found below the point within 10 km (a hole in the world, or a point outside the level).
- **The point's z is where the trace starts.** For a slab from 1.9 to 2.1 m over a floor: start above 2.1 m and the answer is the slab top at 2.1 m; start at 2.0 m **inside** the slab and the slab is skipped as penetrating geometry, so the trace continues to the floor; start below 1.9 m and it also finds the floor unless something else intervenes. Choose z at the robot's own height to pick the right floor.
- **A NaN z starts at the top of the world** (10 km up), so it finds the highest surface, a roof first.
- **Geometry the trace starts inside, and back faces, are skipped.** A point inside a box reads the surface below the box, up to eight overlapping or hollow pieces deep.
- **A batch costs one game-thread hop.** It waits for the next frame, so the cost grows with the frame time: a five-point batch took about 2 ms at 550 fps.

The Python method also accepts `(N, 2)` points: the z is then NaN. The C++ method takes `Vec3`, and a NaN z is written explicitly.

<Tabs groupId="client">
<TabItem value="python" label="Python">

```python
import numpy as np
from flightforge import Simulator

sim = Simulator()

# under each point's own height
h = sim.surface_height([(0.0, 0.0, 3.0), (4.0, 2.0, 3.0)])   # (N,) float64 m, NaN where nothing is below

# highest surface above (x, y): no z
roof = sim.surface_height([(0.0, 0.0), (4.0, 2.0)])

# count robots as ground too
h = sim.surface_height([(0.0, 0.0, 5.0)], ignore_robots=False)

# robot 0 under its own point, robot 1 under the second; each sees the other as ground
h = sim.surface_height([(0.0, 0.0, 3.0), (4.0, 2.0, 3.0)], robot_ids=[0, 1])
```

</TabItem>
<TabItem value="cpp" label="C++">

```cpp
#include <cmath>

std::vector<flightforge::Vec3> points = {{0.0, 0.0, 3.0}, {4.0, 2.0, std::nan("")}};

const auto h = sim.GetSurfaceHeight(points, /*ignore_robots=*/true);
const auto per_robot = sim.GetSurfaceHeight(points, std::vector<int32_t>{0, 1});  // one robot id per point, -1 for none
if (h) {
  for (double height : *h) {   // metres; NaN where there is no surface
    if (std::isnan(height)) {
      std::cout << "no ground\n";
    }
  }
}
```

</TabItem>
</Tabs>

:::note Water
`get_surface_height` does not model a water surface. A mode for it is planned, with no date.
:::

## Class map

`get_class_map` returns the tree of segmentation classes the loaded world is labelled with. Segmentation images and lidar labels carry the selected registered class id, which can be an internal node if a rule or nearest folder ancestor selects it. The class map lets you collapse those ids to a coarser level (`tree` instead of `conifer`) without re-rendering; already-shallower ids stay unchanged.

| Reply field | Meaning |
|---|---|
| `classes` | `ClassEntry` list: `id`, `parent_id` (0 at the top level), `path` such as `vegetation/tree/conifer` |
| `hash` | A 64-bit hash of `id=path;` strings; detects id/path changes, but excludes `parent_id`, so parent-only changes leave it unchanged |

Ids are fixed once assigned, so a dataset recorded with id 12 means the same class in later versions. The tree comes from the project's class file; how to extend it is in [Custom worlds](./custom-worlds.md#segmentation-classes). A missing tagger answers with an empty list and hash 0. An existing tagger with an empty class list also returns an empty list, but its hash is the FNV-1a offset basis `14695981039346656037`, not 0.

<Tabs groupId="client">
<TabItem value="python" label="Python">

```python
import numpy as np
from flightforge import Simulator

sim = Simulator()
classes = sim.class_map()     # {id: {"path": "vegetation/tree/conifer", "parent_id": 11}, ...}

uav = sim.spawn_robot((0.0, 0.0, 2.0), "x500")
instance_ids, class_ids, stamp = uav.panoptic()

top = sim.collapse_classes(class_ids, depth=1)   # selected ids -> top level (terrain, vegetation, ...)
```

</TabItem>
<TabItem value="cpp" label="C++">

```cpp
const auto map = sim.GetClassMap();   // Expected<wire::GetClassMapResponseT>
if (map) {
  for (const auto& entry : map->classes) {
    std::cout << entry->id << " " << entry->path << " (parent " << entry->parent_id << ")\n";
  }
}
```

</TabItem>
</Tabs>

See [Segmentation](../sensors/segmentation.md) for the sensors that emit these ids.
