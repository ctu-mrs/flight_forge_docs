---
title: Packaging a build
sidebar_position: 7
---

A packaged (cooked) build is what end users run: no editor, no uncooked content. It is also the only place some bugs show. `UnrealEditor-Cmd ... -game` loads uncooked assets through the editor, so a feature that works there can still fail in a package. The object library, its browser panel and the placement gizmo, for example, are part of the shipped binary and use no editor-only code, which is why they have to be verified in a cooked build. This page covers cooking a Development or Shipping package on Linux, what the host project must cook, and how to check the result.

:::caution
Packaging has been done and tested on Linux only. The Windows path (`Win64`) is untested.
:::

## Development or Shipping

| | Development | Shipping |
|---|---|---|
| Log output | `-stdout` and `Saved/Logs` work | Nothing is logged: a failing start is an exit code and no text |
| Profiling, console | `stat`, the CSV profiler (`-ExecCmds="r.GPUCsvStatsEnabled 1,csvprofile start"`) and console commands | Stripped |
| Speed and memory | Slower; roughly 15 to 25 % more resident memory | The build to release and to measure |
| Map on the command line | Normal engine behaviour | Ignored; the package boots `GameDefaultMap` |

Use Development to debug a package and to profile, and Shipping for the release and for the final check. The two are cooked from the same content. A binary (installed) engine can't build the Test configuration, so profile a Development package.

Because a Shipping package takes its map from `GameDefaultMap`, a shipped simulator reaches a world through the `switch_world` op (`Simulator.switch_world("warehouse")` in Python, with a name from `list_worlds`), the ROS node's `world_name` parameter, or the menu. A test that expects a particular world must switch to it first, or its results come from the start level.

## What gets cooked

The cooker follows references from the maps it is given. Three things are not reached that way, and the host project's `Config/DefaultGame.ini` has to say so:

```ini
[/Script/UnrealEd.ProjectPackagingSettings]
+DirectoriesToAlwaysCook=(Path="/FlightForgePlugin")
+DirectoriesToAlwaysCook=(Path="/glTFRuntime")
```

- **`/FlightForgePlugin` and `/glTFRuntime`** are loaded by path at runtime, not by a reference from a map, so a cook that follows references alone leaves them out.
- **Content for the object library.** The library offers the project assets that were cooked. A package cooked for one map lists the assets that map uses, not the whole of `/Game`, so add `DirectoriesToAlwaysCook` entries for every folder whose models should be placeable (for example `/Game/Assets`).
- **Weather presets.** If the sky system's weather presets (Ultra Dynamic Sky's `Weather_Presets` folder) aren't referenced from a map, add that folder as well, or the presets that were left out can't be applied.

Which **maps** are cooked is the host project's choice: list them in Project Settings, Packaging, "List of maps to include in a packaged build", or pass `-map=/Game/A+/Game/B` to UAT. Only cooked maps can be opened with `switch_world`, and `list_worlds` names exactly the ones a package holds. Include the map in `GameDefaultMap` and every map your users should reach.

Files the simulator reads from disk rather than as assets are staged by `FlightForgeCore.Build.cs` as non-UFS runtime dependencies, so the packager copies them beside the executable:

- the lidar scan patterns `Content/Lidar/*.ffpat`;
- the sensor housings `Content/Meshes/Sensors/<name>.glb` (`Mid360`, `OUSTER_Rev7_OS0`, `Garmin`, `Odin1`) and `Content/ExternalModels/`;
- the compiled schema `flightforge.bfbs` that `get_info` serves;
- the host project's `Config/*.yaml` (the segmentation class tree) and everything under `<Project>/FlightForge/` (object libraries, scenes, robot models).

If a glTF model or a lidar pattern works in the editor but not in a package, check that it is in this list. A new file kind read at runtime needs a `RuntimeDependencies.Add(...)` line in the module's build file.

## Project settings that matter

