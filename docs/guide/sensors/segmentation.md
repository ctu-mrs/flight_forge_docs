---
title: Segmentation
sidebar_position: 9
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

FlightForge labels the world in two separate channels:

- an **instance** id, one per actor (this tree, that car), assigned automatically;
- a **class** id, one node of a configurable class tree (`vegetation/tree/conifer`, `vehicle/car`), assigned by rules.

Three things report them, and they agree on the same object: the **instance segmentation camera** (a panoptic image), the **lidar** labels, and the world's **class map** that names the classes.

## Instance segmentation camera

`SensorType.INSTANCE_SEG_CAMERA` (id 8) renders a dedicated mesh pass that paints each mesh with its id. There is no shading, anti-aliasing or lens blur, so pixels never blend and an id read at a pixel is exact.

![Instance segmentation with a random colour per id, next to a 50 percent overlay on the RGB frame.](/img/shots/segmentation.jpg)

*Instance segmentation camera in dead_spruce_forest at 17:15, HIGH quality, 1280x720, 90 degrees: one palette colour per instance id (left) and a 50 percent blend over the RGB frame (right); trees merge into few ids.*

### Output

`get_instance_seg_data` returns `InstanceSegDataResponse`: `stamp` (s, sim) and an `Image` with `format = RGBA8`, always PNG-compressed (label cameras ignore `encoding`, as a lossy codec would invent ids):

| Channel | Meaning |
|---|---|
| R, G, B | Instance id, `R + (G << 8) + (B << 16)` (24 bits). `0` is background: sky and anything not drawn. |
| A | Class id, 0 to 255. `0` is unclassified. |

