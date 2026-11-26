---
title: Gaussian splats (ModelForge)
sidebar_position: 8
---

A scene captured as a 3D Gaussian splat can be used as a FlightForge world. The splat is drawn by the **ModelForge** Unreal plugin (`ModelForgeSplat`), which sits beside the FlightForge plugin in the host project. FlightForge itself has no splat code: it renders the scene through its normal cameras and queries its collision geometry like any other level. ModelForge is a separate dependency and is not included in the FlightForge repositories; no public ModelForge download or documentation was found during this audit.

![A Gaussian-splat reconstruction of a graffiti-covered hall with camping gear in front.](/img/shots/splat-world.jpg)

*ModelForge splat world MF_Berlin at HIGH quality: get_viewport_image taken from a 1600x900, 75 degree RGB camera pose 9 m from a hovering x500.*

![The viewport image beside the RGB sensor frame from the same pose, the sensor frame looking hazier.](/img/shots/splat-compare.jpg)

*MF_Berlin at HIGH quality from the same 1600x900, 75 degree camera pose: get_viewport_image (left) and the RGB sensor read (right).*

:::note Status
This integration has been tried with one captured scene and one version of the ModelForge plugin (0.13.0). It is a working setup, not a supported feature. Treat the limits below as the current state.
:::

## What works

| Capability | Status |
|---|---|
| RGB cameras | Render the splat. |
| Collision | Robot movement sweeps hit a hidden collision mesh that comes with the scene. |
| Lidar and rangefinder | Hit that collision mesh, not the splat itself. |

The splat is a rendering effect; the physics and the ray-traced sensors see only the collision mesh. In the scene tested, the mesh covered only part of the captured area and had holes; wherever it is missing, there is nothing to collide with or measure.

## What does not work

- **The depth camera sees nothing.** It reads the engine's scene depth, and the splat is drawn in a post-process step that writes no depth; the collision mesh is invisible to cameras. See the [depth camera](../sensors/depth-camera.md).
- **Level of detail follows the main viewport only.** The plugin's splat detail cut is computed for the main view, and scene captures are skipped. A drone camera far from where the main viewport looks may therefore draw a coarser splat than expected. [`get_viewport_image`](../../api/sim-ops.md#get_viewport_image) puts the viewport on a camera's pose and returns its frame, which shows the viewport's own look from that spot.
- **Segmentation, weather and time of day are unverified on splat scenes.** The tested integration did not establish whether splat pixels receive usable segmentation ids, or whether a particular imported scene includes a supported sky system or movable lights. Inspect an instance-segmentation capture and its instance map (or an RGB segmentation capture) to check the pixels themselves; `get_class_map` only interprets ids and can be nonempty even when every splat pixel is unlabelled. Use `get_daytime` for the sky check.

## Setting up a splat world

The setup lives in the host project, not in FlightForge:

1. Copy the ModelForge plugin into the host project's `Plugins/` directory and enable it in the `.uproject`. Remove any prebuilt `Binaries` and the plugin's `"Installed"` marker so Unreal Build Tool builds it from source against your engine.
2. Import the scene with the plugin's import commandlet, which builds a map (and the splat data beside it) from the exported scene. The commandlet exited with code 1 in the tested project because of an unrelated warning in the host project, so judge it by its output and the resulting map.
3. Package or run the map like any [custom world](./custom-worlds.md): a PlayerStart with Player Start Tag `UAV`, collision on the mesh, and the map in the build.

:::warning Coordinates
Scenes exported in a local east-north-up (ENU) frame, in metres, map to Unreal as `X = E * 100`, `Y = -N * 100` in cm, and the splat actor sits at the level origin. The [ground frame](../concepts/frames-and-units.md#the-ground-frame) is the PlayerStart's, so place the PlayerStart where you want the flight's origin to be, and convert between the two with `get_world_origin` ([World queries](./world-queries.md#world-origin)).
:::

## First start

- The first start after a shader change in the plugin recompiles shaders, which took about 15 minutes in one build. The simulator's port opens **before** the map is ready, so a client that connects early can reach it and fail on the first world operations; retry `get_info` until the world answers.
- After updating the ModelForge plugin, rerun the import so the map and its splat data match the new version.

## Performance

A splat world is cheap for the GPU and expensive for the CPU. Measured with one robot and no sensors on the same machine as the other worlds, it ran at 494 fps at quality `low` and 179 fps at `high`, keeping five to six CPU cores busy. On an integrated GPU one RGB camera at 10 Hz delivered 6.8 frames per second and halved the frame rate. See [Performance and hardware](../performance.md).
