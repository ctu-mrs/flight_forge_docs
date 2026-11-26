---
title: Scene YAML
sidebar_position: 8
---

A **scene YAML** document (a "spawn config") lists objects to place in the running world. The same format is used in four places:

- `spawn_objects_from_yaml` (`SpawnObjectsFromYamlRequest.yaml`) reads it.
- `export_scene` (`ExportSceneResponse.yaml`) writes it.
- The in-game scene editor's Ctrl+S writes it.
- The level actor `ASpawningObjectManager` reads it from a file.

An exported document re-spawned with `spawn_objects_from_yaml` recreates the scene. See [Scene editing](../guide/worlds/scene-editing.md) for the workflow.

## Full example

```yaml
frame: ground                 # ground (default) or unreal

search_paths:                 # package paths tried for a bare asset name
  - /Game/Worlds/Warehouse/Blueprints/
  - /FlightForgePlugin/Meshes/

model_paths:                  # directories searched for .glb / .gltf files
  - models/

origin_offset: [10.0, 0.0, 0.0]   # added to every position, here in m

objects:
  # a cooked Blueprint found through search_paths
  - asset: BP_a2rl_gate_slim
    position: {x: 5.0, y: 0.0, z: 0.0}
    orientation: {roll: 0, pitch: 0, yaw: 90}

  # an explicit package path, no search
  - asset: /Engine/BasicShapes/Cube
    position: [2.0, -1.0, 0.5]
    orientation: [0, 0, 45]
    scale: [0.5, 0.5, 1.0]
    class: prop/box             # segmentation class by tree path

  # a glTF model loaded from disk at runtime
  - asset: my_barrier.glb
    position: [18.0, 2.5, 0.0]
    orientation: [0, 0, 0]
    scale: 1.5                  # a single number scales uniformly

  # an object from a loaded library, placed on its base
  - asset: lib:props/crates/crate_small
    position: [4.0, 3.0, 0.0]
    stencil: 12                 # explicit segmentation class id
```

## Top-level keys

