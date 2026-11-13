---
title: Engine patch
sidebar_position: 3
---

FlightForge builds and runs on a stock UE 5.7 engine. The engine patch is optional: it exports seven functions from the engine's `Renderer` module, so a plugin can call renderer internals that Epic doesn't expose. The patch contains no engine source. `tools/apply_engine_patch.py` adds the `RENDERER_API` export macro in front of seven existing declarations in a source checkout of UE 5.7, and the engine is then rebuilt.

## What it changes

The script edits four headers under `Engine/Source/Runtime/Renderer/Private/`:

| Header | Declaration made `RENDERER_API` |
|---|---|
| `Nanite/NaniteCullRaster.h` | `Nanite::InitRasterContext`, `Nanite::IRenderer::Create`, `Nanite::FConfiguration::SetViewFlags` |
| `Nanite/NaniteShared.h` | `Nanite::CreatePackedViewFromViewInfo`, `Nanite::FPackedViewArray::Create` |
| `SceneRendering.h` | `FViewInfo::GetShaderParameters` |
| `ScenePrivate.h` | `FScene::GetPrimitiveSceneInfo` |

It also writes a marker file, `Engine/Build/FlightForgeEnginePatch.json`, holding the number of exported declarations.

Each edit is anchored on the exact text of the declaration line. The script:

- refuses an installed engine (one with `Engine/Build/InstalledBuild.txt`), because an installed engine can't be rebuilt;
- refuses any engine version other than 5.7, read from `Engine/Build/Build.version`;
- fails, naming the header, if a declaration's text matches anything other than exactly once, so a changed engine header is reported instead of silently skipped;
- is idempotent: running it twice changes nothing the second time.

## Why

FlightForge's instance-segmentation camera draws every primitive's instance id in its own mesh pass (`FSegIdViewExtension`, `FlightForgeShaders/Private/SegIdPass.cpp`). Nanite geometry never enters a mesh pass, so it can't be drawn there. The exact solution is to rasterize Nanite again for the camera's view into a visibility buffer of the plugin's own, then map each pixel's cluster back to its primitive and its id. The Nanite raster entry points are private to the `Renderer` module, so the plugin can only link against them on an engine that exports them.

That path is compiled only when `FLIGHTFORGE_NANITE_IDS` is defined to 1. It defaults to 0 in `SegIdPass.cpp`:

```cpp
#ifndef FLIGHTFORGE_NANITE_IDS
#define FLIGHTFORGE_NANITE_IDS 0
#endif
```

:::note
`FlightForgeShaders.Build.cs` doesn't read the marker file yet, so applying the patch doesn't enable the Nanite path by itself. To build it, define the macro in the module, for example `PrivateDefinitions.Add("FLIGHTFORGE_NANITE_IDS=1");` in `FlightForgeShaders.Build.cs`, and build against the patched engine. On an unpatched engine that definition fails at link time.
:::

## On a stock engine

With `FLIGHTFORGE_NANITE_IDS` at 0, Nanite pixels get their ids from the custom stencil instead (`AddStencilClassFill`, shader `Shaders/SegIdStencilFill.usf`):

- each Nanite actor gets a stable slot from 1 to 255, written into its components' custom stencil (Nanite does write custom depth and stencil);
- each segmentation job carries a 256-entry table from slot to id colour, and a compute pass resolves the stencil through it;
- the stencil value an actor had before is remembered, so class lookups and the lidar still report hand-tagged classes.

Limits of the fallback: at most 255 Nanite actors per level get an id, and the legacy RGB segmentation camera (`URgbSegCamera`) sees the slot number rather than a class on Nanite meshes. The console variable `FlightForge.SegId.StencilFill` controls the pass: 1 (default) resolves Nanite ids from the slots, 0 leaves Nanite pixels unlabelled, 2 paints every raw stencil value for debugging.

Everything else (all sensors, all ops) works the same on both engines. The patch matters only when the simulator is compiled. Users of a packaged simulator need nothing, and whether a binary has exact Nanite ids depends on the engine and define it was built with.

## Apply and verify

The script takes the engine root, the directory containing `Engine/`:

```bash
python3 tools/apply_engine_patch.py /path/to/UnrealEngine            # apply
python3 tools/apply_engine_patch.py /path/to/UnrealEngine --check    # report, exit 1 if anything is missing
python3 tools/apply_engine_patch.py /path/to/UnrealEngine --revert   # undo, remove the marker
```

`--check` prints `7/7 declarations exported` and exits 0 on a fully patched engine. Applying prints how many declarations it exported and that it wrote the marker.

After applying, rebuild the engine: the `Renderer` module and everything that links it. On Linux, rerun the editor build in the engine root (`make`, or `Engine/Build/BatchFiles/Linux/Build.sh UnrealEditor Linux Development`). Then rebuild the host project against that engine as in [Build from source](./build-from-source.md).

The patch also prepares further work that isn't built yet: one scene render shared by many cameras, GPU ray-traced lidar, and a primitive-id channel in the main render. Each of these has to keep a working fallback on a stock engine.
