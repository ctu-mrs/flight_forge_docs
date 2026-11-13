---
title: Custom worlds
sidebar_position: 7
---

A FlightForge world is an ordinary Unreal level. Any level in a host project that contains the FlightForge plugin can be loaded with `switch_world`, and the simulator adapts to what it finds in it. This page lists what to set up so the level works fully: robots land where you expect, sensors see the geometry, segmentation has labels, and `set_weather` and `set_daytime` do something.

:::note Where to work
Custom levels are made in the Unreal Editor 5.7 of a [host project](../../development/build-from-source.md#create-the-host-project) that has the plugins installed. The simulator does not import levels at runtime. For a scene captured as a Gaussian splat, see [Gaussian splats](./gaussian-splats.md); for placing objects into an existing level without editing it, see [Scene editing](./scene-editing.md).
:::

## Checklist

| Step | Needed for | Required |
|---|---|---|
| [Collision on the geometry](#collision) | lidar, rangefinder, landing, world queries | yes |
| [A PlayerStart with Player Start Tag `UAV`](#ground-frame) | where z = 0 and the origin are | strongly advised |
| [A sky actor or movable lights](#sky-weather-and-time-of-day) | `set_daytime`, `set_weather` | optional |
| [Segmentation classes](#segmentation-classes) | class labels in segmentation and lidar | optional |
| [The map in the build](#getting-the-level-into-a-build) | `switch_world` to find the level | yes |

## Game mode

You do not need to set a game mode on the level. `switch_world` always opens the level with FlightForge's own game mode (`AFlightForgeGameModeBase`), whatever the map names in its World Settings; a map's own game mode override would otherwise leave the simulator running but unresponsive. The game mode starts the TCP server and owns robots, time and the scene.

If you start the simulator directly in your level instead (for example from the editor, or as the project's default map), the level must use `AFlightForgeGameModeBase`, or a Blueprint derived from it, as its game mode.

A [world switch](./built-in-worlds.md#switching-worlds) starts the new level from scratch. Nothing from the previous level (robots, spawned objects, weather, lockstep) carries over.

## Collision

Everything the simulator measures against the geometry uses **collision**, not the render mesh:

- the lidar and the rangefinder trace rays against collision,
- `get_surface_height`, `get_distance_batch` and the robots' own crash detection use collision,
- `get_world_mesh` skips meshes whose collision is switched off.

A mesh with collision set to `NoCollision` is therefore visible to cameras and invisible to every other sensor. Check that walls, floors and obstacles have collision, and that skyspheres and other cosmetic shells have none. `get_surface_height` uses simple collision (the same shapes a robot's movement is checked against); `get_distance_batch` traces complex collision (the mesh itself), so a mesh that needs to work with both should have both.

See [World queries](./world-queries.md) for the queries that depend on this.

## Ground frame

All poses on the wire are in the level's [ground frame](../concepts/frames-and-units.md#the-ground-frame), whose origin is placed by the level:

1. Place a **PlayerStart** actor where robots should start, with its **Player Start Tag** (the tag field of the PlayerStart itself, not an actor tag) set to `UAV`.
2. Stand it on the floor. The simulator lowers the PlayerStart's location by 92.12 cm to get the origin, so that z = 0 is the floor it stands on, and a robot spawned at z = 0 rests on the floor.

If there is no PlayerStart with that tag the origin is the level's own origin, and the simulator logs `no PlayerStart tagged "UAV", the ground frame sits at the level origin`. Spawn positions then no longer mean "on the floor".

The game mode reads the PlayerStart when the level starts, so move it in the editor, not at runtime. `get_world_origin` reports where it ended up, in Unreal centimetres (see [World queries](./world-queries.md#world-origin)).

:::tip Check it
Spawn a robot at `(0, 0, 0)` with the [Python client](../../clients/python/simulator.md) and read its state back, or ask `get_surface_height` for `(0, 0)`: the floor should answer close to 0.
:::

## Sky, weather and time of day

`set_daytime`, `get_daytime` and `set_weather` find the level's sky at run time by the class names below, so there is nothing to configure beyond placing the right actor. The full behaviour, including the fallback to ordinary lights, is on [Weather and time of day](./weather-and-daytime.md). To make both ops work in a new level:

| You want | Place in the level |
|---|---|
| Time of day, a running day cycle and all weather types | An **Ultra Dynamic Sky** actor (`Ultra_Dynamic_Sky`, or a Blueprint subclass) **and** an **Ultra Dynamic Weather** actor (`Ultra_Dynamic_Weather`). Without the weather actor, time of day works and `set_weather` is refused. The weather presets are read from the `Weather_Effects/Weather_Presets` folder beside the Ultra Dynamic Weather Blueprint, so keep the asset's folder layout. |
| Time of day only | A `SunSky` actor from the SunPosition plugin. |
| Time of day with plain lights | A directional light and optionally sky lights, visible and **not static**. A static light is never touched. |

A level with none of these answers both ops with `has no sky system`. Whether a level has a sky is easy to check: `get_daytime` answers `ultra_dynamic_sky`, `sun_sky` or `lights`, or fails.

:::note Hidden lights do not count
A directional light or sky light that is hidden, or does not affect the world, is ignored by the fallback. A level that hides its sun and sky light (as a cave level does) is treated as having no sky.
:::

## Segmentation classes

Cameras and the lidar label what they see in two independent ways:

- **Instance id**: assigned automatically to every actor. Nothing to do.
- **Class id**: a node of a class tree, assigned by rules that you write once per project.

Without rules every object has class 0 (unlabelled). Rules live in `Config/FlightForgeClasses.yaml` in the host project; the plugin ships a starting tree in `FlightForgePlugin/Config/FlightForgeClasses.yaml` that you copy and extend:

```yaml
classes:                       # id fixed forever, 1..255; parents are implied by the path
  - {id: 1,  path: terrain}
  - {id: 12, path: vegetation/tree/conifer}
roots:                         # folders whose sub-folders spell the class path
  - /Game/Assets
rules:                         # first match wins, before the folder derivation
  - {class_name: "Landscape*", class: terrain}
  - {path: "/Game/MyPack/*", class: vegetation/tree/conifer}
  - {tag: forest, class: vegetation/tree}
```

How a mesh gets its class, in order:

1. An explicit class from a [scene-editor](./scene-editing.md) spawn entry.
2. A rule in the file: `path` (a wildcard against the mesh asset's path), `class_name` (a wildcard against the actor class) or `tag` (an actor tag). First match wins.
3. The folder: under a root, the sub-folders are the class path, so `/Game/Assets/Vegetation/Tree/Conifer/SM_Spruce` is `vegetation/tree/conifer`, case-insensitively. An asset in a folder the tree does not list takes its nearest listed ancestor.
4. Otherwise 0.

A stencil value you set on a mesh by hand in the editor is **not** read as a class. Classes are applied when the level starts and to every actor spawned later, including procedural content.

The file is read when a level starts, so restart the level (or the simulator) after editing it. Ids are never renumbered: once a dataset has been recorded with an id, keep its meaning. A client reads the resulting tree with `get_class_map` ([World queries](./world-queries.md#class-map)).

Limits:

- Class ids are 8 bits (1 to 255) while the legacy segmentation camera is supported.
- The instance camera draws static meshes, landscape and instanced meshes. **Skeletal meshes** and other dynamic-only primitives are not drawn by it.
- **Nanite** meshes get a slot between 1 and 255 per actor, so a level can have at most 255 distinct Nanite actors labelled; further ones stay unlabelled. Exact Nanite instance ids need a source-built engine with the [engine patch](../../development/engine-patch.md).
- The legacy RGB segmentation camera needs the project setting **Custom Depth-Stencil Pass** set to **Enabled with Stencil** (`r.CustomDepth=3`). The simulator logs a warning if it is not. Without it that camera returns an unlabelled render.

See [Segmentation](../sensors/segmentation.md) for the sensors.

## Getting the level into a build

`switch_world` takes a level name or a package path:

- A **level name** (`MyLevel`) must match exactly one map in the build, compared case-insensitively. If two maps share the short name, the switch is ambiguous.
- A **package path** (`/Game/Worlds/MyLevel/Maps/MyLevel`) is unambiguous. It is preloaded in the background through an empty level and then opened, which is what to use when the short name is not unique.

`switch_world` replies before it knows whether the level exists, so a wrong name shows up in the simulator log, not in the reply. After the switch, wait for the new world to tick (see [Built-in worlds](./built-in-worlds.md#switching-worlds)), then call `get_daytime` and `get_world_origin` to confirm the level came up with the sky and origin you intended.

### Using a world name

The short, lower-case **world names** (`warehouse`, `valley`, ...) are not an engine feature. They are a table in each client that maps a name to a level name: `WORLD_LEVELS` in the Python package and `flightforge::WorldName::Name2Level()` in the C++ library. Python's `switch_world` passes any name not in the table through unchanged, and the C++ `SwitchWorld` always does, so for your own level you can use its level name or package path directly:

```python
sim.switch_world("/Game/Worlds/MyLevel/Maps/MyLevel")
```

The ROS node is different: its `world_name` parameter must be a key of the C++ table, and the node exits with `unknown world_name` for anything else. To use your level from the ROS node, add an entry to `Name2Level()` in `include/flight_forge_connector/data_types.h` of the connector (and, to keep clients in step, to `WORLD_LEVELS` in the Python package) and rebuild the node.

### Packaging

A packaged simulator contains only the maps and assets that were cooked into it, so for the level to be loadable:

- Add the map to the project's list of maps to cook (Project Settings, Packaging).
- Add `/glTFRuntime` and `/FlightForgePlugin` to `DirectoriesToAlwaysCook` in the host project's `DefaultGame.ini`, plus any `/Game` folders of models that an [object library](./object-library.md) should offer: a cook lists only the assets that something references.
- A Shipping build ignores a map on the command line and starts in the project's default map. A packaged simulator therefore reaches your level through `switch_world`, the ROS node's `world_name`, or by making it the default map.

See [Packaging a build](../../development/packaging.md).

## Known limits

:::warning Switching worlds can crash the simulator
Two world transitions have crashed the simulator in testing: switching *into* the cave level from another level, and switching *away* from the Erding airbase level. Both crashed in the engine (renderer and garbage collection respectively) while the old level was being unloaded. The cause is not known. If a custom level behaves this way, start the simulator directly in it instead of switching. See [Troubleshooting](../troubleshooting.md#the-simulator-crashes-when-switching-worlds).
:::

- A level can be slow to load the first time: a large level took over ten minutes on a first load.
- Ultra Dynamic Sky and Weather are needed for the full set of weather and a day cycle; other sky setups only support time of day.
