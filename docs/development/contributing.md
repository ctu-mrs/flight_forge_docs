---
title: Contributing
sidebar_position: 9
---

This page is the working agreement for changes to the three repositories: where to branch, how the code is formatted and commented, how commits are written, and how a change that crosses repositories is kept consistent. Read [Repositories and layout](./overview.md) first.

## Branches

API 1.x lives on the `v1.0` branch of each repository (`flight_forge`, `mrs_flight_forge_connector`, `mrs_uav_unreal_simulation`). `master` and the older branches carry the 0.x line. As of 2026-11-13 none of the three public repositories publishes `v1.0`, so these instructions require a published branch or development-branch access; do not substitute the incompatible `master` code. Start work from an accessible `v1.0` checkout and open pull requests against it. Keep a branch to one topic, and keep each repository's `v1.0` buildable and passing its tests: the three have to be green together, because a mismatched pair fails at connect time.

The connector is checked out inside the plugin repository's working tree (`mrs_flight_forge_connector/`, ignored by the plugin's git) for development. `tools/generate_wire.sh` and the connector's mirror tests rely on that layout, see [Adding an op](./adding-an-op.md).

## Code style

### Plugin (Unreal C++)

- Follow the file you are in. The plugin has no formatter configuration. Most files use tabs and Allman braces; a few older ones (`RobotPawn.cpp`) use two-space indentation. Use Unreal's `A`/`U`/`F`/`E` prefixes on actors, objects, structs and enums, and `FString`, `TArray` and `FVector` at the engine boundary.
- Wire conversions go through `FWireFrame` and `FSensorWire`; never convert units or handedness inline. Unreal is left-handed and in centimetres, the wire is right-handed and in metres.
- Anything that touches a `UObject` from a server thread goes through the instruction queues, see [Plugin architecture](./plugin-architecture.md#game-thread-execution).
- New runtime-read files are added to `RuntimeDependencies` in the module's build file so that they are staged in a packaged build, see [Packaging](./packaging.md).
- Don't add editor-only code (`WITH_EDITOR`, `UnrealEd`, Blueprint asset lookups) to anything that ships. The scene editor, the object library and the sensors run in the packaged binary.
- Renaming a `UCLASS`, `USTRUCT` or `UFUNCTION` needs a `CoreRedirects` line in `FlightForgePlugin/Config/DefaultFlightForgePlugin.ini`.

### Connector

- C++20. Format with `./format.sh` (`clang-format -i` over `src/`, `examples/` and the public headers) and lint with `./lint.sh` (`cpplint` over `src/`, `include/flight_forge_connector/` and `examples/`, with the repository's filter list). Both run from the repository root. Don't reformat lines you didn't change, and never touch `include/flight_forge_connector/wire/` or `include/flatbuffers/` by hand: they are generated and vendored.
- Python 3.8 or newer, 4-space indentation, no dependencies beyond `flatbuffers` and `numpy` in the core package. No formatter is configured; match the file. A public method has a one-line docstring, and states units and the NaN convention where they apply.
- Results are `Expected<T>` or `Status` in C++ and exceptions (`FlightForgeError`) in Python; a client method does not log and swallow.

### ROS node

C++20 on ROS 2, with the style of `src/flightforge_simulator.cpp`: two-space indentation, `snake_case` members with a trailing underscore, one blank line after a function's opening brace. Parameters are read with `mrs_lib::ParamLoader`. Units go in the YAML comment next to every parameter (`# [Hz]`, `# [m]`, `# [deg]`).

## Fold markers

The code is read in Vim with folds, and every repository marks foldable regions with `//{` and `//}`. Put a function or a group that is more than a few lines inside a fold, in the file's own style:

```cpp
/* SensorOp() //{ */

void FSimServer::SensorOp(const ffw::Request& Request, FWireReply& Reply)
{
	...
}

/* //} */
```

- C++ files in the plugin and the connector open a fold with `/* name //{ */` and close it with `/* //} */`. A function can also carry the marker on its brace line: `void foo() { //{` ... `} //}`.
- The schema files use the same markers: `/* sensors and devices //{ */` ... `//}`.
- Python uses `# name //{` ... `# //}`, for example around the group of client methods for lidar and rangefinder.
- The ROS node writes `/* functionName() //{ */` ... `//}`.

When you add a function or a section, add its fold. When you edit one that has none, add it.

## Comments

The default is no comment. The names and the structure say what the code does. A comment earns its place only when it carries what the code can't:

- a non-obvious reason, a constraint or an invariant;
- a unit or a frame (`// m, NaN for no return`, `// link-relative, Unreal cm`);
- a gotcha that would otherwise be hit again.

The limit is one line and one clause. Don't narrate a change, restate a signature, or explain the same gotcha at the header, the caller and the callee: state it once, at the line that depends on it. What changed and why belongs in the commit message. When you touch a file, delete the comments in it that no longer pay their way. Schema fields are the exception that proves the rule: a trailing comment with the unit on every quantity is required (see [Adding an op](./adding-an-op.md#1-edit-the-schema)).

Documentation lives in this site and in the repositories' README files and `docs/wire-1.0-ops.md`, not in source.

## Commits

- One line: a capitalised imperative sentence that says what the change does and, where the clause helps, why it matters. No `feat:` or `fix:` prefix, no ticket number, no body unless the change really needs one.
- A change to the API version says so at the end of the title, as the history does: `... API 1.3`.
- Commit generated files with the schema change that produced them, in the same commit, in the plugin and in the connector.
- One logical change per commit. A schema change, its handler, and its client methods may be one commit per repository, never a mix of unrelated fixes.

```text
Read the sky clock, switch a level's own day cycle and refuse time of day where the level's lights are hidden, API 1.2
Keep the rangefinder from hitting its own robot
Wait for the GPU to go idle before tearing down a sensor
```

## Keeping the three repositories in step

A change to the wire (new op, new field, new sensor, a changed default) is made in this order:

1. **Plugin.** Edit `schema/`, run `tools/generate_wire.sh`, implement and register the handler, bump `ApiMinor` (or `ApiMajor` for a break) in `Server/SimServerSim.cpp`, add a row to `docs/wire-1.0-ops.md`, and add automation tests where the change has a no-world part.
2. **Connector.** The generated bindings already arrived with `generate_wire.sh`. Add the C++ and Python client methods, mirror the version (`kApiMajor` and `kApiMinor` in `simulator_client.h`, `API_MAJOR` in `client.py`; the live C++ test fails if the minor differs), and add offline and live tests.
3. **ROS node.** If the node uses the change, move the connector pin in `.gitman.yaml` (`rev` and the `sources_locked` entry), run `gitman update`, and use the new method. If the node can't work without it, check the API minor after connecting and fail with a message that names the version it needs.
4. **Docs.** Update the matching pages of this site: the op pages under `api/`, the guide page for the feature, the client pages, and the [migration page](../guide/migrating-from-0x.md) if a name or behaviour that users see changed.

Version rules, restated from [Adding an op](./adding-an-op.md#5-bump-the-api-version):

- Additive (a new op, a new field, a new sensor type, a changed default): bump `ApiMinor`. Old clients keep working against a newer simulator, and the minor tells a new client what the simulator supports.
- Breaking (any change to the meaning of existing bytes): bump `ApiMajor`, reset `ApiMinor`, and expect every client to need the new release. The clients refuse a different major.
- Never reorder or remove a union member, an enum value or a table field. Append only.

Before you open a pull request, go through the list in [Testing](./testing.md#before-you-hand-a-change-over), and check that `FF_WIRE_CHECK=1 tools/generate_wire.sh` reports no drift.
