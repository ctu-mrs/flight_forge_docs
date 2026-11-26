---
title: Adding an op
sidebar_position: 5
---

An op is one request table in the schema, its handler in the plugin, and the methods that call it in the clients. This page walks through every step, using `get_daytime` (added in API 1.2) as the running example. Every op is shared by three repositories, so a change is never local to the plugin. See [Repositories and layout](./overview.md).

## 1. Edit the schema

The schema lives in the plugin repository under `schema/`. Put the tables in the file for their family (`sim.fbs`, `robot.fbs`, `sensors.fbs`; shared structs are in `common.fbs`):

```text title="schema/sim.fbs"
table GetDaytimeRequest {}

// the sky's clock; where the level animates it, it advances per simulated second and holds while the world is paused
table GetDaytimeResponse {
  hour: double;  // since midnight, 0-24; NaN on a world lit by its own lights until set_daytime
  animated: bool;
  sky: string;  // ultra_dynamic_sky, sun_sky or lights
}
```

Then **append** the request to `RequestBody`, and the reply (if it has one) to `ResponseBody`, in `schema/flightforge.fbs`:

```text title="schema/flightforge.fbs"
union RequestBody {
  ...
  GetSurfaceHeightRequest,
  GetDaytimeRequest,
}
```

Rules that keep older clients working:

- **Union members are append-only.** A member's position is its type id on the wire. Never reorder, remove or insert. The same goes for enum values (`SensorType`, `RobotKind`, `Weather`, ...), whose integers clients depend on.
- **Retire, don't remove.** A removed op or sensor type keeps its slot: rename the union members to `Retired<Name>` with an empty table (`RetiredGetRgbSegCameraDataRequest` in 1.5), have the handler answer with an error naming the version, and leave the enum value unused. A client built against the older minor still parses the frame.
- **Table fields are append-only too.** Add new fields at the end of a table and never change an existing field's type or meaning. Use `= null` for a scalar whose absence means "leave as is" (`animate: bool = null;` in `SetDaytimeRequest`).
- **Use the wire conventions:** metres, radians or degrees as the existing fields do, the ground frame, `Pose`/`Vec3` structs for geometry, NaN for "no value", byte or scalar vectors for bulk data. Say the unit in a trailing comment. See [Frames and units](../guide/concepts/frames-and-units.md) and [Schema types](../api/schema-types.md).
- An op that returns nothing answers `ResponseBody` `NONE`. Don't add an empty response table for it.

## 2. Regenerate the bindings

```bash
tools/generate_wire.sh
```

The script builds the pinned `flatc` (FlatBuffers 25.12.19) into `~/.cache/flightforge-flatc` the first time (needs `curl`, `cmake` and a C++ compiler). It then regenerates and replaces:

| Output | Destination |
|---|---|
| C++ headers, `flightforge.bfbs` | `FlightForgePlugin/Source/MessageSerialization/Public/Generated/` |
| FlatBuffers runtime headers | `FlightForgePlugin/Source/ThirdParty/include/flatbuffers/` |
| C++ headers, `flightforge.bfbs` | connector `include/flight_forge_connector/wire/` |
| FlatBuffers runtime headers | connector `include/flatbuffers/` |
| Python modules | connector `python/flightforge/wire/` |

It writes the connector checked out at `mrs_flight_forge_connector/` inside the plugin repository, or the one `FF_CONNECTOR_DIR` points to. It refuses to run unless the connector's `python/pyproject.toml` pins `flatbuffers==25.12.19`. `FF_WIRE_CHECK=1 tools/generate_wire.sh` changes nothing and exits 1 if any generated file is stale.

Commit the generated files with the schema change, in both repositories. `flatc` isn't run at build time.

## 3. Implement the handler

Declare the handler in `FlightForgePlugin/Source/FlightForgeCore/Server/SimServer.h`, in the handlers section:

```cpp
void GetDaytime(const flightforge::wire::Request& Request, FWireReply& Reply);
```

Implement it in `SimServerSim.cpp` (simulator-level ops) or `SimServerRobots.cpp` (robot and sensor ops):

