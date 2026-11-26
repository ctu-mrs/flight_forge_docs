---
title: Adding a sensor
sidebar_position: 6
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

A sensor type is a `USensor` subclass in the plugin, an entry in the wire's `SensorType` enum, the data (and optionally config) messages it speaks, and the client methods that read it. This page follows the smallest existing sensor, the rangefinder (`Sensors/RangeFinder.h`, `GetRangefinderDataRequest`), and uses a placeholder `Altimeter` for the new type. Read [Adding an op](./adding-an-op.md) first: a sensor request is an op, and the schema, dispatch and versioning rules there apply unchanged.

Paths are relative to `FlightForgePlugin/Source/FlightForgeCore/` unless they start with a repository name.

## 1. The schema

In `schema/sensors.fbs`, append the type to `SensorType`. Values are stable and append-only, and the next free one is 10 (3 was `LIDAR_LIVOX`, which exists only inside the plugin, and 4 was `RGB_SEG_CAMERA`, retired in 1.5):

```text title="schema/sensors.fbs"
enum SensorType : ubyte {
  ...
  DEPTH_CAMERA = 9,
  ALTIMETER = 10,
}
```

Add the data message, and a config pair if the sensor has settings. A data response carries `stamp` (simulated seconds of the world clock, see [Time and lockstep](../guide/concepts/time-and-lockstep.md)) and the reading in metres, with NaN for "no value":

```text title="schema/sensors.fbs"
table GetAltimeterDataRequest {}

table AltimeterDataResponse {
  stamp: double;  // s, sim
  height: double;  // m, NaN for no return
}
```

Append `GetAltimeterDataRequest` to `RequestBody` and `AltimeterDataResponse` to `ResponseBody` in `schema/flightforge.fbs`, then run `tools/generate_wire.sh`. A sensor with settings adds `GetAltimeterConfigRequest` and `SetAltimeterConfigRequest` and one config table; the config reply is a `GetAltimeterConfigResponse` and `Set` answers `NONE`, as for `GetLidarConfigRequest`.

Sensor requests are addressed by `Request.sensor_id`. When it is absent the server picks the robot's first sensor of the op's type, creating one if there is none. The shared camera blocks (`CameraIntrinsics`, `CameraNoise`, ...) in `sensors.fbs` are there to reuse.

## 2. The sensor class

Create `Sensors/Altimeter.h` and `Altimeter.cpp`. The constructor sets `SensorType` and `Name`; the three wire entry points are virtuals on `USensor`:

```cpp title="Sensors/Altimeter.h"
UCLASS()
class FLIGHTFORGECORE_API UAltimeter : public USensor
{
	GENERATED_BODY()

public:
	UAltimeter();

	virtual void GetData(const flightforge::wire::Request& Request, FWireReply& Reply) override;
	virtual void SetMount(const FVector& OffsetCm, const FRotator& Rotation) override;
};
```

```cpp title="Sensors/Altimeter.cpp"
UAltimeter::UAltimeter()
{
	SensorType = SensorType::ALTIMETER;
	Name       = TEXT("Altimeter");

	PrimaryComponentTick.bCanEverTick = false;
}

void UAltimeter::GetData(const flightforge::wire::Request& Request, FWireReply& Reply)
{
	const double HeightM = /* measure, in metres, NaN for no value */;

	const UWorld* World = GetWorld();
	Reply.Set(flightforge::wire::CreateAltimeterDataResponse(Reply.Builder, World ? World->GetTimeSeconds() : 0.0, HeightM));
}
```

What the base class gives you:

- `GetData`, `GetConfig` and `SetConfig` default to failing the request, so override only what the sensor serves.
- `SetMount(OffsetCm, Rotation)` receives the `pose` of `add_sensor`, relative to the link, in Unreal centimetres and rotator. Store it and use it when you trace or capture. `FWireFrame::FromMountPose` converts it from the wire's metres and quaternion before the call.
- `Owner` is the `ARobotPawn`. Pass it to a trace's ignored actors, so the sensor doesn't see its own airframe (the rangefinder does this).
- `UpdateSensorBody()` shows a housing mesh at the mount. Devices use it (see step 6).

### Threads

`GetData` runs on a connection thread, inside the sensor's `FSensorSlot::RequestMutex`, so two requests to the same sensor never overlap. Everything in [Game-thread execution](./plugin-architecture.md#game-thread-execution) applies:

