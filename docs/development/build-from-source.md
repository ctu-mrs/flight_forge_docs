---
title: Build from source
sidebar_position: 2
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

The plugins in this repository are not a standalone application. You build them by placing them in a host Unreal Engine 5.7 project and compiling that project with Unreal Build Tool (UBT). This page walks through it.

:::tip Automated project setup
For a step-by-step host-project guide and the idempotent `tools/setup_unreal_project.py` script that handles dependencies and settings, start with [Set up an Unreal project](../guide/getting-started/unreal-project-setup.md).
:::

## Choose an engine

| Engine | Get it from | Use it when |
|---|---|---|
| Launcher (installed) build of UE 5.7 | Epic Games Launcher, or the Linux binary download | You work on the plugin, sensors or ops. Everything compiles and runs. Take **5.7.4**: the 5.7.0 binary can corrupt its heap in `RHICreateTransition` and crash a run now and then. |
| Source build of UE 5.7 | `EpicGames/UnrealEngine` on GitHub, tag `5.7.4-release` (needs a GitHub account linked to an Epic account) | You need what the [engine patch](./engine-patch.md) unlocks (exact Nanite ids, a shared Lumen radiance cache, more Lumen view origins, a GPU hang report), or you build release binaries. An installed engine can't be patched. |

The modules set `DefaultBuildSettings = BuildSettingsVersion.V6` and `IncludeOrderVersion = EngineIncludeOrderVersion.Unreal5_7`, so 5.7 is the minimum. `tools/apply_engine_patch.py` refuses any engine other than 5.7.

To build a source engine on Linux, follow Epic's instructions: run `./Setup.sh` and `./GenerateProjectFiles.sh` in the engine root, then build the editor (`make`). Expect the checkout plus dependencies to take close to 90 GB before the build.

## Get the plugin sources

:::note Development-branch access
As of 2026-11-13, the public `ctu-mrs/flight_forge` repository does not publish a `v1.0` branch. The following command works only once that branch is published or when your account has access to the development branch; without it, Git reports `Remote branch v1.0 not found`. The public `master` branch is the older 0.x implementation and cannot be substituted.
:::

```bash
git clone -b v1.0 https://github.com/ctu-mrs/flight_forge.git
cd flight_forge
pip install gitman
gitman install        # fetches glTFRuntime and applies patches/gltfruntime-ue57.patch
```

After `gitman install`, `glTFRuntime/` resolves to `.gitman/glTFRuntime`.

## Create the host project

The host project holds the worlds (maps, meshes, materials), and the plugin provides the simulator. The project with the full FlightForge world content is not included in the public plugin repository and has no public download. For plugin development, any UE 5.7 project works, but reproducing the built-in worlds requires that separate host content.