```cpp title="Server/SimServerSim.cpp"
void FSimServer::GetDaytime(const ffw::Request& Request, FWireReply& Reply)
{
	const FGameModeLease GameMode = LeaseGameMode(Reply);
	if (!GameMode)
	{
		return;
	}

	bool    bOk       = false;
	double  Hours     = 0.0;
	bool    bAnimated = false;
	FString Sky;
	FString Error;
	RunOnGameThread(*GameMode.GameMode, [&](AFlightForgeGameModeBase& Mode) {
		bOk = Mode.GetWorld()->GetSubsystem<USkyControl>()->GetDaytime(Hours, bAnimated, Sky, Error);
	});
	if (!bOk)
	{
		Reply.Fail(Error.IsEmpty() ? TEXT("get_daytime did not run on the game thread") : Error);
		return;
	}
	Reply.Set(ffw::CreateGetDaytimeResponse(Reply.Builder, Hours, bAnimated, Reply.String(Sky)));
}
```

The rules every handler follows (see [Plugin architecture](./plugin-architecture.md#game-thread-execution)):

- **Lease what you use.** Call `LeaseGameMode(Reply)` for simulator ops and `LeaseRobot(Request, Reply)` for robot ops, and return if the lease is empty (the reply is already failed). Never keep a raw pointer to the game mode or a pawn past the lease.
- **Touch `UObject`s only on the game thread,** through `RunOnGameThread` (block for the result) or `PostToGameThread` (fire and forget). Validate the request on the connection thread first, so bad input fails without a game-thread hop.
- **Take `WorldMutex`** (`std::lock_guard<std::mutex> Lock(WorldMutex);`) if the op mutates the world: spawning, removing, switching worlds, scene edits, clock control. Read-only ops take no lock.
- **Take the robot's `Sync->StateMutex`** when you change a robot's sensors or state.
- **Convert geometry with `FWireFrame`** (`Utils/WireFrame.h`), never by hand.
- **Bound the work.** Batch ops cap their input (for example, `get_surface_height` takes at most 100000 points) and fail with a message that names the op and the limit.
- **Fail with a message a user can act on.** `Reply.Fail()` text reaches the client unchanged.

Sensor config and data requests don't get their own handler. Add the body type to the `SensorOp` list in `Handlers()` and to the `switch` in `FSimServer::SensorOp` (`SimServerRobots.cpp`), then implement it in the sensor's `GetData`/`GetConfig`/`SetConfig`. See [Adding a sensor](./adding-a-sensor.md).

## 4. Register the dispatch

Add one line to the table in `FSimServer::Handlers()` (`SimServer.cpp`):

```cpp
Add(B::GetDaytimeRequest, &FSimServer::GetDaytime);
```

The automation test `FlightForge.Api.Handlers` checks that every `RequestBody` member has a handler, so a forgotten registration fails the plugin tests.

## 5. Bump the API version

The version the simulator reports through `get_info` is defined in `FlightForgePlugin/Source/FlightForgeCore/Server/SimServerSim.cpp`:

```cpp
static constexpr uint16 ApiMajor = 1;
static constexpr uint16 ApiMinor = 8;
```

- A new op, a new field or a changed default is **additive**: bump `ApiMinor`.
- Anything that changes the meaning of existing bytes is **breaking**: bump `ApiMajor` and reset `ApiMinor` to 0. The clients refuse a simulator whose major differs from their own.

Mirror the number in the connector: `kApiMajor`/`kApiMinor` in `include/flight_forge_connector/simulator_client.h` and `API_MAJOR` in `python/flightforge/client.py`. The C++ live test checks that the simulator's minor equals `kApiMinor`. See [Versioning](../api/versioning.md).

## 6. Document the op

`docs/wire-1.0-ops.md` in the plugin repository lists every request with its addressing (sim, robot or sensor), reply and notes. Add a row, and mention the API minor that introduced the op:

```markdown
| `GetDaytimeRequest` | sim | `GetDaytimeResponse` | API 1.2. The sky's clock: ... |
```

The connector's `python/tests/test_wire_ops_doc.py` fails if a `RequestBody` member is missing from that file, or if the file names a message the schema doesn't have. Also update the matching page of this site: [Simulator ops](../api/sim-ops.md), [Robot ops](../api/robot-ops.md) or [Sensor ops](../api/sensor-ops.md).

## 7. Mirror it in the clients

In the connector repository (see [Clients overview](../clients/overview.md)):

**C++.** Declare the method in `include/flight_forge_connector/simulator_client.h` (or `robot_client.h`), add a plain result struct to `data_types.h` if the reply has several fields, and implement it in `src/`:

```cpp title="src/simulator_client.cpp"
Expected<DaytimeInfo> SimulatorClient::GetDaytime() {
  FBB        b;
  const auto reply = connection_->Call(b, wire::CreateGetDaytimeRequest(b));
  Status     status;
  const auto body = Body<wire::GetDaytimeResponse>(reply, status);
  if (!body) {
    return status;
  }
  return DaytimeInfo{body->hour(), body->animated(), body->sky() ? body->sky()->str() : std::string()};
}
```

Robot and sensor ops pass the robot id (and sensor id) to `Connection::Call`, as `RobotClient::GetRangefinderData` does.

**Python.** Add a method to `Simulator` or `Robot` in `python/flightforge/client.py`. `_call` builds the request table by name from keyword arguments, and `_body` reads the reply:

```python title="python/flightforge/client.py"
def daytime(self):
    """(hour since midnight, animated, sky)."""
    body = _body(self._call("GetDaytimeRequest"), "GetDaytimeResponse")
    return body.hour, bool(body.animated), body.sky or ""
```

Use numpy and `_numpy` for bulk vectors, so they aren't copied element by element.

**Tests.** Add an offline test against the fake server (`tests/unit_tests.cpp`, `python/tests/test_client.py`) and a live test (`tests/sim_integration.cpp`, `python/tests/test_sim_integration.py`). See [Testing](./testing.md).

## 8. The ROS node, if it uses the op

The node builds the connector from the revision pinned in its `.gitman.yaml`. To use a new op:

1. commit the connector change;
2. set `rev:` (and the `sources_locked` entry) in the node's `.gitman.yaml` to that commit, then run `gitman update`;
3. call the new method from `src/flightforge_simulator.cpp`. If the node can't work without the op, check `info->minor` after connecting and fail with a message that names the required API version, as the node does for `get_surface_height` (API 1.1).

## Renaming

The wire has no aliases. Renaming a table or a field leaves the bytes on the wire unchanged (a union member's type id is its position, a field's slot is its order). It still breaks every piece of code that uses the generated names in the plugin and in both clients, and the Python client, which addresses tables by name.

Renaming a `UCLASS`, `USTRUCT` or `UFUNCTION` (not the wire) breaks assets that reference it, such as Blueprints, maps, and the project's `GameInstanceClass` setting. Add a redirect to `FlightForgePlugin/Config/DefaultFlightForgePlugin.ini`:

```ini
[CoreRedirects]
+ClassRedirects=(OldName="/Script/FlightForgeCore.DronePawn",NewName="/Script/FlightForgeCore.RobotPawn")
```

Use `+FunctionRedirects=` for a `UFUNCTION` and `+PropertyRedirects=` for a `UPROPERTY`.

## Checklist

- [ ] Tables in `schema/*.fbs`, members appended to `RequestBody`/`ResponseBody`
- [ ] `tools/generate_wire.sh` run, generated files committed in the plugin and the connector
- [ ] Handler declared in `SimServer.h`, implemented in `SimServerSim.cpp` or `SimServerRobots.cpp`
- [ ] Registered in `FSimServer::Handlers()`
- [ ] `ApiMinor` (or `ApiMajor`) bumped in `SimServerSim.cpp`, mirrored in `simulator_client.h` and `client.py`
- [ ] Row in `docs/wire-1.0-ops.md` and on the API pages of this site
- [ ] C++ and Python client methods with offline and live tests
- [ ] ROS node `.gitman.yaml` pin moved, if the node uses the op
