---
title: Robot description YAML
sidebar_position: 7
---

Two YAML documents describe robots in FlightForge 1.x:

1. the **robot description** the simulator returns from `get_description` (`GetDescriptionResponse.yaml`), an abbreviated representation of the structured `links`, `joint_names` and `mounts` fields rather than a guaranteed lossless serialization;
2. the **external model sidecar**, a YAML file next to a `.glb` model that tells the simulator where the model's propellers are. This is the only robot YAML the simulator *reads* in 1.x.

For the concepts behind both (links, joints, state order) see [Robots and descriptions](../guide/concepts/robots.md).

:::warning Spawning from a description is not available in 1.x
`SpawnRobotRequest.description_yaml` is part of the schema but the simulator answers it with "description_yaml is not supported yet: spawn a shipped frame or a model by name". Robots are spawned by `name`; custom geometry comes in as an [external model](#external-model-sidecar). Treat the description below as an output format, not an input.
:::

## Robot description (output of `get_description`)

### Example

`get_description` on a freshly spawned `x500`:

```yaml
name: x500
kind: MULTIROTOR
class:
links:
  - name: base_link
    mesh: /FlightForgePlugin/Meshes/_Drones_/x500/x500.x500
  - name: prop_rl
    parent: base_link
    mesh: /FlightForgePlugin/Meshes/Propellers/propeller_X500.propeller_X500
    pose: {position: [-0.188, 0.188, 0.065]}
    joint: {type: continuous, axis: [0, 0, 1]}
  - name: prop_rr
    parent: base_link
    mesh: /FlightForgePlugin/Meshes/Propellers/propeller_X500.propeller_X500
    pose: {position: [-0.188, -0.188, 0.065]}
    joint: {type: continuous, axis: [0, 0, 1]}
  - name: prop_fl
    parent: base_link
    mesh: /FlightForgePlugin/Meshes/Propellers/propeller_X500.propeller_X500
    pose: {position: [0.188, 0.188, 0.065]}
    joint: {type: continuous, axis: [0, 0, 1]}
  - name: prop_fr
    parent: base_link
    mesh: /FlightForgePlugin/Meshes/Propellers/propeller_X500.propeller_X500
    pose: {position: [0.188, -0.188, 0.065]}
    joint: {type: continuous, axis: [0, 0, 1]}
```

### Keys

| Key | Type | Meaning |
|---|---|---|
| `name` | string | The name the robot was spawned with. |
| `kind` | enum | `RobotKind` name: `GENERIC`, `MULTIROTOR`, `FIXED_WING`, `GROUND`, `SURFACE`, `UNDERWATER`. |
| `class` | string | Segmentation class path of the robot's mesh (e.g. `vehicle/drone`), empty when unlabelled. Same as `GetDescriptionResponse.segmentation_class`. See [segmentation](../guide/sensors/segmentation.md). |
| `links` | list | `base_link` first, then the child links in joint order. |
| `links[].name` | string | Link name, unique within the robot. |
| `links[].parent` | string | Parent link; absent on `base_link`. |
| `links[].mesh` | string | Unreal object path of the link's static mesh; for an external model, the path of the imported mesh. |
| `links[].pose.position` | `[x, y, z]`, m | Link origin relative to the parent at joint zero, parent frame (x forward, y left, z up). The YAML omits the orientation; the structured `LinkInfo.origin` carries the full pose. |
| `links[].joint.type` | string | `continuous` for every child link in 1.x. |
| `links[].joint.axis` | `[x, y, z]` | Unit axis in the link frame; `[0, 0, 1]` for propellers. |

There is no `mounts` key in the YAML; robots have no mounts in 1.x.

### Structured fields

The structured fields are available without parsing YAML and can be richer than the YAML (notably, `LinkInfo.origin` retains orientation):

| `GetDescriptionResponse` field | Type | Notes |
|---|---|---|
| `name` | string | |
| `kind` | `RobotKind` | |
| `segmentation_class` | string | |
| `links` | `[LinkInfo]` | `name`, `parent` (empty for the base link), `joint_type` (`JointType`), `joint_axis` (`Vec3`, unit, link frame), `origin` (`Pose` relative to the parent at joint zero; absent on the base link), `mesh`. |
| `joint_names` | `[string]` | Links with a movable joint, in the order of `RobotState.joint_positions` and `joint_velocities`. |
| `mounts` | `[MountInfo]` | `name`, `link`, `pose` relative to the link. Empty in 1.x. |
| `yaml` | string | The YAML above. |

`JointType` values: `FIXED` (0), `REVOLUTE` (1), `CONTINUOUS` (2), `PRISMATIC` (3), `FLOATING` (4). Only `FIXED` (the base link) and `CONTINUOUS` (propellers) occur in 1.x. Full enum definitions are in [schema types](./schema-types.md).

### Joint order for the built-in frames

The quadrotor frames (`x500`, `t650`, `a300`, `robofly`, `gimbal`) report four continuous joints in this order:

| Index | Link | Position |
|---|---|---|
| 0 | `prop_rl` | rear left |
| 1 | `prop_rr` | rear right |
| 2 | `prop_fl` | front left |
| 3 | `prop_fr` | front right |

An external model with a sidecar appends one joint per sidecar propeller, in file order. `GENERIC` robots (`empty`, a model without sidecar) report no joints.

## External model sidecar

Any spawn `name` that is not a packed frame is looked up as a glTF model on disk. This is how a packaged simulator gets a robot it was not built with.

### Where models are found

The simulator searches, in order:

1. `<host project>/FlightForge/Models/`
2. the plugin's `Content/ExternalModels/` (ships `drone10` and `drone20`)

For a spawn name `mybot` it accepts `mybot.glb`, `mybot.gltf`, `mybot/mybot.glb` or `mybot/mybot.gltf` in each directory. A name that already ends in `.glb`/`.gltf` is taken as a file name relative to these directories, or as an absolute path.

The sidecar is the model's path with the extension replaced by `.yaml` (`mybot/mybot.glb` reads `mybot/mybot.yaml`). Without a sidecar the model spawns as a `GENERIC` robot with no joints; a parse error is logged and treated the same way.

### Example

```yaml
mybot:            # any top-level keys besides the ones below are ignored

propeller_mesh: /FlightForgePlugin/Meshes/Propellers/propeller_X500.propeller_X500

propellers:
  - name: prop_1
    location: [0.27928, -0.291396, 0.0078]
    orientation: [0, 0, 0]
    scale: [1, 1, 1]
  - name: prop_2
    location: [0.281695, 0.291191, 0.016099]
  - name: prop_3
    location: [-0.278683, 0.291324, 0.016313]
  - name: prop_4
    location: [-0.279624, -0.291879, 0.011886]
```

### Keys

| Key | Type | Default | Meaning |
|---|---|---|---|
| `propeller_mesh` | string | `/FlightForgePlugin/Meshes/Propellers/propeller_X500.propeller_X500` | Unreal object path of the mesh used for every propeller. |
| `propellers` | list | empty | One entry per propeller; each becomes a `CONTINUOUS` joint. |
| `propellers[].name` | string | `Propeller_<index>` | Link and joint name. Made unique if it clashes with another component name. |
| `propellers[].location` | `[x, y, z]`, m | `[0, 0, 0]` | Propeller origin relative to the base link: x forward, y left, z up. |
| `propellers[].orientation` | `[roll, pitch, yaw]`, deg | `[0, 0, 0]` | Propeller rotation. `rotation` is accepted as a synonym. |
| `propellers[].scale` | `[x, y, z]` | `[1, 1, 1]` | Mesh scale. |

Two layouts are accepted: a mapping with a `propellers` key (above), or a bare top-level sequence whose first nested sequence is the propeller list. Entries that are not mappings are skipped but still count for the default `Propeller_<index>` names. A file that lists no propellers is valid and spawns a robot without joints.

:::note Orientation convention
`location` is converted from the right-handed base frame into Unreal, but `orientation` is handed to Unreal as a roll/pitch/yaw rotator without conversion. For propellers that only need a position, leave it at zero.
:::

### Spawning it

```python
uav = sim.spawn_robot((0.0, 0.0, 1.0), "mybot")
print(uav.description().joint_names)    # ['prop_1', 'prop_2', 'prop_3', 'prop_4']
```

Propellers of an external model idle-spin like those of the built-in frames until a client sets `joint_velocities`; see [Robots and descriptions](../guide/concepts/robots.md).