1. Create a **C++** project in UE 5.7 (for example the Blank template with C++ selected). A C++ project ships a `Source/` directory and a `<Project>Editor` target, which UBT needs to compile source plugins.
2. Put the plugins under the project's `Plugins/` directory:

   ```text
   <Project>/Plugins/
   ├── FlightForgePlugin/     from flight_forge/FlightForgePlugin
   ├── UnrealYAML/            from flight_forge/UnrealYAML
   ├── glTFRuntime/           from flight_forge/.gitman/glTFRuntime
   └── UINavigation/          optional, from flight_forge/UINav3Plugin_5.4
   ```

   Copies or symlinks both work. With symlinks on Linux, the editor may not find the dependency plugins' shared libraries. If that happens, add each plugin's `Binaries/Linux` directory (and the engine's `Engine/Plugins/Runtime/ProceduralMeshComponent/Binaries/Linux`) to `LD_LIBRARY_PATH` before you launch.

3. Enable the plugin in the `.uproject`. `FlightForgePlugin` enables its own dependencies (`UnrealYAML`, `glTFRuntime`, `ProceduralMeshComponent`):

   ```json
   "Plugins": [
     { "Name": "FlightForgePlugin", "Enabled": true },
     { "Name": "UnrealYAML", "Enabled": true }
   ]
   ```

### Project settings

The server is started by the game instance, and the game mode attaches to it. Without the game instance class, nothing listens. Put these settings in `Config/DefaultEngine.ini`:

```ini
[/Script/EngineSettings.GameMapsSettings]
GameInstanceClass=/Script/FlightForgeCore.FlightForgeGameInstance
GlobalDefaultGameMode=/FlightForgePlugin/Blueprints/BP_Ueds_Game_Mode.BP_Ueds_Game_Mode_C
GameDefaultMap=/Game/<your start map>
EditorStartupMap=/Game/<your start map>

[/Script/Engine.RendererSettings]
r.CustomDepth=3
```

- `GlobalDefaultGameMode` can be the shipped Blueprint above, or any subclass of `AFlightForgeGameModeBase`. If the Blueprint sets `RobotPawnClass`, that class is used for robots. Otherwise the game mode uses `/FlightForgePlugin/Blueprints/BP_DronePawn`.
- `r.CustomDepth=3` ("Enabled with Stencil") is required on a stock engine: the instance camera labels Nanite meshes from custom stencil slots (`FlightForge.SegId.StencilFill`). Without it Nanite pixels stay unlabelled.
- The GPU [lidar backend](../api/sensor-ops.md#lidar-backend) needs `r.RayTracing` enabled in the project, an SM6 RHI and a GPU with ray queries. Without them `AUTO` falls back to the CPU and `GPU` is refused.
- If the project has no anti-aliasing method, the game mode switches `r.AntiAliasingMethod` to TAA at `BeginPlay`, because sensor images would alias without one.
- `FlightForgePlugin/Config/DefaultFlightForgePlugin.ini` carries `CoreRedirects` from the old `ueds` module and `DronePawn` class to `FlightForgeCore` and `RobotPawn`. If your engine doesn't pick up redirects from a plugin config, copy the `[CoreRedirects]` block into the project's `DefaultEngine.ini`.
- To use segmentation classes, copy `FlightForgePlugin/Config/FlightForgeClasses.yaml` to `<Project>/Config/FlightForgeClasses.yaml` and extend it (see [Segmentation](../guide/sensors/segmentation.md)).

### Maps

Each world needs:

- **A `PlayerStart` whose Player Start Tag is `UAV`.** The ground frame every client works in is anchored at this actor, lowered by 92.12 cm onto the floor (`FWireFrame::PlayerStartHeightCm`). Without it, the ground frame sits at the level origin and the game mode logs a warning. See [Frames and units](../guide/concepts/frames-and-units.md).
- **The FlightForge game mode**, either as the project default above or as the level's GameMode Override.

See [Custom worlds](../guide/worlds/custom-worlds.md) for the rest of what a world can provide (sky, segmentation tags, forest).

## Compile

UBT builds the plugins as part of the project's editor target, `<Project>Editor`.

<Tabs groupId="os">
<TabItem value="linux" label="Linux">

```bash
<Engine>/Engine/Build/BatchFiles/RunUBT.sh <Project>Editor Linux Development \
  -Project="/path/to/<Project>.uproject"
```

</TabItem>
<TabItem value="windows" label="Windows">

```text
<Engine>\Engine\Build\BatchFiles\Build.bat <Project>Editor Win64 Development ^
  -Project="C:\path\to\<Project>.uproject"
```

Or generate project files (right-click the `.uproject`, then **Generate Visual Studio project files**) and build the `Development Editor` configuration in Visual Studio.

:::caution
The v1.0 plugin has been built and tested on Linux only. Windows builds aren't verified.
:::

</TabItem>
</Tabs>

To check that the plugin compiles without a host project, package it on its own:

```bash
<Engine>/Engine/Build/BatchFiles/RunUAT.sh BuildPlugin \
  -Plugin=/path/to/flight_forge/FlightForgePlugin/FlightForgePlugin.uplugin \
  -Package=/path/to/output -TargetPlatforms=Linux
```

## Run

### In the editor

Open the project with `UnrealEditor`, load a map with a `UAV` `PlayerStart` and press Play. The log shows:

```text
FlightForge: wire 1.0 server listening on 127.0.0.1:8600
```

Connect a client (see [First flight with Python](../guide/getting-started/first-flight-python.md)).

### Headless

`UnrealEditor-Cmd` with `-game` runs the simulator without the editor UI. `-RenderOffScreen` renders the sensors without a window:

```bash
<Engine>/Engine/Binaries/Linux/UnrealEditor-Cmd /path/to/<Project>.uproject /Game/<path to map> \
  -game -RenderOffScreen -unattended -nopause -nosplash -stdout
```

A headless `-game` run still loads uncooked content through the editor, so it doesn't prove a feature works in a shipped build. See [Packaging](./packaging.md).

### Command-line options

| Option | Default | Effect |
|---|---|---|
| `-FlightForgePort=N` | `8600` | The port the server listens on. `-FlightForgeGameModePort=N` is still read when `-FlightForgePort` is absent. |
| `-FlightForgeBindAddress=A` | `127.0.0.1` | The address to bind. Use `0.0.0.0` to accept remote clients. |
| `-FlightForgeMaxFps=N` | off | Caps the frame rate, re-applied every 0.5 s because `ApplySettings` resets `t.MaxFPS`. |
| `-FlightForgeLaptop` | off | Scalability low, main viewport at 25 % screen percentage, no volumetric clouds, and a 30 fps cap unless `-FlightForgeMaxFps` says otherwise. |
| `-FlightForgeLibrary=PATH` | | An object library manifest to load at start, in addition to `<Project>/FlightForge/Libraries/*.yaml`. |
| `-FlightForgeDroneStartPort=N` | | Ignored, with a log line. Robots are addressed by id on the single port. |

When you run a second instance next to one already listening, give it another `-FlightForgePort`. Two processes that both listen on one port (the socket is opened reusable) split the incoming connections between them.