`get_instance_seg_map` returns `InstanceSegMapResponse`, a list of entries `id`, `actor` (the actor's full Unreal path name) and `class_id`. It lists every actor with a visible mesh at the time of the map's capture, not only those inside the camera frame. **The current asynchronous implementation does not guarantee an atomic image/map pair:** while a capture is in flight, a map read can be newer than the latest completed image, so strict per-pixel associations must not assume they always agree.

Instance ids start at 1, are assigned to an actor the first time a render or a lidar scan meets it, and stay stable while the world runs; all meshes of one actor share its id. A world switch starts over. The ids are the same for every instance camera and for the lidar.

### Configuration

The camera uses the RGB camera's config table (`RgbCameraConfig`) through `get_rgb_camera_config` / `set_rgb_camera_config` **with the camera's `sensor_id`** (without an id those ops go to the RGB camera). Read-modify-write, as for [RGB](./rgb-camera.md).

| Field | Used | Default |
|---|---|---|
| `mount` | yes | (0.25, 0, 0) m |
| `fov`, `width`, `height` | yes | 90°, 640, 480 |
| `capture_rate` | yes | 30 Hz of simulated time |
| `intrinsics`, `distortion` | yes: the id image is warped with nearest-neighbour sampling, so it can mirror the calibration of an RGB camera exactly | off |
| `show_debug_camera` | yes | false |
| everything else (`encoding`, noise, exposure, HDR, motion blur, ...) | ignored | |

To label what an RGB camera sees, give both cameras the same mount, resolution and intrinsics/distortion.

## How objects get classes

A class is assigned per mesh component, in this order, and the first match wins:

1. an **explicit class** from the scene editor: `class` or `stencil` on an object in a [spawn YAML](../../api/scene-yaml.md);
2. **ini rules** in the project settings (Project Settings, FlightForge Segmentation): a match type (asset path, actor class or actor tag), a pattern and a class id; they show up in the tree as `class_<n>`;
3. **rules** in the class tree file;
4. the **folder** of the mesh asset under a classified root;
5. otherwise `0`, unclassified (the lidar reports an unclassified landscape hit as class 1).

The class tree is `Config/FlightForgeClasses.yaml` in the host project (the file name is a setting). The plugin ships a draft to copy, `FlightForgePlugin/Config/FlightForgeClasses.yaml` (its `rules` list is empty). The shape of the file:

```yaml
classes:                       # id fixed forever; parents are implied by the path
  - {id: 1,  path: terrain}
  - {id: 11, path: vegetation/tree}
  - {id: 12, path: vegetation/tree/conifer}
roots:                         # folders whose sub-folders spell the class path
  - /Game/Assets
rules:                         # first match wins, before the folder derivation
  - {class_name: "Landscape*", class: terrain}
  - {path: "/Game/EuropeanBeech/*", class: vegetation/tree/broadleaf}
  - {tag: forest, class: vegetation/tree}
```

- `classes` is a tree of paths, one id per node. **Ids are append-only**: a dataset written with id 12 must mean conifer forever, so new nodes get fresh ids and nothing is renumbered. Ids are 1 to 255.
- `roots` are content folders whose sub-folders are the class path: `/Game/Assets/Vegetation/Tree/Conifer/SM_Spruce` is a conifer (case-insensitive; a sub-folder nobody registered falls back to its nearest registered ancestor).
- `rules` match a mesh asset path with a wildcard (`path`), an actor class name wildcard (`class_name`) or an actor tag (`tag`), and name the `class` by tree path or by bare id. Use them to map marketplace packs without moving their assets. The shipped file has no rules.

The shipped tree:

| Branch | Classes |
|---|---|
| `terrain` 1 | `road` 2, `sidewalk` 3, `grass` 4, `rock` 5, `water` 6 |
| `vegetation` 10 | `tree` 11 (`conifer` 12, `broadleaf` 13, `dead` 14), `bush` 15, `ground_cover` 16 |
| `structure` 20 | `building` 21 (`wall` 22, `roof` 23), `wall` 24, `fence` 25, `pole` 26, `power_line` 27, `tower` 28, `sign` 29, `door` 30, `window` 31, `stairs` 32, `pipe` 33 |
| `vehicle` 40 | `car` 41, `truck` 42, `aircraft` 43, `drone` 44 |
| `living` 50 | `person` 51, `animal` 52 |
| `prop` 60 | `container` 61, `box` 62, `machinery` 63, `furniture` 64, `debris` 65, `gate_target` 66 |
| `sky` 70 | |

### The class map: `get_class_map`

`get_class_map` (a sim op) returns every class the world knows as `{id, parent_id, path}` (`parent_id` is 0 at the top level) plus a `hash` over ids and paths. Sensors emit the registered id selected by the explicit class, matching rule or nearest folder ancestor; that can be an internal node, not necessarily a leaf. To get a coarser level, collapse an id through its ancestors, so one image serves every granularity (depth 1 for `vegetation`, depth 2 for `tree`, or the leaf). Save the class map next to a dataset, keyed by its hash, as its legend.

## Reading it

<Tabs groupId="client">
<TabItem value="python" label="Python">

```python
from flightforge import Pose, SensorType, Simulator

sim = Simulator()
uav = sim.spawn_robot((0.0, 0.0, 3.0), "x500")
seg = uav.add_sensor(SensorType.INSTANCE_SEG_CAMERA, Pose.at(0.25, 0.0, 0.0))

ids, classes, stamp = uav.panoptic(seg)      # (H, W) uint32 and (H, W) uint8
actors = uav.instance_map(seg)               # latest map; see the async consistency warning above
per_instance = uav.instance_classes(seg)     # {instance id: class id}

tree = sim.class_map()                       # {class id: {"path", "parent_id"}}
coarse = sim.collapse_classes(classes, 2)    # selected ids to the ancestor at depth 2
```

`uav.instance_segmentation(seg)` returns just `(ids, stamp)`.

</TabItem>
<TabItem value="cpp" label="C++">

```cpp
const auto seg = uav.AddSensor(wire::SensorType::INSTANCE_SEG_CAMERA, Pose::At(0.25, 0.0, 0.0));

const auto image = uav.GetInstanceSegData(*seg);     // PNG, RGBA8: decode it, e.g. with stb_image
// pixel: id = r | g << 8 | b << 16, class = a
const auto map = uav.GetInstanceSegMap(*seg);        // entries: id, actor, class_id

const auto classes = sim.GetClassMap();              // classes: id, parent_id, path; hash
```

</TabItem>
<TabItem value="ros" label="ROS 2">

```yaml
sensors:
  instance_seg:
    n_sensors: 1
    default:
      rate: 5.0                                    # Hz
      width: 640
      height: 480
      fov: 120.0                                   # deg
      offset: {x: 0.14, y: 0.0, z: 0.0}            # m
      rotation: {roll: 0.0, pitch: 0.0, yaw: 0.0}  # deg
```

Publishes `sensor_msgs/Image` with encoding `32SC1` (the instance id per pixel, 0 background) on `/<uav>/instance_seg_<i>/image_raw`, `CameraInfo` on `camera_info`, and a latched `mrs_uav_flightforge_simulator/msg/InstanceMap` (`ids`, `actors`, `class_ids`) on `/<uav>/instance_seg_<i>/labels`. The per-pixel class is not in the image: look it up per instance in `class_ids`. The `rgb_segmented` block is retired since API 1.5: the node skips those cameras with a warning, use `instance_seg`.

</TabItem>
</Tabs>

## Lidar labels

`get_lidar_scan` with `with_labels` adds `class_id` (`int32`, `-1` for no return) and `instance_id` (`uint32`, `0` for no return) per point, from the same tagger as the camera. See [Lidar](./lidar.md).

## Limitations

- **Translucent materials.** Primitives using translucent blend modes (for example glass and particles) are skipped by the instance pass. Skeletal meshes are supported through the dynamic-mesh path.
- **Nanite.** Nanite meshes never enter a regular mesh pass. Each Nanite actor gets one of 255 stencil slots, which resolves to its full instance id and class in the instance camera. A level with more than 255 distinct Nanite actors leaves the rest **unlabelled** in the image (a warning is logged); the lidar is not affected.
- Class ids are limited to 1 to 255 in the image (the alpha channel and the stencil).
- Unclassified actors report class 0. The shipped tree has no rules, so a project's own `FlightForgeClasses.yaml` decides how much of a world is classified.
- A first read can fail with "the instance camera has no frame yet" while the pass warms up; retry it. See [Performance](../performance.md) for the cost: the instance camera adds game-thread time for collecting the draw list in addition to its GPU render.