- A trace is safe from the connection thread under a lock of your own, which is how the rangefinder and the lidar work (`GetRangefinderData` takes `RangefinderHitsCriticalSection`).
- Anything that touches a component, a render target or the scene runs on the game thread. Give the sensor an `InstructionQueue`, drain it in `DrainInstructions()` and `TickComponent()`, and call `RunOnSensorQueue(*this, [&](UAltimeter& Self) { ... })` from `Sensors/SensorWire.h`. The cameras are the reference.
- A GPU readback is touched only on the render thread; see `FCameraReadback`.
- Stamp the reading with `World->GetTimeSeconds()`. In lockstep a reader must see the clock of the render that produced the data, never wall time.

A sensor that is removed while a request waits is handled for you: the slot outlives the sensor and the waiting request fails with `sensor N was removed`.

## 3. Register the class

Four places in the plugin know the list of types:

1. `Sensors/Sensor.h`: add `ALTIMETER = 10` to `enum class SensorType`, before `MAX_SENSOR_TYPE`. The integers must equal the wire's (`PluginSensorType` in `Server/SimServerRobots.cpp` casts one to the other and rejects `LIDAR_LIVOX`, which is plugin-only).
2. `RobotPawn.h`: include the new header, next to the others.
3. `ARobotPawn::AddSensor()` (`RobotPawn.cpp`): add `case SensorType::ALTIMETER: SensorClass = UAltimeter::StaticClass(); break;`.
4. `ARobotPawn::ResolveSensorId()` (`RobotPawn.cpp`), only if an existing request should also reach the new type. Its `TypeCompatible` lambda is how the RGB config and data requests reach the depth and segmentation cameras, and `LIDAR` reaches `LIDAR_LIVOX`. A new standalone type needs nothing here.

`add_sensor` and `list_sensors` then work for the type with no further code.

## 4. Dispatch

In `FSimServer::Handlers()` (`Server/SimServer.cpp`), add the new request bodies to the list that registers `SensorOp`:

```cpp
for (const B Body : {B::GetRgbCameraConfigRequest, ..., B::GetRangefinderDataRequest, B::GetAltimeterDataRequest})
{
	Add(Body, &FSimServer::SensorOp);
}
```

And add one `case` per body to the `switch` in `FSimServer::SensorOp()` (`Server/SimServerRobots.cpp`), saying which type serves it and whether it is a config read, a config write or data:

```cpp
case B::GetAltimeterDataRequest: Type = SensorType::ALTIMETER; break;
```

`SensorOp` leases the robot, resolves (or creates) the sensor, checks that a data request reached the kind of sensor it reads, takes the slot's mutex and calls `GetData`, `GetConfig` or `SetConfig`. `FlightForge.Api.Handlers` fails if a body has no handler.

## 5. Config conversion

If the sensor has a config, keep the plugin's own struct (Unreal units) and convert at the edge in `GetConfig` and `SetConfig`, with the wire's object API types (`flightforge::wire::AltimeterConfigT`). Put reusable conversions in `FSensorWire` (`Sensors/SensorWire.h`) rather than inline: mounts, intrinsics (shifted between Unreal's and OpenCV's pixel-centre conventions), distortion, noise, rolling shutter, exposure, lens effects and encoding are already there, and so are `Image` and the RGB config table that the RGB, depth and both segmentation cameras share. Validate on the connection thread and `Reply.Fail()` with a message that names the field and the limit. Geometry crosses through `FWireFrame` only.

## 6. Devices (optional)

A real product is one entry in `BuildRegistry()` of `Devices/SensorDeviceLibrary.cpp`: the sensors it creates, their poses in the housing, and a `Configure` callback with the datasheet values. A housing mesh goes in `Content/Meshes/Sensors/`, and its file name is added to the `RuntimeDependencies` list of housings in `FlightForgeCore.Build.cs` so that it ships in a packaged build. See [Devices](../guide/sensors/devices.md).

## 7. Version and document

