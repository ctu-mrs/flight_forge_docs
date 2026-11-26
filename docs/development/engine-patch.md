---
title: Engine patch
sidebar_position: 3
---

FlightForge builds and runs on a stock UE 5.7 engine. The engine patch is optional: it makes four changes to a source checkout of UE 5.7 that a plugin can't make from outside, and the engine is then rebuilt. The patch contains no engine source. `tools/apply_engine_patch.py` edits the engine's own files in place: it adds the `RENDERER_API` export macro in front of seven existing declarations in the `Renderer` module, and makes small, anchored text replacements elsewhere in the renderer and in `VulkanRHI`. Use engine **5.7.4** (`5.7.4-release`): the stock 5.7.0 build has a heap-corruption bug in `FVulkanDynamicRHI::RHICreateTransition` that crashes a simulator mid-run now and then, and 5.7.4 fixes it.

## What it changes

The script writes four features, listed in the marker file:

| Feature | What it does |
|---|---|
| `nanite_ids` | exports seven `Renderer` declarations so the instance-segmentation camera can rasterize Nanite and read exact ids; see [Why](#why) |
| `lumen_view_origins` | lifts the cap of two view origins (`LUMEN_MAX_VIEWS`) in Lumen's surface cache card culling, so cards are kept around every view the plugin hands a family (`FlightForge.Lumen.AllViewOrigins.Max`) |
| `shared_radiance_cache` | adds `r.Lumen.RadianceCache.ShareOrigin`: view states that share an origin share their target's screen-probe and translucency-volume radiance caches, on one probe clock that ticks in the frames the group renders. The plugin turns it on for a robot's colour cameras (`FlightForge.Lumen.SharedRadianceCache`) |
| `vulkan_gpu_timeout` | adds `r.Vulkan.GPUTimeoutSeconds` (see below) |

The exports are in four headers under `Engine/Source/Runtime/Renderer/Private/`:

| Header | Declaration made `RENDERER_API` |
|---|---|
| `Nanite/NaniteCullRaster.h` | `Nanite::InitRasterContext`, `Nanite::IRenderer::Create`, `Nanite::FConfiguration::SetViewFlags` |
| `Nanite/NaniteShared.h` | `Nanite::CreatePackedViewFromViewInfo`, `Nanite::FPackedViewArray::Create` |
| `SceneRendering.h` | `FViewInfo::GetShaderParameters` |
| `ScenePrivate.h` | `FScene::GetPrimitiveSceneInfo` |

The other three features edit `Lumen/LumenSceneRendering.cpp`, `Lumen/LumenRadianceCache.cpp`, `Lumen/LumenScreenProbeGather.cpp`, `Lumen/LumenIrradianceFieldGather.cpp`, `Lumen/LumenTranslucencyVolumeLighting.cpp`, `RendererScene.cpp` and `ScenePrivate.h` in the same directory, and `Engine/Source/Runtime/VulkanRHI/Private/VulkanSubmission.cpp`. In all, 25 edits (7 exports, 6 line replacements, 12 inserted blocks).

It also writes a marker file, `Engine/Build/FlightForgeEnginePatch.json`, holding the feature names and the edit counts. `FlightForgeShaders.Build.cs` reads it: its presence defines `FLIGHTFORGE_NANITE_IDS=1`, and the `shared_radiance_cache` feature defines `FLIGHTFORGE_SHARED_RADIANCE_CACHE=1`.

### Vulkan GPU timeout \{#vulkan-gpu-timeout\}

`r.Vulkan.GPUTimeoutSeconds` defaults to `0` (off). A GPU channel that the driver kills never returns `VK_ERROR_DEVICE_LOST`, so without the variable the Vulkan interrupt thread waits on its submissions forever and the simulator hangs. When the same head submissions stay unfinished for longer than the value, the thread logs an error, marks the GPU crashed and terminates through the engine's GPU crash path: breadcrumbs (with `-gpucrashdebugging`), `OnGPUCrash`, exit. Use it when a hang needs a trace. The plugin's own [`FlightForge.GpuWatchdog.Timeout`](./cvars.md#diagnostics) catches a stuck render thread, not a stuck GPU.

Each edit is anchored on the exact text of the declaration or line. The script:

- refuses an installed engine (one with `Engine/Build/InstalledBuild.txt`), because an installed engine can't be rebuilt;
- refuses any engine version other than 5.7, read from `Engine/Build/Build.version`;
- fails, naming the file, if an anchor matches anything other than exactly once, so a changed engine file is reported instead of silently skipped;
- is idempotent: running it twice changes nothing the second time.

## Why

FlightForge's instance-segmentation camera draws static and dynamic mesh batches, including skeletal meshes, with their instance ids (`FSegIdViewExtension`, `FlightForgeShaders/Private/SegIdPass.cpp`). Translucent batches such as glass and particles are skipped. Nanite geometry never enters those mesh passes, so it can't be drawn there. The exact solution is to rasterize Nanite again for the camera's view into a visibility buffer of the plugin's own, then map each pixel's cluster back to its primitive and its id. The Nanite raster entry points are private to the `Renderer` module, so the plugin can only link against them on an engine that exports them.

That path is compiled only when `FLIGHTFORGE_NANITE_IDS` is 1, which `FlightForgeShaders.Build.cs` sets when the engine carries the marker file.

:::note
On an engine without the patch the marker is absent and `FLIGHTFORGE_NANITE_IDS` is 0. On a patched one it is 1, with no change to the project. After applying or reverting the patch, rebuild the engine and then the plugin.
:::

## On a stock engine

With `FLIGHTFORGE_NANITE_IDS` at 0, Nanite pixels get their ids from the custom stencil instead (`AddStencilClassFill`, shader `Shaders/SegIdStencilFill.usf`):

- each Nanite actor gets a stable slot from 1 to 255, written into its components' custom stencil (Nanite does write custom depth and stencil);
- each segmentation job carries a 256-entry table from slot to id colour, and a compute pass resolves the stencil through it;
- the stencil value an actor had before is remembered, so class lookups and the lidar still report hand-tagged classes.

Limits of the fallback: at most 255 Nanite actors per level get an id, and the stencil pass is the only source of Nanite ids. [`FlightForge.SegId.StencilFill`](./cvars.md#segmentation) controls it: 1 (default) resolves Nanite ids from the slots, 0 leaves Nanite pixels unlabelled, 2 paints every raw stencil value for debugging.

Without the other three features, the plugin runs one radiance cache per view and keeps Lumen cards around at most two views. Everything else (all sensors, all ops) works the same on both engines. The patch matters only when the simulator is compiled. Users of a packaged simulator need nothing, and whether a binary has exact Nanite ids depends on the engine and define it was built with.

## Apply and verify

The script takes the engine root, the directory containing `Engine/`:

```bash
python3 tools/apply_engine_patch.py /path/to/UnrealEngine            # apply
python3 tools/apply_engine_patch.py /path/to/UnrealEngine --check    # report, exit 1 if anything is missing
python3 tools/apply_engine_patch.py /path/to/UnrealEngine --revert   # undo, remove the marker
```

`--check` prints `25/25 edits applied` and exits 0 on a fully patched engine. Applying prints how many edits it made and that it wrote the marker.

After applying, rebuild the engine: the `Renderer` module and everything that links it. On Linux, rerun the editor build in the engine root (`make`, or `Engine/Build/BatchFiles/Linux/Build.sh UnrealEditor Linux Development`). Then rebuild the host project against that engine as in [Build from source](./build-from-source.md).