- `GameInstanceClass`, `GlobalDefaultGameMode` and `r.CustomDepth=3`, as in [Build from source](./build-from-source.md#project-settings). Without the game instance class the package starts and never listens.
- The reference host project targets Vulkan Shader Model 6 only. On a GPU that doesn't pass Unreal's SM6 profile (no mesh shaders, as on older Intel integrated graphics), a Shipping package of such a project exits after about a second with code 1 and prints nothing, because Shipping doesn't log. A Development package prints the reason. To support such GPUs, cook the project with SM5 as well; this multiplies shader compile time and enlarges the package.

## Cook and package

Run Unreal Automation Tool from the engine. The same command builds Development or Shipping; change `-clientconfig`:

```bash
<Engine>/Engine/Build/BatchFiles/RunUAT.sh BuildCookRun \
  -project="/path/to/<Project>.uproject" \
  -noP4 -platform=Linux -clientconfig=Shipping \
  -build -cook -stage -pak -archive -archivedirectory=/path/to/out \
  -map=/Game/Maps/MapA+/Game/Maps/MapB \
  -utf8output
```

The package is written to `/path/to/out/Linux/`. Run its `<Project>.sh` launcher.

Things that go wrong:

- **UAT fails staging with "Permission denied" on `env`.** UAT runs `env chmod`. A non-executable `env` earlier on `PATH` (a Python tool's shim in `~/.local/bin`, for example) shadows `/usr/bin/env`. Run UAT with that directory removed from `PATH`.
- **Shared libraries not found.** With the plugins symlinked into the project, export the plugin dependencies' `Binaries/Linux` directories in `LD_LIBRARY_PATH` for UAT, as for the editor build.
- **The cook runs out of disk or memory.** A cook writes many gigabytes of derived data. If the default derived-data cache sits on a small disk, point it elsewhere, and cap the process with a memory limit (for example `systemd-run --user -p MemoryMax=...`) so a runaway cook doesn't take the machine down.
- **"Targets cannot be built in the Test configuration"** on an installed engine. Use Development or Shipping.
- To package against the [patched engine](./engine-patch.md), run UAT from that source engine; the package then needs nothing from the user.

## Run it headless or off-screen

The package takes the same options as the editor, see the [command-line options](./build-from-source.md#command-line-options):

```bash
./Linux/<Project>.sh -RenderOffScreen -unattended -nopause -nosplash \
  -FlightForgePort=18600
```

- `-RenderOffScreen` renders the sensors with no window. It still needs a GPU and a Vulkan driver; there is no CPU renderer.
- To see the window without touching a desktop, run a private X server (`Xvfb :77 -screen 0 1600x900x24`), start the package with `DISPLAY=:77`, drive it with `xdotool` and capture with `import -window root`. This is how the scene editor's panel and gizmo are tested in a Shipping package.
- Use another `-FlightForgePort` for every instance you run beside one already listening; two processes on one port split the connections between them.
- Stop the engine process itself, not only a wrapper script around it, and check that the port is free (`ss -ltnp`) before the next start: a leftover process keeps the port and silently takes half the connections.
- Give a fresh simulator a few seconds after the port opens: the game mode may not have ticked yet, and `get_fps` reads 0.

## Verify a cooked build

Run these against the package, not against the editor:

1. **It answers.** `Simulator().info()` in Python, or `SimulatorClient::GetInfo`, returns API 1.x and the compiled schema. A package that exits at once is the SM6 case above (try Development to read the log).
2. **It is the right world.** Call `list_worlds` and check that it names the maps you cooked, then `switch_world` to one (it answers once that world ticks) and check `world_origin()`. A Shipping package starts on `GameDefaultMap` whatever the command line says.
3. **Content is present.** `list_assets` (`Simulator.assets()` in Python) returns your library assets, `spawn_robot` with a `.glb` model and `add_device` for a device with a housing succeed, and a lidar with a Livox pattern returns points.
4. **The sensors work.** Add one of each sensor and read it; the connector's live tests do exactly that.
5. **Scene editing works.** The panel, the gizmo and `spawn_objects_from_yaml` use the same spawner; open the library with Tab in a windowed run.
6. **Geometry and sky queries.** `get_world_mesh` and `set_weather` are the two that differ most between the editor and a package: they depend on cooked collision data and on cooked presets.

The connector's live suites run unchanged against a package; see [Testing](./testing.md). The sweeps in `tools/` (`sweep_sky.py`, `sweep_world_names.py`) run against any listening simulator, packaged or not.