Bump `ApiMinor` (a new sensor type is additive) as described in [Adding an op](./adding-an-op.md#5-bump-the-api-version), and mirror it in the connector. Add a row per request to `docs/wire-1.0-ops.md` in the plugin repository, then update the site: [Sensor ops](../api/sensor-ops.md), [Sensors overview](../guide/sensors/overview.md) and a page for the sensor next to the others in `guide/sensors/`.

## 8. The connector

The generated bindings are already in place after step 1. What is left is the hand-written client.

<Tabs groupId="client">
<TabItem value="cpp" label="C++">

In `include/flight_forge_connector/data_types.h`, add the result struct. In `robot_client.h`, declare the method, and implement it in `src/robot_client.cpp`, passing the optional sensor id through `Sensor()` as every sensor read does:

```cpp title="include/flight_forge_connector/data_types.h"
struct AltimeterReading
{
  double stamp  = 0.0;
  double height = 0.0;  // m, NaN for no return
};
```

```cpp title="src/robot_client.cpp"
Expected<AltimeterReading> RobotClient::GetAltimeterData(const int sensor_id) {
  FBB        b;
  const auto reply = connection_->Call(b, wire::CreateGetAltimeterDataRequest(b), robot_id_, Sensor(sensor_id));
  Status     status;
  const auto body = Body<wire::AltimeterDataResponse>(reply, status);
  if (!body) {
    return status;
  }
  return AltimeterReading{body->stamp(), body->height()};
}
```

`add_sensor` needs no new method: `AddSensor(wire::SensorType::ALTIMETER)` works as soon as the bindings are regenerated.

</TabItem>
<TabItem value="python" label="Python">

In `python/flightforge/client.py`, add a method to `Robot` next to `rangefinder()`. `_call` builds the request table by name, and `sensor_id=-1` means "the default sensor":

```python
def altimeter(self, sensor_id=-1):
    """(height in m, NaN for no return; stamp)."""
    body = _body(self._call("GetAltimeterDataRequest", sensor_id), "AltimeterDataResponse")
    return body.height, body.stamp
```

`SensorType` is exported from the generated enum, so `robot.add_sensor(SensorType.ALTIMETER)` works as soon as the bindings are regenerated.

</TabItem>
</Tabs>

Add the type to the tests that cover every sensor: `kStampedTypes` and `ReadStamp()` in `tests/sim_integration.cpp`, and `STAMP_READERS` in `python/tests/test_sim_integration.py`. They check that each sensor stamps simulated time. Add an offline test against the fake server (`python/tests/test_client.py`, `tests/unit_tests.cpp`) and one live test that checks a physical answer. See [Testing](./testing.md).

## 9. The ROS node

The node (`mrs_uav_flightforge_simulator`) pulls sensors from the connector at configured rates and publishes them. Adding a type touches these places, using the rangefinder as the pattern:

| File | Change |
|---|---|
| `include/.../sensor_config.h`, `src/sensor_config.cpp` | A params struct with a `rate` and the sensor's settings, a `loadAltimeter()` block loader, a field in `SensorsConfig`, `loadType<...>()` in `loadSensors()`, and the type name in `kSensorTypes` and in `highestRate()` (the lockstep grid follows the fastest sensor) |
| `config/flightforge_simulator.yaml` | A block under `sensors/` with `n_sensors: 0` and a `default` block, units in the comments |
| `include/.../sensors.h` | A sensor struct holding the params, the id, the publisher and a connector |
| `src/flightforge_simulator.cpp` | Per UAV, a section that creates the sensor with `add(SensorType::ALTIMETER, name, pose)` and its publisher, a `fetchAltimeter()` that reads, converts to a ROS message with `worldStamp(reading->stamp)` and publishes, and one `add(altimeters_, &FlightforgeSimulator::fetchAltimeter)` line where the workers are scheduled |
| `src/sensor_conversions.cpp` | Pose and message conversions that deserve a unit test, such as `rangefinderPose()`, which turns the simulator's -Z beam into `sensor_msgs/Range`'s +x |
| `test/` | A test of the loader and the conversion; fixtures in `test/fixtures/` |

Move the connector pin in the node's `.gitman.yaml` to the commit that carries the new method, as described in [Adding an op](./adding-an-op.md#8-the-ros-node-if-it-uses-the-op). See [Topics and services](../clients/ros/topics-and-services.md) and [Configuration](../clients/ros/configuration.md) for what to document on the client side.

## Checklist

- [ ] `SensorType` value appended in `sensors.fbs`; tables appended to the two unions; `tools/generate_wire.sh` run
- [ ] `USensor` subclass in `Sensors/`, stamped with simulated time, thread rules followed
- [ ] `SensorType` in `Sensor.h`, `RobotPawn.h` include, `AddSensor()` case, `ResolveSensorId()` if needed
- [ ] Bodies in the `SensorOp` list and `switch`
- [ ] `ApiMinor` bumped and mirrored; `docs/wire-1.0-ops.md` and this site updated
- [ ] C++ and Python client methods; every-sensor stamp tests extended; live test
- [ ] ROS node, if it publishes the sensor
