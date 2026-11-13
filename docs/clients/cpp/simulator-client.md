---
title: SimulatorClient
sidebar_position: 2
---

`flightforge::SimulatorClient` (header `flight_forge_connector/simulator_client.h`) wraps every simulator-wide
operation: time, worlds, scene objects, world queries and robots. Poses are in the ground frame (x forward,
y left, z up), metres, quaternions `(x, y, z, w)`.

No call throws. Each returns a [`Status`](data-types.md#results) or an `Expected<T>`: test it as a `bool`, read
`error` on failure, and dereference (`*r`, `r->`) or read `r.value` on success.

```cpp
#include <flight_forge_connector/simulator_client.h>

using namespace flightforge;

SimulatorClient sim;                       // 127.0.0.1:8600
if (!sim.Connect(10)) { /* nothing listening */ }

if (const auto status = sim.SwitchWorld("Warehouse"); !status) {
  std::cerr << status.error << std::endl;
}
const auto id = sim.SpawnRobot("x500", Pose::At(0.0, 0.0, 2.0), "uav1");
```

## Construction and connection

```cpp
static constexpr uint16_t kApiMajor = 1;
static constexpr uint16_t kApiMinor = 3;

SimulatorClient(const std::string& address = "127.0.0.1", uint16_t port = Connection::kDefaultPort);
explicit SimulatorClient(std::shared_ptr<Connection> connection);

bool Connect(int attempts = 1, std::chrono::milliseconds retry_delay = std::chrono::milliseconds(500));
void Disconnect();
const std::shared_ptr<Connection>& SharedConnection() const;
void SetStepTimeout(std::chrono::milliseconds timeout);

Status            Ping();
Expected<ApiInfo> GetInfo();
```

- `Connection::kDefaultPort` is 8600.
- `Connect` tries `attempts` times, `retry_delay` apart. A call on a closed connection reconnects once before
  failing.
- `SharedConnection()` hands the connection to `RobotClient`s, so a simulator and its robots share one socket.
  Calls on one `Connection` take turns under a mutex; to let requests overlap, give each `RobotClient` its own
  connection (the simulator serves each connection on its own thread).
- Replies wait 10 s by default; change it with `SharedConnection()->SetReceiveTimeout(...)`. `Step` waits up to
  `SetStepTimeout` (120 s by default).
- `GetInfo` returns `ApiInfo{major, minor, schema}`; `schema` is the compiled `flightforge.bfbs`. The client does
  not check the version itself: compare `info->major` with `kApiMajor` after connecting.

## Time

```cpp
Expected<TimeInfo>   GetTime();
Expected<float>      GetFps();
Expected<double>     SetTimeDilation(double dilation);
Expected<double>     SetFixedTimestep(double dt, double adaptive_min_dt = 0.0);
Status               SetLockstep(bool enabled);
Expected<StepResult> Step(uint32_t ticks = 1);
```

| Call | Notes |
|---|---|
| `GetTime` | `TimeInfo{wall_time, sim_time, time_dilation}`, s; `sim_time` since the level began. |
| `GetFps` | Rendered frames per wall-clock second. |
| `SetTimeDilation` | Simulated s per wall s; returns what the engine applied after its clamp. |
| `SetFixedTimestep` | Every tick advances simulated time by `dt` s; `0` follows the wall clock. `adaptive_min_dt > 0` lets an event camera shrink the step. Returns the applied `dt`. |
| `SetLockstep` | Parks the world paused; it then advances only through `Step`. |
| `Step` | Runs `ticks` ticks and returns `StepResult{sim_time, tick_count}` once every camera has its frames. |

```cpp
sim.SetFixedTimestep(0.01);       // 10 ms per tick
sim.SetLockstep(true);
for (int i = 0; i < 100; ++i) {
  const auto step = sim.Step(1);
  if (!step) break;
  // read sensors for step->sim_time
}
sim.SetLockstep(false);
sim.SetFixedTimestep(0.0);
```

See [Time and lockstep](../../guide/concepts/time-and-lockstep.md).

## World

```cpp
Status                SwitchWorld(const std::string& level);
Status                SetWeather(wire::Weather weather);
Status                SetDaytime(int hour, int minute, std::optional<bool> animate = std::nullopt);
Expected<DaytimeInfo> GetDaytime();
Status                SetGraphicsSettings(wire::GraphicsQuality quality);
Status                SetForestDensity(int level);
Status                SetForestHillyLevel(int level);
Status                SetMutualVisibility(bool enabled);

Expected<wire::CaptureMode> GetCaptureMode();
Status                      SetCaptureMode(wire::CaptureMode mode);

Expected<Vec3>                       GetWorldOrigin();
Expected<wire::GetClassMapResponseT> GetClassMap();
```

| Call | Notes |
|---|---|
| `SwitchWorld` | A level name or a full package path. `WorldName::Name2Level()` maps friendly names (`"valley"`, `"warehouse"`, ...) to level names. |
| `SetWeather` | `wire::Weather::SUNNY`, `CLOUDY`, `FOGGY`, `RAIN`, `RAIN_LIGHT`, `RAIN_THUNDERSTORM`, `SAND_DUST_CALM`, `SAND_DUST_STORM`, `SNOW`, `SNOW_BLIZZARDS`, `OVERCAST`. |
| `SetDaytime` | `hour` 0 to 23, `minute` 0 to 59, else fails locally with `not a time of day`. `animate` unset keeps the level's day cycle; `true` runs it at the level's day length (Ultra Dynamic Sky only). |
| `GetDaytime` | `DaytimeInfo{hour, animated, sky}`; `hour` is NaN on a world lit by its own lights until `SetDaytime`; `sky` is `ultra_dynamic_sky`, `sun_sky` or `lights`. |
| `SetGraphicsSettings` | `wire::GraphicsQuality::LOW`, `MEDIUM`, `HIGH`, `EPIC`, `CINEMATIC`. |
| `SetForestDensity`, `SetForestHillyLevel` | Procedural forest only. |
| `SetMutualVisibility` | `false` hides every robot from the other robots' sensors. |
| `GetCaptureMode`, `SetCaptureMode` | `wire::CaptureMode::ALL_FRAMES`, `ON_MOVEMENT`, `ON_DEMAND`. |
| `GetWorldOrigin` | The ground frame's origin in Unreal **centimetres**, only for aligning with editor coordinates. |
| `GetClassMap` | The segmentation class tree (`classes`, each with `id`, `path`, `parent_id`). |

`SetWeather` and `SetDaytime` fail with an error containing `has no sky system` on a world without one; treat it
as a warning if your code runs on several worlds. See
[Weather and daytime](../../guide/worlds/weather-and-daytime.md).

## Scene

```cpp
Expected<std::vector<int>> SpawnObjectsFromYaml(const std::string& yaml);
Expected<int>              RemoveSpawnedObject(int object_id);
Expected<int>              RemoveAllSpawnedObjects();
Status                     MoveSpawnedObject(int object_id, const Pose& pose, const Vec3& scale = Vec3{1.0, 1.0, 1.0});

Expected<std::vector<SpawnedObject>> ListSpawnedObjects();
Expected<std::string>                ExportScene();

Expected<AssetList>   ListAssets(const std::string& path_prefix = "", const std::string& name_filter = "");
Expected<int>         LoadLibrary(const std::string& path);
Expected<LibraryPage> ListLibrary(const std::string& library = "", const std::string& object_class = "",
                                  const std::string& filter = "", uint32_t offset = 0, uint32_t limit = 200);
```

| Call | Notes |
|---|---|
| `SpawnObjectsFromYaml` | Places a spawn-config document ([Scene YAML](../../api/scene-yaml.md)); returns the object ids. |
| `RemoveSpawnedObject` | Returns how many objects were removed. |
| `RemoveAllSpawnedObjects` | Removes every spawned object; returns how many. |
| `MoveSpawnedObject` | Ground-frame pose, per-axis scale. |
| `ListSpawnedObjects` | `SpawnedObject{id, asset, stencil, pose, scale}`. |
| `ExportScene` | A YAML document that recreates the spawned objects. |
| `ListAssets` | `AssetList{assets, truncated}`. |
| `LoadLibrary` | Loads a manifest or a directory of glTF models on the simulator's machine; returns its object count. |
| `ListLibrary` | `LibraryPage{objects, total}`; each `wire::LibraryObjectT` has `spawn_name` for a spawn config's `asset`. |

```cpp
const auto ids = sim.SpawnObjectsFromYaml(R"(
frame: ground
objects:
  - asset: /Engine/BasicShapes/Cube
    position: [5.0, 0.0, 0.5]
    orientation: [0.0, 0.0, 45.0]
)");
if (ids && !ids->empty()) {
  sim.MoveSpawnedObject(ids->front(), Pose::At(5.0, 1.0, 0.5));
}
```

See [Scene editing](../../guide/worlds/scene-editing.md) and [Object library](../../guide/worlds/object-library.md).

## World queries

```cpp
Expected<WorldMesh> GetWorldMesh(const Vec3& center = {}, const Vec3& extent = {}, uint32_t max_triangles = 0);

Expected<std::vector<float>> GetDistanceBatch(const std::vector<std::array<float, 3>>& points, double max_radius = 5.0,
                                              double tolerance = 0.001, bool terrain_only = false);

Expected<std::vector<double>> GetSurfaceHeight(const std::vector<Vec3>& points, bool ignore_robots = true);
```

| Call | Notes |
|---|---|
| `GetWorldMesh` | `WorldMesh{vertices, indices, truncated, source_count}`, vertices in m; any `extent` component `<= 0` takes the whole world. |
| `GetDistanceBatch` | Distance in m from each point to the nearest collision surface; `max_radius` when nothing is nearer, 0 inside. |
| `GetSurfaceHeight` | Height in m of the first upward-facing surface below each point, NaN where there is none; a NaN `z` traces from the top of the world. At most 100000 points per call. |

The mesh and distance queries block the simulator's game thread while they run; raise the receive timeout for
large ones. See [World queries](../../guide/worlds/world-queries.md).

## Robots

```cpp
Expected<int>                    SpawnRobot(const std::string& name, const Pose& pose, const std::string& label = "");
Expected<std::vector<RobotInfo>> ListRobots();
Status                           RemoveRobot(int robot_id);

Expected<std::vector<SetStateResult>> SetStates(const std::vector<std::pair<int, RobotState>>& states,
                                                bool collide = false, bool wait_applied = true);
```

| Call | Notes |
|---|---|
| `SpawnRobot` | `name` is a shipped description (`UavFrameType::KnownNames()`: `x500`, `t650`, `a300`, `robofly`, `wing`, `wing_2`, `gimbal`, `empty`, `drone10`, `drone20`), a library id or a `.glb`. `label` names the instance. Returns the robot id. |
| `ListRobots` | `RobotInfo{id, name, kind, label}`. |
| `SetStates` | Many robots in one message, as `(robot_id, RobotState)` pairs. The result is empty unless `wait_applied`. |

```cpp
std::vector<std::pair<int, RobotState>> states;
for (int i = 0; i < 3; ++i) {
  RobotState s;
  s.base = Pose::At(2.0 * i, 0.0, 2.0);
  states.emplace_back(robot_ids[i], s);
}
sim.SetStates(states, /*collide=*/false, /*wait_applied=*/false);
```

Per-robot operations live on [RobotClient](robot-client.md).
