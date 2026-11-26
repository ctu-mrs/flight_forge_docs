---
title: Set up an Unreal project
sidebar_position: 6
---

This page sets up FlightForge in an **existing Unreal Engine 5.7 project (5.7.4 recommended)**: plugin files, dependencies, `.uproject` entries, server/game-mode settings, segmentation classes, and package-cook rules. It also prepares the first map that you open in the editor.

FlightForge is a set of plugins, not a standalone `.uproject`. Your host project owns the maps, meshes, materials, and game module. The full FlightForge world content is a separate host project that is not included in the plugin repository.

:::note API and platform
These instructions target the API 1.x `v1.0` development branch. The public repository does not currently publish that branch, so cloning it requires development-branch access; do not substitute the older `master`/0.x plugin. Linux is the verified build platform. Windows instructions and builds remain unverified.
:::

## Automatic setup

The plugin repository includes **`tools/setup_unreal_project.py`**, an idempotent Python 3 script with no required dependencies beyond the standard library (`gitman` is needed only to fetch glTFRuntime).

### 1. Get FlightForge

```bash
git clone -b v1.0 https://github.com/ctu-mrs/flight_forge.git
cd flight_forge
python3 -m pip install gitman
```

If you already have a checkout, pull the intended 1.x revision and use its `tools/` directory. Do not mix plugins or generated wire bindings from different branches.

### 2. Preview the changes

Point the script at the **existing** `.uproject`:

```bash
python3 tools/setup_unreal_project.py /path/to/MySim/MySim.uproject \
  --create-module --install-deps --dry-run
```

- `--install-deps` runs `python3 -m gitman install` if glTFRuntime is missing, fetching the pinned upstream plugin and applying FlightForge's UE 5.7 compatibility patch.
- `--create-module` creates a minimal primary game module and Game/Editor targets when the host has no C++ module. Omit it for an existing C++ project.
- `--dry-run` performs **no writes, dependency installation, or builds**. Review the planned paths before removing that flag.

### 3. Apply the setup

Run the same command without `--dry-run`:

```bash
python3 tools/setup_unreal_project.py /path/to/MySim/MySim.uproject \
  --create-module --install-deps
```

The script:

1. installs FlightForgePlugin, UnrealYAML, and glTFRuntime under `Plugins/` as **symlinks**;
2. enables those plugins in `MySim.uproject`, preserving existing plugin entries;
3. optionally creates `Source/MySim*` C++ scaffolding for a Blueprint-only/new project;
4. sets `GameInstanceClass`, `GlobalDefaultGameMode`, and `r.CustomDepth=3`;
5. adds `/FlightForgePlugin` and `/glTFRuntime` to `DirectoriesToAlwaysCook`;
6. copies the starter `FlightForgeClasses.yaml` when no project class tree exists.

The first version of each changed existing file is preserved as `<filename>.flightforge.bak`. Existing maps, startup-map settings, other configuration, and existing segmentation classes are preserved. Rerunning the script is safe and should report `unchanged`/`already linked`. It never replaces an unrelated plugin directory or an existing copy.

### C++ projects versus symlinks and copies

**Symlinks (default)** are best for plugin development: changes in the single FlightForge checkout are used by the host project. Use another host location only when permitted by your filesystem; plugin directories that already contain someone else's files are not moved automatically.

**Copies** freeze a snapshot in the host project:

```bash
python3 tools/setup_unreal_project.py /path/to/MySim/MySim.uproject --copy
```

