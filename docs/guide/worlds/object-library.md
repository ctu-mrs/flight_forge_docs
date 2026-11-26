---
title: Object library and assets
sidebar_position: 5
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

The `asset` field of a [scene YAML](../../api/scene-yaml.md) object can name three kinds of things:

- **assets cooked into the simulator**: Blueprints and static meshes, by Unreal package path;
- **glTF models on disk** (`.glb`, `.gltf`), imported while the simulator runs, so a packaged simulator can place content it was never built with;
- **library objects** (`lib:<library>/<id>`): glTF models or cooked assets from a catalogue that adds a class, a description, a thumbnail, a real-world scale and a base height to each object.

Two ops list what is available:

- `list_assets` lists raw names.
- `list_library` searches the catalogue. The in-game [scene editor](./scene-editing.md#the-in-game-scene-editor) browses the same catalogue.

## `list_assets`

`ListAssetsRequest`:

| Field | Meaning |
|---|---|
| `path_prefix` | An Unreal package path, searched recursively. Empty means `/Game`. |
| `name_filter` | A case-insensitive substring of the asset name. |

The reply `ListAssetsResponse` carries `assets` (strings) and `truncated`. It lists:

1. **Static meshes and Blueprints under `path_prefix`**, as object paths, for example `/Game/Props/SM_Crate.SM_Crate`. Blueprints are listed without the `_C` suffix, and levels are skipped. Each path can be used directly as `asset`.
2. **glTF files** under `<project dir>/FlightForge`, searched recursively, by bare file name without extension. That is the default model directory of `spawn_objects_from_yaml`, so the bare name can be used as `asset` too.

The list stops at 5000 names; `truncated` is true when more matched. A packaged simulator only contains the assets that were cooked into it.

<Tabs groupId="client">
<TabItem value="python" label="Python">

```python
names, truncated = sim.assets(path_prefix="/Game/Worlds/Warehouse", name_filter="gate")
```

</TabItem>
<TabItem value="cpp" label="C++">

```cpp
if (const auto list = sim.ListAssets("/Game/Worlds/Warehouse", "gate")) {
  for (const auto& name : list->assets) std::cout << name << "\n";
  if (list->truncated) std::cout << "...\n";
}
```

</TabItem>
</Tabs>

## Object libraries

A library is a named set of objects. Every world always has the library `project`, which holds every static mesh and Blueprint under `/Game`. Its objects are spawned by their object path and have `runtime` set to false. You add more libraries from YAML manifests or directories of glTF files.

### Loading a library

A library is loaded from a path on the **simulator's** machine, in one of three ways:

- **At world start.** Every `*.yaml` file in `<project dir>/FlightForge/Libraries/` is loaded.
- **From the command line.** Pass `-FlightForgeLibrary=<path>[,<path>...]` when starting the simulator. Each path is a manifest or a directory.
- **At runtime** with `load_library` (`LoadLibraryRequest.path`). The reply's `count` is the number of objects loaded.

Loading a library with the same name as an existing one replaces it. A path with no objects fails (`no objects in <path>`), as does a manifest entry without `id` or `asset`.

:::caution Libraries are per world
Libraries loaded with `load_library` are lost on a [world switch](./built-in-worlds.md#switching-worlds); load them again in the new world. The startup and command-line libraries are reloaded automatically for every world.
:::

### Directory libraries

A directory becomes a library named after the directory. Every `.glb` / `.gltf` file below it, searched recursively, is one object:

| Field | Value |
|---|---|
| `id` | The file's path relative to the directory, without extension, for example `crates/crate_small` |
| `object_class` | The name of the folder that holds the file, for example `crates` |
| `spawn_name` | `lib:<directory name>/<id>` |
| scale, base | 1 and 0: the model is used as it is |

### Manifest libraries

A manifest is a YAML file that describes each object:

```yaml
name: props                  # library name; default: the manifest's file name without extension
root: /data/props            # base for relative asset and thumbnail paths; default: the manifest's directory
objects:
  - id: crate_small                    # required, unique within the library
    asset: crates/crate_small.glb      # required: a glTF path (relative to root) or an Unreal object path
    class: crate                       # free text, used for browsing and search
    description: small wooden crate
    license: CC-BY-4.0
    thumbnail: thumbs/crate_small.png  # image shown in the in-game browser
    scale: 0.01                        # applied when a scene gives no scale (default 1)
    height: 0.45                       # m, informational (default 0)
    base_z: 0.225                      # m at scale 1: how far the origin sits above the lowest point (default 0)
```

What `scale` and `base_z` do when the object is spawned:

- **`scale`.** Use it for models authored in other units. A model in centimetres needs `scale: 0.01`. It is the default scale whenever a scene entry has no `scale`.
- **`base_z`.** It makes `position` name the object's **base** instead of its origin. A scene entry with `z: 0` stands the object on the floor, whatever its origin. The offset is multiplied by the object's z scale. `list_spawned_objects`, `move_spawned_object` and `export_scene` use the same base point.

:::caution Unit-scale round trip
If the library's default scale is not 1 but the object's current scale is exactly 1 (for example after `move_spawned_object` resets it), export omits `scale`. Re-spawning then uses the library default rather than preserving the unit-scale object. Add `scale: [1, 1, 1]` explicitly to that exported entry before re-spawning.
:::

The library's `class` is only for browsing. It does not set the [segmentation class](../sensors/segmentation.md); use `class` or `stencil` in the scene entry for that.

### `list_library`

`ListLibraryRequest`:

| Field | Default | Meaning |
|---|---|---|
| `library` | `""` | Exact library name. Empty matches all libraries. |
| `object_class` | `""` | Exact class, case-insensitive. Empty matches all classes. |
| `filter` | `""` | Words separated by spaces. Every word must appear, case-insensitively, in the object's id, class or description. |
| `offset` | 0 | Index of the first match to return |
| `limit` | 200 | Page size, at most 2000 |

The reply `ListLibraryResponse` has `objects` (one page of `LibraryObject`) and `total` (the number of all matches). Each `LibraryObject` carries:

| Field | Meaning |
|---|---|
| `library`, `id` | Where the object comes from |
| `spawn_name` | The string to put in a scene's `asset` field |
| `object_class`, `description`, `license` | From the manifest |
| `thumbnail` | A path on the simulator's machine |
| `scale` | Default scale |
| `height_m` | Height in metres, from the manifest |
| `runtime` | True for library objects, false for the `project` library's cooked assets |

<Tabs groupId="client">
<TabItem value="python" label="Python">

```python
count = sim.load_library("/data/props/props.yaml")
page, total = sim.library(filter="wooden crate", limit=20)
for obj in page:
    print(obj.spawn_name, obj.object_class, obj.height_m)

sim.spawn_objects(f"""
objects:
  - asset: {page[0].spawn_name}
    position: [3.0, 0.0, 0.0]   # stands on the floor thanks to base_z
""")
```

</TabItem>
<TabItem value="cpp" label="C++">

```cpp
if (const auto count = sim.LoadLibrary("/data/props/props.yaml"); !count) {
  std::cerr << count.error << "\n";
}
const auto page = sim.ListLibrary("props", "", "wooden crate", 0, 20);
if (page) {
  for (const auto& obj : page->objects) {   // wire::LibraryObjectT
    std::cout << obj.spawn_name << " " << obj.object_class << "\n";
  }
}
```

</TabItem>
<TabItem value="ros" label="ROS 2">

```yaml
mrs_uav_flightforge_simulator:
  libraries: ["/data/props/props.yaml", "/data/more_models/"]   # manifests or directories
```

The node loads its libraries at startup, before its `scene_files`. If a library fails to load, the node stops.

</TabItem>
</Tabs>

## Loading glTF models at runtime

When an `asset` resolves to a glTF file (see [asset names](../../api/scene-yaml.md#asset-names)), the simulator imports it with the bundled glTFRuntime plugin.

- **One mesh per file.** The whole first scene of the file becomes a single static mesh, with every node's transform applied. Meshes that contain line or point primitives are skipped, and the rest of the model still loads.
- **Collision.** Collision is built from the mesh itself (complex collision used as simple), so lidar, collision checks and [world queries](./world-queries.md) see the real shape. If collision cooking fails, the object is placed without collision and a warning is logged.
- **Off the game thread.** Parsing, mesh building and collision cooking run in the background, with up to half the CPU cores (2 to 8) importing at a time. The simulator keeps ticking and rendering. The `spawn_objects_from_yaml` reply waits until every model of the request is in.
- **Limits.** One model may take at most 120 s and one request at most 300 s. A model that fails or times out fails the whole request (see [all or nothing](../../api/scene-yaml.md#spawning-is-all-or-nothing)).
- **Caching.** Each file is imported once per world; later spawns of the same path reuse the mesh.
- **Scale.** To correct a model's size, set `scale` in the scene entry, or set it once in a library manifest.

## Robot models from glTF files

A robot's frame name can also refer to a glTF file instead of a cooked mesh. This lets a packaged simulator spawn airframes it was not built with.

When a robot is spawned with a `name` that is not a built-in frame, the simulator searches for `<name>.glb` / `<name>.gltf`, or the same inside a `<name>/` folder, in:

1. `<project dir>/FlightForge/Models`
2. the plugin's `Content/ExternalModels` folder, which holds the examples `drone10` and `drone20`

If the name is found nowhere, the robot falls back to the `x500` frame and an error is logged.

A YAML file with the same base name next to the model (`drone10.glb` → `drone10.yaml`) adds spinning propellers. It is read as an `FExternalModelConfig`:

```yaml
propeller_mesh: /FlightForgePlugin/Meshes/Propellers/propeller_X500.propeller_X500   # optional, this is the default
propellers:
  - name: prop_1
    location: [0.27928, -0.291396, 0.0078]   # m, in the model's frame, x forward, y left, z up
    orientation: [0, 0, 0]                    # deg [roll, pitch, yaw]; "rotation" is accepted too
    scale: [1, 1, 1]
```

How the sidecar is read:

- **Required fields.** None; every field is optional.
- **Default names.** A propeller without `name` is called `Propeller_<index>`.
- **Alternate layout.** A bare top-level sequence is also accepted; its first nested sequence is taken as the propeller list.
- **Missing sidecar.** The model loads without propellers and a warning is logged.

For robot descriptions in general, see [Robots](../concepts/robots.md) and the [robot description reference](../../api/robot-description.md).
