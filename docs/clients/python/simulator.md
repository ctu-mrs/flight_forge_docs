---
title: Simulator
sidebar_position: 2
---

`flightforge.Simulator` holds the connection to a running simulator and exposes every simulator-wide operation:
time, worlds, scene objects, world queries and robots. Robots themselves are `Robot` objects, described in
[Robots](robots.md).

Everything is in the ground frame (x forward, y left, z up, origin on the floor under the level's `UAV`
PlayerStart), in metres and seconds, with unit quaternions in `(x, y, z, w)` order. A failed request raises
`FlightForgeError` carrying the simulator's message.

```python
import math
from flightforge import Pose, Simulator

with Simulator() as sim:
    sim.switch_world("warehouse")
    sim.set_daytime(15, 30)
    robot = sim.spawn_robot(Pose.at(0.0, 0.0, 2.0, yaw=math.pi / 2), "x500", label="uav1")
    print(sim.robots())
    sim.remove_robot(robot)
```

## Connection

```python
Simulator(address="127.0.0.1", port=None, *, timeout=10.0, step_timeout=120.0,
          switch_timeout=1860.0, connect_attempts=1, retry_delay=0.5)
```

| Argument | Meaning |
|---|---|
| `address` | Host of the simulator. |
| `port` | TCP port; `None` takes `FLIGHTFORGE_PORT` from the environment, else 8600. |
| `timeout` | s to wait for any reply. |
| `step_timeout` | s to wait for a `step()` reply; also the attribute `sim.step_timeout`. |
| `switch_timeout` | s to wait for a `switch_world()` reply (31 minutes, just over the simulator's own 30 minute limit); also the attribute `sim.switch_timeout`. |
| `connect_attempts`, `retry_delay` | Connection attempts and the pause between them, s. |

The constructor connects, calls `info()` and raises `FlightForgeError` if the simulator's API major differs from
`flightforge.API_MAJOR` (1). It is a context manager; leaving the `with` block closes the connection.

| Member | Returns | Notes |
|---|---|---|
| `api_version` | `(major, minor)` | Read at connect. |
| `connection` | `Connection` | The shared connection; thread-safe, calls take turns. |
| `close()` | | Closes the connection. |
| `ping()` | `None` | Round trip with an empty request. |
| `info()` | `(api_major, api_minor, schema_bytes)` | `schema_bytes` is the compiled schema `flightforge.bfbs`. |
| `schema()` | `bytes` | `info()[2]`. |

`Simulator` owns one connection, which its robots share by default. Requests from several threads are serialised
on it. To let requests overlap, give a robot its own connection with `own_connection=True` (see
[Robots](robots.md#connections)); the simulator serves each connection on its own thread.

## Time

| Method | Returns | Notes |
|---|---|---|
| `time()` | `TimeInfo(wall_time, sim_time, time_dilation)` | s; `sim_time` counts from the start of the level. |
| `sim_time()` | `(sim_time, time_dilation)` | |
| `fps()` | `float` | Engine ticks per simulated second (`1 / DeltaSeconds`). At time dilation below 1 this is higher than the wall-clock frame rate; compare `sim_time` and `wall_time` to measure real throughput. |
| `set_time_dilation(dilation)` | `float` | Simulated s per wall s; returns the value the engine applied after clamping. |
| `set_fixed_timestep(dt, adaptive_min_dt=0.0)` | `float` | Every tick advances simulated time by `dt` s; `0` follows the wall clock. `adaptive_min_dt > 0` lets an event camera shrink the step. Returns the applied `dt`. |
| `set_lockstep(enabled=True)` | `None` | Parks the world paused; from then on it advances only through `step()`. |
| `step(ticks=1)` | `(sim_time, tick_count)` | Runs `ticks` ticks and returns once every camera has its frames; `tick_count` counts ticks since lockstep began. Waits up to `step_timeout`. |

A deterministic loop combines a fixed timestep with lockstep:

```python
sim.set_fixed_timestep(1e-3)     # 1 ms per tick
sim.set_lockstep(True)
for _ in range(100):
    sim_time, ticks = sim.step(10)   # 10 ms of simulated time per iteration
    image, stamp = robot.rgb()
sim.set_lockstep(False)
sim.set_fixed_timestep(0.0)
```

The semantics, including how cameras with a `capture_rate` behave under lockstep, are in
[Time and lockstep](../../guide/concepts/time-and-lockstep.md).

## World

| Method | Returns | Notes |
|---|---|---|
| `list_worlds()` | `WorldList(worlds, current, loading)` | `worlds` is a list of `WorldInfo(name, package, display_name)`; `name` is what `switch_world` takes. `current` is the package of the world that has begun play (empty while none has), `loading` the package a switch in progress is loading. See [`ListWorldsRequest`](../../api/sim-ops.md#list_worlds). |
| `switch_world(level)` | `SwitchResult(package, removed_robots)` | A name from `list_worlds()`, a package path, or a short name that is unique ignoring case; an unknown name is refused. Returns once the new world ticks. Robots do not survive a switch: `removed_robots` lists the ids that went with the old world. |
| `set_weather(weather)` | `None` | A `Weather` value or its name (`"sunny"`, `"cloudy"`, `"foggy"`, `"rain"`, `"rain_light"`, `"rain_thunderstorm"`, `"sand_dust_calm"`, `"sand_dust_storm"`, `"snow"`, `"snow_blizzards"`, `"overcast"`). |
| `set_daytime(hour, minute=0, animate=None)` | `None` | `hour` 0 to 23, `minute` 0 to 59, else `ValueError`. `animate=None` keeps the level's day cycle; `True` runs it at the level's day length (Ultra Dynamic Sky only). |
| `daytime()` | `(hour, animated, sky)` | `hour` since midnight as a float, NaN on a world lit by its own lights until `set_daytime`; `sky` is `"ultra_dynamic_sky"`, `"sun_sky"` or `"lights"`. An animated clock advances per simulated second and holds while the world is paused. |
| `weather()` | `int` | The last `set_weather` as a `Weather` value, `SUNNY` until then (API 1.9). |
| `viewport_image(robot=None, sensor_id=-1, view=0, raw=True, decode=True)` | `(image, stamp, fov)` | The main viewport after its next frame: RGB (H, W, 3) `uint8`, simulated stamp, horizontal field of view in degrees. With `decode=False` it returns `(Frame, fov)`. With a `robot` (a `Robot` or an id) and a camera's `sensor_id`, the viewport first takes that camera's pose, field of view and image size (`view`: stereo eye, 0 left, or fisheye face) and keeps them until `release_viewport()`. `raw=False` asks for JPEG. See [`GetViewportImageRequest`](../../api/sim-ops.md#get_viewport_image). |
| `release_viewport()` | `None` | Gives the viewport its own view and window size back. |
| `set_graphics_settings(quality)` | `None` | A `GraphicsQuality` value or its name: `"low"`, `"medium"`, `"high"`, `"epic"`, `"cinematic"`. |
| `set_forest_density(level)` | `None` | Procedural forest only. |
| `set_forest_hilly_level(level)` | `None` | Procedural forest only. |
| `set_mutual_visibility(enabled)` | `None` | Partial in current 1.x: affects only subsequently spawned robots and only some sensor types; it does not reproduce N independent worlds. See [Mutual visibility](../../guide/concepts/robots.md#mutual-visibility). |
| `capture_mode()` | `int` (`CaptureMode`) | |
| `set_capture_mode(mode)` | `None` | A `CaptureMode` value or its name: `"all_frames"`, `"on_movement"`, `"on_demand"`. |
| `world_origin()` | `numpy` array (3,) | Where the ground frame's origin sits in Unreal centimetres; only for aligning with editor coordinates. |
| `class_map()` | `dict` | The segmentation class tree, `{id: {"path": str, "parent_id": int}}`; sensors emit the selected registered id, which can be an internal node. |
| `collapse_classes(class_ids, depth)` | `numpy` array | Maps class ids to their ancestor at `depth` (1 is the top level); already-shallower ids stay unchanged. |

`set_weather` and `set_daytime` fail with an error containing `has no sky system` on a world without a sky or
weather system. See [Weather and daytime](../../guide/worlds/weather-and-daytime.md) and
[Built-in worlds](../../guide/worlds/built-in-worlds.md).

```python
labels = sim.collapse_classes(class_ids, depth=1)   # e.g. lidar_scan(labels=True).class_id
```

## Scene editing

Objects are placed from spawn-config YAML documents; the format is in [Scene YAML](../../api/scene-yaml.md).

| Method | Returns | Notes |
|---|---|---|
| `spawn_objects(yaml_text)` | `list[int]` | Places every object of the document and returns their ids. Positions are ground-frame metres unless the document sets its own `frame`. |
| `remove_object(object_id)` | `bool` | `True` when something was removed. |
| `clear_objects()` | `int` | Removes every spawned object; returns how many. |
| `move_object(object_id, pose, orientation=None, scale=(1.0, 1.0, 1.0))` | `None` | `pose` is a `Pose`, or a position with an optional `(x, y, z, w)` quaternion; `scale` per axis. |
| `objects()` | `dict` | `{id: {"asset", "stencil", "pose", "position", "orientation", "scale"}}`, reflecting moves. |
| `export_scene()` | `str` | A spawn-config YAML document that recreates the spawned objects. |
| `assets(path_prefix="", name_filter="")` | `(list[str], truncated)` | Spawnable asset names. |
| `load_library(path)` | `int` | Loads an object library (a manifest or a directory of glTF models) **on the simulator's machine**; returns how many objects it holds. |
| `library(library="", object_class="", filter="", offset=0, limit=200)` | `(list, total)` | One page of `LibraryObject` messages and the total number of matches; an object's `spawn_name` goes in a spawn config's `asset`. |

```python
ids = sim.spawn_objects("""
frame: ground
objects:
  - asset: /Engine/BasicShapes/Cube
    position: [5.0, 0.0, 0.5]
    orientation: [0.0, 0.0, 45.0]   # roll, pitch, yaw in degrees
    scale: 0.5
""")
sim.move_object(ids[0], Pose.at(5.0, 1.0, 0.5))
open("scene.yaml", "w").write(sim.export_scene())
sim.clear_objects()
```

See [Scene editing](../../guide/worlds/scene-editing.md) and [Object library](../../guide/worlds/object-library.md).

## World queries

| Method | Returns | Notes |
|---|---|---|
| `world_mesh(center=(0, 0, 0), extent=(0, 0, 0), max_triangles=0)` | `(vertices, faces, truncated, source_count)` | `vertices` (N, 3) `float32` m, `faces` (M, 3) `uint32`. Any `extent` component `<= 0` exports the whole world; `max_triangles` 0 uses the server's 2,000,000-triangle cap. |
| `distance_batch(points, max_radius=5.0, tolerance=0.001, terrain_only=False)` | (N,) `float32` | Distance in m from each (N, 3) point to the nearest collision surface; `max_radius` when nothing is nearer, 0 inside geometry. |
| `surface_height(points, ignore_robots=True, robot_ids=None)` | (N,) `float64` | Height in m of the first upward-facing surface below each (N, 2) or (N, 3) point, NaN where there is none. A missing or NaN z traces from the top of the world, so a roof answers. At most 100000 points per call. `robot_ids` (API 1.8) is one id per point: point `i` leaves out only that robot (`-1` for none) and stands on every other one; it overrides `ignore_robots`, and a length other than the point count raises `ValueError`. |

```python
import numpy as np
heights = sim.surface_height(np.array([[0.0, 0.0], [10.0, 5.0]]))   # ground under two xy points
```

`world_mesh` and `distance_batch` run on the simulator's game thread and block it while they work. A nonempty `surface_height` input with a shape other than `(N, 2)` or `(N, 3)` raises `ValueError`; a response whose length differs from the point count raises `FlightForgeError`. See [World queries](../../guide/worlds/world-queries.md).

## Robots

| Method | Returns | Notes |
|---|---|---|
| `spawn_robot(position=(0.0, 0.0, 2.0), name="x500", *, orientation=None, label="", propeller_color=None, description_yaml="", own_connection=False)` | `Robot` | `position` is a `Pose`, or a point with an optional quaternion. `name` is a shipped frame (see `flightforge.ROBOT_NAMES`) or an external `.glb`/`.gltf` model name. The `description_yaml` argument exists, but the current simulator rejects a nonempty value. `label` names the instance, e.g. `"uav1"`. `propeller_color` is a 3-sequence of linear RGB, 0 to 1; `None` keeps the default yellow (API 1.10). |
| `robot(robot_id, own_connection=False)` | `Robot` | A handle for a robot that already exists. |
| `robots()` | `list[RobotInfo]` | `RobotInfo(id, name, kind, label)`; `kind` is a `RobotKind`. |
| `remove_robot(robot)` | `None` | A `Robot` or a robot id. |
| `set_states(states, collide=False, wait=True)` | `list[StateResult]` | Many robots in one message. `states` is a dict or a list of pairs, `{Robot or id: RobotState or Pose}`. With `wait=False` the request is acknowledged and the result is `[]`; it does not wait for application on the game thread. |

`flightforge.ROBOT_NAMES` lists the shipped names: `x500`, `t650`, `a300`, `robofly`, `wing`, `wing_2`,
`gimbal`, `empty`, `drone10`, `drone20`. Robot descriptions are covered in
[Robot description](../../api/robot-description.md) and [Robots](../../guide/concepts/robots.md).

```python
from flightforge import Pose, RobotState

a = sim.spawn_robot(Pose.at(0.0, 0.0, 2.0), "x500", label="uav1")
b = sim.spawn_robot(Pose.at(3.0, 0.0, 2.0), "x500", label="uav2")
results = sim.set_states({a: Pose.at(0.0, 1.0, 2.0), b: RobotState(base=Pose.at(3.0, 1.0, 2.0))}, collide=True)
for r in results:
    print(r.robot_id, r.base.position, r.hit)
```

## Module-level helpers

| Name | Meaning |
|---|---|
| `API_MAJOR` | 1. |
| `DEFAULT_PORT` | 8600. |
| `ROBOT_NAMES` | Shipped robot names. |
| `Pose`, `quat_from_rpy`, `rpy_from_quat`, `quat_multiply`, `quat_conjugate`, `quat_rotate` | Geometry; see [Robots](robots.md#poses-and-quaternions). |
| `message(type_name, **fields)`, `Message` | Build or wrap a wire table by schema name. |
| `FlightForgeError`, `FlightForgeConnectionError` | Errors; the second also subclasses `ConnectionError`. |
| `Weather`, `GraphicsQuality`, `CaptureMode`, `SensorType`, `RobotKind`, `PixelFormat`, `Compression`, `Eye`, `FisheyeLens`, `Projection`, `JointType` | Wire enums. |
