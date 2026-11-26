---
title: Scene editing
sidebar_position: 4
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

You can add objects to a running world, move them, remove them and save the arrangement as a [scene YAML](../../api/scene-yaml.md) document that recreates it later. There are two ways to do it:

![Spawned engine primitives and a rock patch standing on an airfield apron.](/img/shots/scene-objects.jpg)

*erding_airbase at 15:30, HIGH quality, eight objects placed with spawn_objects (Cube, Cylinder, Sphere, Cone and four project-library rocks and stones, of which the rock patch is clearly visible), seen by a 1600x900, 75 degree RGB camera.*

- **Over the API**, from any client. This is the reproducible way: a scene in version control, re-spawned at the start of every experiment.
- **By hand, in the simulator window**, with the built-in scene editor: an object browser, a placement tool and a move/rotate gizmo. It ships in the packaged simulator and needs no Unreal Editor.

Both edit the same set of **spawned objects**. Objects that are part of the level itself cannot be moved or removed.

## The ops

All of these are sim ops. Positions are in the [ground frame](../concepts/frames-and-units.md), in metres, with orientations as unit quaternions (x, y, z, w).

| Op | Request → reply | What it does |
|---|---|---|
| `spawn_objects_from_yaml` | `yaml` → `object_ids` | Places the objects of a scene YAML document, all or nothing, and returns their ids in document order. |
| `list_spawned_objects` | → `objects` | Returns every spawned object: `id`, `asset`, `stencil` (its segmentation class id), current `pose` and `scale`. |
| `move_spawned_object` | `object_id`, `pose`, `scale` → | Teleports an object. A missing `scale` resets it to 1. |
| `remove_spawned_object` | `object_id` → `removed_count` | Removes one object. A negative id removes all of them. |
| `export_scene` | → `yaml` | Writes the current spawned objects as a scene YAML document. |
| `list_assets` | `path_prefix`, `name_filter` → `assets`, `truncated` | Lists names you can use as `asset`. See [Object library](./object-library.md). |

Things to know:

- **Ids.** Object ids are integers counted from 0 in each world, and an id is never reused. Removing an id that does not exist fails with `no spawned object N`. Removing all objects never fails, even when there is nothing to remove.
- **Lifetime.** Spawned objects live as long as the world. A [world switch](./built-in-worlds.md#switching-worlds) removes them, and they survive a client disconnecting. Before loading its `scene_files`, the ROS node requests removal of all spawned objects but ignores the request's result; normally this prevents duplicates on restart, but a failed removal can leave earlier objects in place.
- **Library objects.** For [library objects](./object-library.md), `pose` refers to the object's base, as it does in the YAML.
- **Round-trip scale limitation.** If a library has non-unit default `scale` but an object's current scale is exactly 1, `export_scene` omits `scale` and re-spawning reapplies the library default. The original arrangement is not preserved in this case. Add `scale: [1, 1, 1]` to that object in the exported YAML before re-spawning; see the full [round-trip limits](../../api/scene-yaml.md#what-export_scene-writes).
- **Collisions.** A spawned object is placed even if it overlaps other geometry or a robot.
- **glTF models.** A spawn of on-disk glTF models replies only once the models have been imported and their collision built. The import runs off the game thread, so sensors keep rendering while you wait.

## Building, editing and saving a scene

<Tabs groupId="client">
<TabItem value="python" label="Python">

```python
import math
from flightforge import Pose, Simulator

sim = Simulator()

scene = """
frame: ground
objects:
  - asset: /Engine/BasicShapes/Cube
    position: [4.0, 0.0, 0.5]
    orientation: [0, 0, 30]
  - asset: /Engine/BasicShapes/Cylinder
    position: [6.0, 2.0, 0.5]
    class: structure
"""
ids = sim.spawn_objects(scene)          # [0, 1]

objects = sim.objects()                 # {id: {asset, stencil, pose, position, orientation, scale}}
cube = objects[ids[0]]
lifted = Pose(cube["position"] + [0.0, 0.0, 1.0], cube["orientation"])
sim.move_object(ids[0], lifted, scale=cube["scale"])   # pass the scale, or it resets to 1

with open("scene.yaml", "w") as f:
    f.write(sim.export_scene())

sim.remove_object(ids[1])               # raises FlightForgeError for an unknown id
print(sim.clear_objects(), "objects removed")

with open("scene.yaml") as f:
    sim.spawn_objects(f.read())         # the same scene again
```

The connector ships this loop as `python/examples/scene_editor.py`.

</TabItem>
<TabItem value="cpp" label="C++">

```cpp
#include <flight_forge_connector/simulator_client.h>

flightforge::SimulatorClient sim;
sim.Connect();

const auto ids = sim.SpawnObjectsFromYaml(R"(
frame: ground
objects:
  - asset: /Engine/BasicShapes/Cube
    position: [4.0, 0.0, 0.5]
    orientation: [0, 0, 30]
)");
if (!ids) {
  std::cerr << ids.error << "\n";   // "spawned nothing: could not place objects[0] ..."
  return 1;
}

const int cube = ids->front();
sim.MoveSpawnedObject(cube, flightforge::Pose::At(4.0, 0.0, 1.5, M_PI / 6));  // yaw in rad

for (const auto& object : *sim.ListSpawnedObjects()) {
  std::cout << object.id << " " << object.asset << " z=" << object.pose.position.z << "\n";
}

const auto yaml = sim.ExportScene();      // Expected<std::string>
sim.RemoveSpawnedObject(cube);            // Expected<int>, the count removed
sim.RemoveAllSpawnedObjects();
```

</TabItem>
<TabItem value="ros" label="ROS 2">

The node places scene files once at startup, after it has loaded its libraries and before it spawns the UAVs:

```yaml
mrs_uav_flightforge_simulator:
  # scenes exported by the simulator; z = 0 is the floor unless a file sets its own frame
  scene_files: ["/path/to/scene.yaml"]
  # libraries the scenes name as lib:<library>/<id>
  libraries: ["/path/to/my_library.yaml"]
```

Relative `scene_files` paths start from the directory the node was launched in. The node requests removal of all previously spawned objects first but ignores that request's return status, so a failed removal can leave duplicates. If a scene file itself fails to load, the node stops. See [ROS configuration](../../clients/ros/configuration.md).

</TabItem>
</Tabs>

## Scenes that load with a level

A level can carry its own extra objects without being rebuilt. Place an `ASpawningObjectManager` actor in the level. At BeginPlay it reads a scene YAML file and spawns it:

| Property | Default | Meaning |
|---|---|---|
| `SpawnConfigPath` | `FlightForge/spawn_config.yaml` | Path to the scene file. A relative path is relative to the project directory. A missing file is not an error. |
| `bApplyOnBeginPlay` | true | Set false to disable the actor. |

Inside that file, relative `model_paths` are relative to the file, and a file without `model_paths` searches its own directory. The objects it places are ordinary spawned objects: they appear in `list_spawned_objects` and in exports, and can be moved and removed.

## The in-game scene editor

Press **Tab** in the simulator window to open the editor. It opens on any world while the simulator runs with a window and a game viewport. It keeps working while [lockstep](../concepts/time-and-lockstep.md) holds the world paused.

### Object browser

The panel on the left shows every object you can place. That is the project's own assets (as library `project`) plus every loaded [object library](./object-library.md), drawn as tiles with thumbnails where the library provides them.

- **Search.** Type in the search box. Each word must appear in an object's id, class or description.
- **Filter.** Narrow the list with the **library** and **class** drop-downs. Each class shows its object count.
- **Status.** The footer shows the current selection, the snap setting, the number of edits you can undo, and messages such as the path a scene was saved to.

### Placing

Click a tile to pick an object. It follows the mouse cursor, resting with the bottom of its bounding box on whatever surface is under the cursor.

| Input | Action |
|---|---|
| Mouse wheel | Turn the object in 15° steps |
| Left click | Drop it |
| Shift + left click | Drop it and keep placing another of the same object |
| Esc | Cancel |

The drop is grounded on the object's bounds, not its pivot, so models whose origin lies far from their geometry still land on the surface.

### Selecting and moving

Click a spawned object to select it. A yellow box and a gizmo appear: three arrows along the ground frame's axes (red +x forward, green +y left, blue +z up) and a cyan ring at the object's base.

| Input | Action |
|---|---|
| Drag the object | Slide it over the surfaces under the cursor |
| Drag an arrow | Move along that axis |
| Drag the ring | Turn about the vertical axis through the bounds centre |
| Mouse wheel | Turn by 15° |
| **G** | Toggle snapping: 0.25 m for moves, 15° for turns. On by default. |
| **Del** | Remove the selected object |
| **Ctrl+D** | Duplicate: start placing a copy with the same heading |
| **Ctrl+Z** | Undo (up to 200 edits; wheel turns of one object within 0.8 s count as one edit) |
| **Ctrl+Y** or **Ctrl+Shift+Z** | Redo |
| **Ctrl+S** | Save the scene |
| **Esc** | Cancel the current placement or drag, else deselect, else close the editor |
| Hold right mouse button | Look around |
| **W A S D**, **Q / E** | Fly the camera |
| **Tab** | Close the editor |

Undoing a removal spawns the object again, under a new id.

### Saving

**Ctrl+S** writes the result of `export_scene` to `Saved/FlightForge/Scenes/scene_YYYYMMDD_HHMMSS.yaml` under the project directory, in the ground frame. The footer shows the full path. Each save writes a timestamp-named file and normally creates a new one, but filenames have only one-second resolution and no uniqueness check: multiple saves within one second can overwrite the earlier file. Load the file with `spawn_objects_from_yaml`, the ROS node's `scene_files`, or an `ASpawningObjectManager`.

:::note Limits of the in-game editor
- Only spawned objects can be selected. Actors that are part of the level cannot be edited.
- There is one selection at a time; multi-select is not supported.
- Dropping and dragging do not check for collisions, so objects can be placed inside each other or inside a robot.
- Saving always writes a timestamp-named file, and you cannot choose the path. Two saves within one second can overwrite the same file.
:::

## Segmentation of spawned objects

A spawned object gets a segmentation class like any other actor, from the world's tagging rules. To fix the class yourself, set `class` (a class-tree path) or `stencil` (a class id) on the object in the YAML; either one overrides the rules. `list_spawned_objects` and `export_scene` report the class id each object carries. Exports write it back as `stencil`, so a re-spawned scene keeps its labels. See [Segmentation](../sensors/segmentation.md).