| Key | Type | Default | Meaning |
|---|---|---|---|
| `objects` | sequence | **required** | The objects to place, in order. A document without an `objects` sequence is rejected. |
| `frame` | string | `ground` | The frame of every `position`, `orientation` and `origin_offset`. See [Frames](#frames). |
| `search_paths` | sequence of strings | none | Unreal package paths (`/Game/...`, `/FlightForgePlugin/...`, `/Engine/...`) tried, in order, when an `asset` is a bare name. With none, a bare name can only match a glTF file. |
| `model_paths` | sequence of strings | see below | Filesystem directories on the **simulator's** machine searched for `.glb` / `.gltf` files. |
| `origin_offset` | vector | `[0, 0, 0]` | Added to every object's `position` before conversion, in the units of `frame`. |

How `model_paths` defaults and relative paths resolve depends on where the document comes from:

| Source | Relative `model_paths` are relative to | When `model_paths` is absent |
|---|---|---|
| `spawn_objects_from_yaml` | the simulator's project directory | `<project dir>/FlightForge` |
| a file read by `ASpawningObjectManager` | the directory of that file | the directory of that file |
| the in-game editor | (not applicable) | `<project dir>/FlightForge` |

The project directory is the Unreal project's directory (`FPaths::ProjectDir()`). In a packaged simulator it is the folder named after the project, inside the package.

## Object keys

| Key | Type | Default | Meaning |
|---|---|---|---|
| `asset` | string | **required** | What to place. See [Asset names](#asset-names). |
| `position` | vector `x, y, z` | `[0, 0, 0]` | Where the object goes, in the units of `frame`. For a library object this is the object's base; otherwise it is the asset's pivot. |
| `orientation` | vector `roll, pitch, yaw` | `[0, 0, 0]` | Degrees. See [Frames](#frames) for the convention. |
| `scale` | vector `x, y, z`, or one number | `[1, 1, 1]`, or the library's `scale` for a library object | Scale per axis of the asset's local frame. A single number scales all three axes. |
| `class` | string | none | Segmentation class, as a class-tree path (`prop/box`, any case) or a bare id (`"62"`). It is used only when `stencil` is absent. A class that is not in the world's class tree is ignored with a warning, and the object is classified automatically. |
| `stencil` | integer | none (automatic) | Segmentation class id, forced on the object. Overrides `class` and every tagging rule. Also written to the custom-depth stencil, so keep it within 0–255. |

Without `class` or `stencil`, an object is classified by the world's tagging rules like any level actor. See [Segmentation](../guide/sensors/segmentation.md).

### Vectors

Each vector can be written in any of three forms:

```yaml
position: [1.0, 2.0, 0.5]                     # a sequence of three numbers
position: {x: 1.0, y: 2.0, z: 0.5}             # a mapping; missing keys keep their default
orientation: {roll: 0, pitch: 0, yaw: 90}     # orientation uses roll / pitch / yaw
scale: 2                                       # a single number repeats on all three axes
```

`origin_offset` and `position` use the keys `x`, `y` and `z`. `orientation` uses `roll`, `pitch` and `yaw`. `scale` uses `x`, `y` and `z`. The scalar form is accepted for **every** vector field and repeats the number on all three components, not only for `scale` (for example `position: 1.0` means `[1.0, 1.0, 1.0]`).

## Frames

| `frame` | Positions and `origin_offset` | `orientation` |
|---|---|---|
| `ground` (default) | Metres in the [ground frame](../guide/concepts/frames-and-units.md): right-handed, x forward (Unreal +X), y left (Unreal −Y), z up, origin on the floor under the level's `UAV` PlayerStart. | Degrees: `roll` about x, `pitch` about y, `yaw` about z, applied yaw, then pitch, then roll (the ROS RPY convention). Positive yaw turns counter-clockwise seen from above. |
| `unreal` | Absolute Unreal centimetres, left-handed | Degrees, read straight into an Unreal rotator: `roll` = Roll, `pitch` = Pitch, `yaw` = Yaw. |

Any other value is rejected. The values `origin` and `world`, used by older versions, are rejected with an error naming their replacement:

- `origin` was relative to the PlayerStart, 0.9212 m above the floor. Use `ground` and lower the poses by 0.9212 m.
- `world` was absolute Unreal space. Use `unreal`.

`export_scene` always writes `frame: ground`.

## Asset names

The simulator resolves `asset` in this order and uses the first match:

1. **`lib:<library>/<id>`**: an object from a loaded [object library](../guide/worlds/object-library.md). The library supplies the actual asset, a default `scale`, and a `base_z`. Because of `base_z`, `position` places the object's lowest point rather than its pivot. An unknown `lib:` name fails the request.
2. **A cooked Blueprint actor class.** The name is either a package path starting with `/` (`/Game/Props/BP_Gate`) or a bare name joined to each `search_paths` entry. `_C` is appended automatically.
3. **A cooked static mesh**, looked up the same way. It is placed on a movable static mesh actor.
4. **A glTF file on disk**, imported at runtime. FlightForge searches every `model_paths` directory for:
   - a name ending in `.glb` or `.gltf`: `<dir>/<name>`. An absolute path is used as it is.
   - any other name: `<dir>/<name>.glb`, `<dir>/<name>.gltf`, `<dir>/<name>/<name>.glb` and `<dir>/<name>/<name>.gltf`.

Cooked assets always win over files on disk, so a stray file cannot shadow an asset that ships with the simulator. Names ending in `.glb` or `.gltf` skip steps 2 and 3. For what runtime import supports, see [Object library: loading glTF models](../guide/worlds/object-library.md#loading-gltf-models-at-runtime).

## Spawning is all or nothing

`spawn_objects_from_yaml` replies with the ids of the new objects, in document order. If any single object cannot be placed, the request fails and every object already placed by that request is removed again. Causes include an asset that does not resolve, an unknown library object, or a model that fails to import. On failure the reply's error names the failed entries:

```text
spawned nothing: could not place objects[2] 'my_barrier.glb', objects[5] 'lib:props/crate'
```

Other errors:

| Error | Cause |
|---|---|
| `the document root is not a mapping` | The YAML is not a mapping at the top level. |
| `no 'objects' sequence found` | `objects` is missing or not a list. |
| `object N has no 'asset'` | An entry without `asset`. |
| `unknown frame '...', expected 'ground' or 'unreal'` | A bad `frame`. |
| a YAML parser message | The document is not valid YAML. |
| `spawned nothing: the models did not import within 300 s` | glTF imports took too long. Each model has its own 120 s limit. |

## What `export_scene` writes

`export_scene` lists every object spawned in the current world, by any route: the API, the in-game editor, or `ASpawningObjectManager`. Each object is written with its **current** pose:

```yaml
frame: ground
objects:
  - asset: /Engine/BasicShapes/Cube
    position: [2, -1, 0.5]
    orientation: [0, 0, 45]
    scale: [0.5, 0.5, 1]
    stencil: 42
    class: prop/box
```

For each object:

- **`asset`** is written exactly as it was given when the object was spawned, for example a `lib:` name or a bare glTF name.
- **`position`** and **`orientation`** are written as sequences in the ground frame. For library objects, `position` is the base.
- **`scale`** is written only when it differs from 1.
- **`stencil`** is written only when it is nonnegative: the class id the object carries, whether set explicitly or assigned by the tagger. It can be absent, for example when the world has no segmentation tagger. `class` is added when that id is in the class tree, so a re-spawn keeps the same segmentation when a stencil is available.
- `search_paths`, `model_paths` and `origin_offset` are **not** written.

:::caution Round-trip limits
- **Asset names.** Bare names that were resolved through `search_paths`, or through a custom `model_paths` entry, only resolve again if the same paths are available. Add them back to the exported document, or use full paths in the first place. Library objects need their library loaded again.
- **Library scale.** A library object spawned with an explicit `scale: 1`, from a library whose own `scale` is not 1, is exported without `scale` and therefore re-spawns at the library's scale.
:::