With `--copy`, an existing plugin copy is reported and left alone. Update it deliberately before rerunning if you want a newer FlightForge revision. Symlinks can require extra `LD_LIBRARY_PATH` entries for dependency libraries on Linux; see [Build from source: create the host project](../../development/build-from-source.md#create-the-host-project).

### Build immediately, or print the target

To compile after setup, provide the UE 5.7 installation root (use 5.7.4; the stock 5.7.0 binary can [crash in `RHICreateTransition`](../troubleshooting.md#the-simulator-crashes-in-rhicreatetransition)):

```bash
python3 tools/setup_unreal_project.py /path/to/MySim/MySim.uproject \
  --engine /opt/UnrealEngine --build
```

This runs Unreal Build Tool for `MySimEditor` with `Linux Development` and the absolute `.uproject` path. Without `--build`, `--engine` plus `--dry-run` prints the build command without running it. The plugin does not need a source-built engine unless you enable the optional [engine patch](../../development/engine-patch.md).

## What the script configures

The generated settings are equivalent to the manual setup below, so they are also a useful checklist for auditing an existing project.

### `.uproject`

```json
"Plugins": [
  { "Name": "FlightForgePlugin", "Enabled": true },
  { "Name": "UnrealYAML", "Enabled": true },
  { "Name": "glTFRuntime", "Enabled": true }
]
```

FlightForgePlugin also enables the engine's ProceduralMeshComponent plugin through its descriptor.

### `Config/DefaultEngine.ini`

```ini
[/Script/EngineSettings.GameMapsSettings]
GameInstanceClass=/Script/FlightForgeCore.FlightForgeGameInstance
GlobalDefaultGameMode=/FlightForgePlugin/Blueprints/BP_Ueds_Game_Mode.BP_Ueds_Game_Mode_C

[/Script/Engine.RendererSettings]
r.CustomDepth=3
```

- `UFlightForgeGameInstance` **creates and owns the TCP server**. Without this game instance, the project opens a world but nothing listens on port 8600.
- The Blueprint game mode attaches each level to that server. You can instead use a Blueprint subclass of `AFlightForgeGameModeBase`; a map's unrelated game-mode override leaves the simulator unresponsive.
- `r.CustomDepth=3` (custom depth with stencil) lets the instance camera label Nanite meshes on a stock engine through custom stencil slots.
- Ray tracing is on in the reference hosts: `r.RayTracing=True` and `r.Lumen.HardwareRayTracing=False` under `[/Script/Engine.RendererSettings]` (the second keeps the viewport's Lumen in software). The GPU [lidar backend](../sensors/lidar.md#backend) needs it and an SM6 renderer. The setup script does not write these two lines; add them to your project if you want the GPU lidar.

### `Config/DefaultGame.ini`

```ini
[/Script/UnrealEd.ProjectPackagingSettings]
+DirectoriesToAlwaysCook=(Path="/FlightForgePlugin")
+DirectoriesToAlwaysCook=(Path="/glTFRuntime")
```

These prevent runtime-loaded assets from disappearing from a packaged build. Add project-specific model/library directories, Ultra Dynamic Weather presets when used, and every map you intend to load. See [Packaging](../../development/packaging.md).

### `Config/FlightForgeClasses.yaml`

The script installs the plugin's starter class tree only if this file is absent. Edit the project copy to define your world's classes and rules; never edit the plugin's copy in place and then lose track of which worlds use it. See [Custom worlds: segmentation classes](../worlds/custom-worlds.md#segmentation-classes).

## Required map setup

The setup script cannot edit binary `.umap` assets. In each map used as a simulator world:

1. Add a **PlayerStart**.
2. Only if the map has several PlayerStarts: set the robots' one's **Player Start Tag** to `UAV` (the dedicated PlayerStart field, not an ordinary actor tag).
3. Place it standing on the floor where you want robots' ground-frame origin.

FlightForge lowers that actor's location by **92.12 cm**, so ground-frame `z = 0` is the floor and spawning at `(0, 0, 0)` rests on it. Without a tagged PlayerStart, the ground frame is at the level origin and FlightForge logs a warning.

Also ensure the floor, walls, and obstacles have appropriate **collision**. Cameras render meshes without collision, but lidar, rangefinder, landing, and world queries cannot see them. See [Custom worlds](../worlds/custom-worlds.md).

## Manual setup without the script

The script is the recommended path because it avoids missed dependencies and duplicate settings. To reproduce it manually:

1. Create or retain a C++ host project in UE 5.7. The generated `--create-module` scaffold shows the smallest valid source layout and `BuildSettingsVersion.V6` / `EngineIncludeOrderVersion.Unreal5_7` targets.
2. Run `python3 -m gitman install` in the FlightForge checkout.
3. Put `FlightForgePlugin`, `UnrealYAML`, and glTFRuntime in the host's `Plugins/` directory as copies or symlinks. UINav3Plugin is optional host-menu support, not a FlightForgeCore dependency.
4. Apply the `.uproject`, `DefaultEngine.ini`, `DefaultGame.ini`, and segmentation-class settings above.
5. Configure the map's PlayerStart and collision.

Continue with [Build from source: compile](../../development/build-from-source.md#compile) for direct UBT commands.

## Verify that it works

1. Open `MySim.uproject` with UE 5.7 and let it build the editor target.
2. Open the configured map and **Play** as a standalone game, or run the editor as a game off screen:

   ```bash
   <Engine>/Engine/Binaries/Linux/UnrealEditor-Cmd /path/to/MySim/MySim.uproject \
     /Game/<path to map> -game -RenderOffScreen -unattended -nopause -nosplash -stdout
   ```

3. Look for the listener on `127.0.0.1:8600`, then connect a 1.x client:

   ```python
   from flightforge import Simulator

   sim = Simulator(connect_attempts=30, retry_delay=1.0)
   print(sim.api_version)
   robot = sim.spawn_robot((0.0, 0.0, 2.0), "x500")
   print(robot.get_position())
   ```

See [Run the simulator](./run-the-simulator.md) and [First flight in Python](./first-flight-python.md).

## Common setup failures

| Symptom | Likely cause and fix |
|---|---|
| `glTFRuntime ... is missing` | Run with `--install-deps`, or run `python3 -m gitman install` in the FlightForge repository first. |
| `no *Editor.Target.cs` / `Modules` is empty | The host is Blueprint-only or lacks a C++ target. Rerun with `--create-module`. |
| Nothing listens on port 8600 | Check `GameInstanceClass` and `GlobalDefaultGameMode` in `DefaultEngine.ini`, and that you are playing with FlightForge's game mode rather than an unrelated map override. |
| Robots spawn at the wrong height | Place the map's PlayerStart on the intended floor; with several PlayerStarts, tag the robots' one `UAV`. |
| Sensors cannot hit visible geometry | Enable appropriate collision on the geometry; rendering alone is not enough. |
| Missing assets only in a packaged build | Keep the cook paths above and add the host project's model directories and maps. |
| Editor cannot find a plugin shared library | Review the Linux symlink/`LD_LIBRARY_PATH` note in [Create the host project](../../development/build-from-source.md#create-the-host-project). |

For engine, packaging, and runtime failures, see [Troubleshooting](../troubleshooting.md).
