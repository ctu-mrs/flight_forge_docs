---
title: Simulator ops
sidebar_position: 3
---

Simulator ops act on the simulator or on the currently loaded world. They leave `Request.robot_id` and `Request.sensor_id` absent, with one exception: [`RemoveRobotRequest`](#remove_robot) names the robot to remove in `robot_id`. The envelope, framing, error conventions and the addressing rules are on [Wire protocol](./protocol.md); the tables referenced here (`Pose`, `Vec3`, `Weather`, ...) are on [Schema types](./schema-types.md). Robot ops are on [Robot ops](./robot-ops.md), sensor ops on [Sensor ops](./sensor-ops.md).

Conventions used on this page:

- Every op is listed as its request table; the heading carries the op's snake_case name, which the clients use for their methods and which the protocol page links to.
- "Reply: none" means the op answers `ok = true` with `body_type = NONE`.
- Distances and positions are metres in the ground frame, times are seconds, unless a field says otherwise. See [Frames and units](../guide/concepts/frames-and-units.md).
- Ops that need the world fail with `no world is loaded` while a world is being swapped out. Errors common to many ops are in [Errors](./protocol.md#errors) and are not repeated.

## Connection and info

### PingRequest \{#ping\}

Addressing: sim. No fields. Reply: none.

Answers immediately without touching the world, so it works while a world is loading. Use it as a liveness check.

### GetInfoRequest \{#get_info\}

Addressing: sim. No fields. Reply: `GetInfoResponse`.

| Response field | Type | Meaning |
|---|---|---|
| `api_major` | `ushort` | wire API major version; a client must refuse a different major |
| `api_minor` | `ushort` | wire API minor version; minors only add ops, fields and enum values |
| `schema` | `[ubyte]` | the compiled schema (`flightforge.bfbs`) the simulator was built with |

`schema` is empty, and the simulator logs a warning, when the `.bfbs` file is missing from the plugin. See [Versioning](./versioning.md) for the compatibility rules and the changelog.

## Time and lockstep

The concepts (clocks, free running, dilation, fixed timestep, lockstep) are explained in [Time and lockstep](../guide/concepts/time-and-lockstep.md). These ops are the controls.

### GetTimeRequest \{#get_time\}

Addressing: sim. No fields. Reply: `GetTimeResponse`.

| Response field | Type | Unit | Meaning |
|---|---|---|---|
| `wall_time` | `double` | s | wall clock of the simulator's machine; ignores dilation |
| `sim_time` | `double` | s | simulated time since the level began |
| `time_dilation` | `double` | none, default 1 | the world's effective time dilation (simulated seconds per wall second) |

### GetFpsRequest \{#get_fps\}

Addressing: sim. No fields. Reply: `GetFpsResponse` with `fps` (`float`, Hz), `1 / DeltaSeconds`: **engine ticks per simulated second**, not wall-clock fps under time dilation or a fixed timestep. `WallFPS` is tracked internally but is not returned by this op.

### SetTimeDilationRequest \{#set_time_dilation\}

Addressing: sim. Reply: `SetTimeDilationResponse`.

| Request field | Type | Unit, default | Meaning |
|---|---|---|---|
| `dilation` | `double` | simulated s per wall s, `1` | requested global time dilation; must be greater than 0 |

| Response field | Type | Meaning |
|---|---|---|
| `applied` | `double` | the dilation in effect after the engine clamped the request to the world's limits |

Errors: `time dilation X must be positive` for a value that is 0, negative or NaN. Takes the world lock (see [Concurrency](./protocol.md#concurrency-and-ordering)).

### SetFixedTimestepRequest \{#set_fixed_timestep\}

Addressing: sim. Reply: `SetFixedTimestepResponse`.

| Request field | Type | Unit, default | Meaning |
|---|---|---|---|
| `dt` | `double` | s, `0` | fixed simulated time per tick; `0` turns the fixed timestep off and follows the wall clock |
| `adaptive_min_dt` | `double` | s, `0` | with `dt` greater than 0, lets the step shrink down to this floor when an event camera would alias; `0` disables shrinking |

| Response field | Type | Meaning |
|---|---|---|
| `applied` | `double` | s, the fixed timestep now in effect; `0` when off |

Errors: `fixed timestep X s with adaptive floor Y s is not valid` when `dt` or `adaptive_min_dt` is negative, or when `adaptive_min_dt` exceeds `dt`. `adaptive_min_dt` is ignored when `dt` is 0.

### SetLockstepRequest \{#set_lockstep\}

Addressing: sim. Reply: none.

| Request field | Type | Default | Meaning |
|---|---|---|---|
| `enabled` | `bool` | `true` | `true` parks the world paused and counts ticks from zero; `false` resumes free running |

Setting the state it already has succeeds without effect. Errors: `the world could not be paused (no player controller?)`. In lockstep the world only advances in response to [`step`](#step).

### StepRequest \{#step\}

Addressing: sim. Reply: `StepResponse`.

| Request field | Type | Default | Meaning |
|---|---|---|---|
| `ticks` | `uint` | `1` | number of ticks to run |

| Response field | Type | Unit | Meaning |
|---|---|---|---|
| `sim_time` | `double` | s | simulated time after the step |
| `tick_count` | `ulong` | ticks | ticks run since lockstep was enabled |

The reply is sent once the ticks have run and every camera that is being read has its frames for the new time. Errors: `step needs lockstep on and no step in progress`; `the step did not finish within 60 s`. Use a client-side timeout above 60 s for this op. A running step blocks the other world-mutating ops (see [Concurrency](./protocol.md#concurrency-and-ordering)).

## Robot lifecycle

### SpawnRobotRequest \{#spawn_robot\}

Addressing: sim. Reply: `SpawnRobotResponse`.

| Request field | Type | Frame, default | Meaning |
|---|---|---|---|
| `name` | `string` | `x500` when empty | what to spawn: a shipped frame name or an external `.glb`/`.gltf` model name. Ignored with `description_yaml`. Scene-library `lib:` ids are **not** accepted here |
| `description_yaml` | `string` | empty | an inline robot description; see [Robot description](./robot-description.md) |
| `pose` | `Pose` | ground frame, m | initial base pose; absent means identity at the frame origin |
| `label` | `string` | empty | the client's name for the instance, e.g. `uav1`; may be empty and is not required to be unique |
| `propeller_color` | `Vec3f` | yellow, (1.0, 0.6, 0.0) | linear RGB, 0 to 1, for every propeller of the robot; absent means the default. Same as [`set_propeller_color`](./robot-ops.md#set_propeller_color). Added in API 1.10 |

| Response field | Type | Meaning |
|---|---|---|
| `robot_id` | `int` | id to put in `Request.robot_id` for every later robot or sensor op. Ids start at 0 |

:::note Limitation
A non-empty `description_yaml` is refused with `description_yaml is not supported yet: spawn a shipped frame or a model by name`. Spawn by `name`. The object-library catalogue is only for scene objects, not robot spawning.
:::

Errors: `the robot could not be spawned (is the default pawn an ARobotPawn?)`. **An unknown model name is not necessarily an error:** the pawn logs an error and falls back to the x500 mesh and propellers, after which the handler can return success. The requested name remains visible in `list_robots`. See [Robots](../guide/concepts/robots.md) for the available frames. Takes the world lock.

### ListRobotsRequest \{#list_robots\}

Addressing: sim. No fields. Reply: `ListRobotsResponse` with `robots`, a vector of `RobotInfo` (`id`, `name`, `kind`, `label`) in ascending `id`. Answers without a game-thread hop.

### RemoveRobotRequest \{#remove_robot\}

Addressing: robot (`robot_id` required). No fields. Reply: none.

The robot stops accepting new requests, requests already in flight finish, then the robot and its sensors are destroyed. Errors: `remove_robot needs a robot_id`, `no robot N`. Takes the world lock.

## Worlds, weather and daytime

### ListWorldsRequest \{#list_worlds\}

Addressing: sim. No fields. Reply: `ListWorldsResponse`. Added in API 1.7.

| Response field | Type | Meaning |
|---|---|---|
| `worlds` | `[WorldInfo]` | the maps under `/Game` this build can open: the editor's content directory, or the mounted paks of a package |
| `current` | `string` | package of the world that has begun play; empty while none has |
| `loading` | `string` | package a [`switch_world`](#switch_world) in progress is loading; empty otherwise |

| `WorldInfo` field | Type | Meaning |
|---|---|---|
| `name` | `string` | what `switch_world` takes: the map's short name, or its package path where another map shares the short name |
| `package` | `string` | the map's package path |
| `display_name` | `string` | label for display |

It needs no world, so it answers while a switch is loading.

### SwitchWorldRequest \{#switch_world\}

Addressing: sim. Reply: `SwitchWorldResponse`.

| Request field | Type | Meaning |
|---|---|---|
| `level` | `string` | a `name` from [`list_worlds`](#list_worlds), a package path (a value starting with `/`, e.g. `/Game/Worlds/Warehouse/Warehouse`), or a short name that is unique ignoring case |

| Response field | Type | Meaning |
|---|---|---|
| `package` | `string` | package path of the world that is now running |
| `removed_robots` | `[int]` | ids of the robots the switch removed, ascending |

Since API 1.7 the reply goes out **once the new world ticks**; before 1.7 it went out when the switch was only queued. An unknown or ambiguous name fails without leaving the current world: `unknown world "X"; list_worlds names the N maps in this build`, `no map X in this build; ...` for a package path, `world "X" is ambiguous, pass one of ...`. `switch_world needs a level` for an empty string. A world that fails to load, or loads a different map, fails with `switch_world to P failed: ...` or `switch_world to P loaded Q instead`. The simulator gives up after 30 minutes with `switch_world to P did not finish within 1800 s`; a client should set its own timeout accordingly.

While the switch runs, ops that lease or use the world fail with `no world is loaded`; world-independent ops such as `ping`, `get_info`, `list_worlds`, `list_robots` and `list_devices` can still answer, and world-mutating ops wait behind it. The listener and all connections survive. Robots do not survive a switch: an op on a removed robot fails with `no robot N: it went with its world when switch_world loaded P`. Spawned objects are removed too, lockstep, the fixed timestep and time dilation are off again, and the new world defines a new ground frame. See [Built-in worlds](../guide/worlds/built-in-worlds.md) for the world names the clients accept.

### SetWeatherRequest \{#set_weather\}

Addressing: sim. Reply: none.

| Request field | Type | Meaning |
|---|---|---|
| `weather` | `Weather` | one of the values listed under [`Weather`](./schema-types.md#weather) |

Errors: a world without a sky or weather system answers with a message containing `has no sky system`; other reasons are carried in the message. See [Weather and daytime](../guide/worlds/weather-and-daytime.md).

### SetDaytimeRequest \{#set_daytime\}

Addressing: sim. Reply: none.

| Request field | Type | Range, default | Meaning |
|---|---|---|---|
| `hour` | `ubyte` | 0 to 23 | hour of the day to set |
| `minute` | `ubyte` | 0 to 59 | minute of the hour |
| `animate` | `bool`, optional | absent | absent keeps the level's setting; `true` runs the sky system's own day cycle at the level's day length (refused on levels that cannot)|

Sets the clock and never stops it on its own: an animating sky continues from the new time. The sky clock advances per simulated second and holds while the world is paused. Errors: `has no sky system` for a world with no sky actor and no visible light that can change; other refusals carry their reason in the message.

### GetDaytimeRequest \{#get_daytime\}

Addressing: sim. No fields. Reply: `GetDaytimeResponse`. Added in API 1.2.

| Response field | Type | Meaning |
|---|---|---|
| `hour` | `double` | hours since midnight, 0 to 24. `NaN` on a world lit by its own lights until `set_daytime` has been called |
| `animated` | `bool` | whether the clock is advancing |
| `sky` | `string` | the system that answered: `ultra_dynamic_sky`, `sun_sky` or `lights` |
| `weather` | `Weather` | the last `set_weather`, `SUNNY` until then, so a level that starts rainy reads `SUNNY` until the first call. Added in API 1.9 |

Refused like `set_daytime` on a world without a sky.

### SetGraphicsSettingsRequest \{#set_graphics_settings\}

Addressing: sim. Reply: none.

| Request field | Type | Meaning |
|---|---|---|
| `quality` | `GraphicsQuality` | `LOW` (0) to `CINEMATIC` (4), applied as Unreal's overall scalability level |

Errors: `no game user settings to apply the quality to`. Cost and the effect on sensors are discussed in [Performance](../guide/performance.md).

### SetForestDensityRequest \{#set_forest_density\}

Addressing: sim. Reply: none. Field `level` (`int`). Stores the value on the game mode; the procedural forest generator reads it. Ranges (1 to 10, default 5) and behaviour are on [Procedural forest](../guide/worlds/procedural-forest.md). The server does not validate the value.

### SetForestHillyLevelRequest \{#set_forest_hilly_level\}

Addressing: sim. Reply: none. Field `level` (`int`). As for `set_forest_density`; range 1 to 5, default 3. Not validated by the server.

### SetMutualVisibilityRequest \{#set_mutual_visibility\}

Addressing: sim. Reply: none.

| Request field | Type | Meaning |
|---|---|---|
| `enabled` | `bool` | the simulator starts with `true`; `false` is stored and applied only to robots spawned later. It hides other robots from RGB cameras existing at that spawn, but not from later-created RGB cameras or depth, stereo, fisheye, segmentation and event cameras. Re-enabling does not update existing robots |

### GetCaptureModeRequest \{#get_capture_mode\}

Addressing: sim. No fields. Reply: `GetCaptureModeResponse` with `mode` (`CaptureMode`). The default is `ALL_FRAMES`.

### SetCaptureModeRequest \{#set_capture_mode\}

Addressing: sim. Reply: none. Field `mode` (`CaptureMode`: `ALL_FRAMES`, `ON_MOVEMENT`, `ON_DEMAND`). Applies to every camera, including cameras added later. `ON_MOVEMENT` is accepted as a legacy value but is **unimplemented** in current camera classes; do not use it. Errors: `unknown capture mode`. The behaviour of the modes is described in [Time and lockstep](../guide/concepts/time-and-lockstep.md#capture-modes).

### GetWorldOriginRequest \{#get_world_origin\}

Addressing: sim. No fields. Reply: `GetWorldOriginResponse` with `origin` (`Vec3`): where the ground frame's origin sits in **Unreal centimetres**, Unreal frame. It is the only Unreal-space value on the wire; use it to relate ground-frame poses to coordinates read in the Unreal Editor.

### GetClassMapRequest \{#get_class_map\}

Addressing: sim. No fields. Reply: `GetClassMapResponse`.

| Response field | Type | Meaning |
|---|---|---|
| `classes` | `[ClassEntry]` | the semantic class hierarchy, ascending by `id` |
| `hash` | `ulong` | hash of `id=path;` strings. It detects id/path changes but does **not** include `parent_id`, so a parent-only change leaves it unchanged |

`ClassEntry`: `id` (`int`, the registered class id that segmentation and lidar label channels can emit, including an internal node selected by a rule or folder ancestor), `parent_id` (`int`, `0` at the root level), `path` (`string`, e.g. `vegetation/tree/conifer`). Collapse an id through `parent_id` to the level a task needs; already-shallower ids remain there. The vector is empty when the world has no segmentation tagger. See [Segmentation](../guide/sensors/segmentation.md).

## Scene editing

Spawned objects are static scene objects (not robots) placed from a [Scene YAML](./scene-yaml.md) document. See [Scene editing](../guide/worlds/scene-editing.md) for the workflow.

### SpawnObjectsFromYamlRequest \{#spawn_objects_from_yaml\}

Addressing: sim. Reply: `SpawnObjectsFromYamlResponse`.

| Request field | Type | Meaning |
|---|---|---|
| `yaml` | `string` | a scene YAML document |

| Response field | Type | Meaning |
|---|---|---|
| `object_ids` | `[int]` | ids of the objects spawned, in document order |

The spawn is all or nothing. If any entry cannot be placed, the op fails with `spawned nothing: could not place ...` naming the entries, and every object of the document is removed again. Models that are imported from disk load off the game thread and the reply waits for them (the simulator keeps ticking); if they do not finish within 300 s the op fails with `spawned nothing: the models did not import within 300 s`. YAML parse errors are returned as the error message. Takes the world lock.

### RemoveSpawnedObjectRequest \{#remove_spawned_object\}

Addressing: sim. Reply: `RemoveSpawnedObjectResponse`.

| Request field | Type | Default | Meaning |
|---|---|---|---|
| `object_id` | `int` | `-1` | the object to remove; a negative value removes every spawned object |

| Response field | Type | Meaning |
|---|---|---|
| `removed_count` | `int` | objects removed |

Errors: `no spawned object N` for a non-negative id that does not exist. Clearing an already empty scene (negative id) succeeds with `removed_count = 0`. Takes the world lock.

### MoveSpawnedObjectRequest \{#move_spawned_object\}

Addressing: sim. Reply: none.

| Request field | Type | Frame, default | Meaning |
|---|---|---|---|
| `object_id` | `int` | | the object to move |
| `pose` | `Pose` | ground frame, m | new pose; absent means identity at the frame origin |
| `scale` | `Vec3` | absent keeps `1, 1, 1` | new scale |

An absent `scale` **resets** the scale to 1, it does not keep the current one: send the object's scale (from [`list_spawned_objects`](#list_spawned_objects)) to keep it. Errors: `no spawned object N`. Takes the world lock.

### ListSpawnedObjectsRequest \{#list_spawned_objects\}

Addressing: sim. No fields. Reply: `ListSpawnedObjectsResponse` with `objects`, a vector of `SpawnedObject`.

| `SpawnedObject` field | Type | Meaning |
|---|---|---|
| `id` | `int` | object id |
| `asset` | `string` | the asset the object was spawned from |
| `stencil` | `int` | the object's stencil (segmentation) value |
| `pose` | `Pose` | ground frame, m |
| `scale` | `Vec3` | scale factors |

### ExportSceneRequest \{#export_scene\}

Addressing: sim. No fields. Reply: `ExportSceneResponse` with `yaml` (`string`), a [Scene YAML](./scene-yaml.md) document of the current spawned objects. Sending it to [`spawn_objects_from_yaml`](#spawn_objects_from_yaml) recreates the scene.

### ListAssetsRequest \{#list_assets\}

Addressing: sim. Reply: `ListAssetsResponse`.

| Request field | Type | Default | Meaning |
|---|---|---|---|
| `path_prefix` | `string` | empty means `/Game` | only assets under this package path |
| `name_filter` | `string` | empty | case-insensitive substring of the asset name |

| Response field | Type | Meaning |
|---|---|---|
| `assets` | `[string]` | Unreal package paths plus bare glTF filenames (without extension) found under the project's `FlightForge` model directory, all usable as scene-YAML `asset` names |
| `truncated` | `bool` | `true` when more than 5000 assets matched and the list was cut |

## Library

The object library is a catalogue of glTF models on the simulator's machine, loaded at run time. See [Object library](../guide/worlds/object-library.md).

### LoadLibraryRequest \{#load_library\}

Addressing: sim. Reply: `LoadLibraryResponse`.

| Request field | Type | Meaning |
|---|---|---|
| `path` | `string` | a library manifest, or a directory of glTF models, **on the simulator's machine** |

| Response field | Type | Meaning |
|---|---|---|
| `count` | `int` | models registered |

Errors: the loader's message, or `could not load the library at PATH`. Reads the simulator's local disk at a client-chosen path, so see the [No authentication](./protocol.md#transport) warning. Takes the world lock.

### ListLibraryRequest \{#list_library\}

Addressing: sim. Reply: `ListLibraryResponse`.

| Request field | Type | Default | Meaning |
|---|---|---|---|
| `library` | `string` | empty matches all | only this library |
| `object_class` | `string` | empty matches all | only this object class |
| `filter` | `string` | empty matches all | each whitespace-separated word must appear in the id, class or description |
| `offset` | `uint` | `0` | index of the first match to return |
| `limit` | `uint` | `200` | page size; the server caps it at 2000 |

| Response field | Type | Meaning |
|---|---|---|
| `objects` | `[LibraryObject]` | one page of matches |
| `total` | `uint` | number of matches over all pages |

| `LibraryObject` field | Type | Meaning |
|---|---|---|
| `library` | `string` | the library the model belongs to |
| `id` | `string` | model id within the library |
| `spawn_name` | `string` | what the `asset` field of a scene YAML takes. Not valid as `SpawnRobotRequest.name` |
| `object_class` | `string` | semantic class |
| `description` | `string` | free text |
| `license` | `string` | licence of the model |
| `thumbnail` | `string` | a path on the simulator's machine |
| `scale` | `double` | default `1`; scale factor |
| `height_m` | `double` | m, the model's height |
| `runtime` | `bool` | default `true`; whether the model is loaded at run time |

## Queries

### GetWorldMeshRequest \{#get_world_mesh\}

Addressing: sim. Reply: `GetWorldMeshResponse`.

| Request field | Type | Unit, default | Meaning |
|---|---|---|---|
| `center` | `Vec3` | m, ground frame | centre of the box to extract |
| `extent` | `Vec3` | m | half-size of the box; if `center` or `extent` is absent, or any component is 0 or less, the box is disabled and the whole world is extracted |
| `max_triangles` | `uint` | `0` takes the server default of 2 000 000 | triangle budget |

| Response field | Type | Meaning |
|---|---|---|
| `vertices` | `[Vec3f]` | m, ground frame |
| `indices` | `[uint]` | three per triangle, into `vertices` |
| `truncated` | `bool` | `true` when the budget cut the mesh |
| `source_count` | `int` | number of source meshes that contributed |

Errors: `the world mesh could not be extracted`. The reply can be hundreds of megabytes for a whole world.

### GetDistanceBatchRequest \{#get_distance_batch\}

Addressing: sim. Reply: `GetDistanceBatchResponse`.

| Request field | Type | Unit, default | Meaning |
|---|---|---|---|
| `points` | `[Vec3f]` | m, ground frame | query points; 1 to 2 000 000 |
| `max_radius` | `double` | m, `5` | search radius; must be greater than 0 |
| `tolerance` | `double` | m, `0.001` | requested accuracy, clamped to `[0.0001, max_radius]` |
| `terrain_only` | `bool` | `false` | consider only the landscape and actors tagged as terrain |

| Response field | Type | Meaning |
|---|---|---|
| `distances` | `[float]` | m, one per point in order: distance to the nearest non-robot collision geometry, `max_radius` when nothing is nearer, 0 inside geometry |

Every robot is ignored for both containment and surface searches, regardless of `terrain_only`.

Errors: `get_distance_batch needs 1 to 2000000 points and a positive max_radius`. The comparison is only `max_radius <= 0`; NaN passes that validation and its resulting distances should not be used as a meaningful query. The whole batch runs in one game-thread instruction, which can block the game thread for a long time for a large batch; the 30 s limit applies only to the instruction starting. See [World queries](../guide/worlds/world-queries.md).

### GetSurfaceHeightRequest \{#get_surface_height\}

Addressing: sim. Reply: `GetSurfaceHeightResponse`. Added in API 1.1.

| Request field | Type | Unit, default | Meaning |
|---|---|---|---|
| `points` | `[Vec3]` | m, ground frame | one trace straight down from each point; a `NaN` z starts at the top of the world. At most 100 000 |
| `ignore_robots` | `bool` | `true` | leave every robot out of the trace |
| `robot_ids` | `[int]` | empty | one robot id per point (`-1` for none); that point's trace leaves out only its own robot and counts every other robot as surface. Overrides `ignore_robots`. Added in API 1.8 |

| Response field | Type | Meaning |
|---|---|---|
| `heights` | `[double]` | m, the height of the first upward-facing surface below each point that blocks a robot's airframe, `NaN` where there is none |

Geometry that a trace starts inside is skipped, and a `NaN` z starts at the top of the world, so a roof answers. Errors: `get_surface_height takes at most 100000 points, got N`; with `robot_ids`, an unknown robot id, or a count that does not match `points`. An empty `points` returns an empty `heights`. The batch costs one game-thread hop.

### GetViewportImageRequest \{#get_viewport_image\}

Addressing: sim, with an optional `robot_id` and `sensor_id` in the envelope. Reply: `ViewportImageResponse`. Added in API 1.6. For look checks: it returns the main viewport's next frame.

| Request field | Type | Default | Meaning |
|---|---|---|---|
| `view` | `int` | `0` | with a camera addressed: its stereo eye (`0` left) or fisheye face |
| `release` | `bool` | `false` | give the viewport's view and the window size back to the game; returns no image |
| `encoding` | `ImageEncoding` | server default | pixel format and compression of the image, as for the camera data ops |

| Response field | Type | Meaning |
|---|---|---|
| `stamp` | `double` | s, simulated time |
| `fov` | `double` | deg, horizontal |
| `image` | `Image` | the frame |

With `robot_id` and `sensor_id`, the viewport first takes that camera's pose, field of view and image size and keeps them until a request with `release = true`. Errors: `robot R has no camera S with view V`; `the main viewport is off (FlightForge.NoViewport 1)` when a camera is addressed on a simulator started without a viewport (see [`FlightForge.NoViewport`](../development/cvars.md)); `the viewport drew no frame at the camera's size within 10 s`.
