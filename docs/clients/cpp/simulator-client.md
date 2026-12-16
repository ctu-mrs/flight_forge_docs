---
title: SimulatorClient
sidebar_position: 2
---

`flightforge::SimulatorClient` (header `flight_forge_connector/simulator_client.h`) wraps every simulator-wide
operation: time, worlds, scene objects, world queries and robots. Poses are in the ground frame (x forward,
y left, z up), metres, quaternions `(x, y, z, w)`.

Each request operation returns a [`Status`](data-types.md#results) or an `Expected<T>` rather than throwing: test it as a `bool`, read `error` on failure, and dereference (`*r`, `r->`) or read `r.value` on success. Lifecycle and accessor methods use the ordinary return types shown below.

```cpp
#include <flight_forge_connector/simulator_client.h>

using namespace flightforge;

SimulatorClient sim;                       // 127.0.0.1:8600
if (!sim.Connect(10)) { /* nothing listening */ }

if (const auto world = sim.SwitchWorld("warehouse"); !world) {
  std::cerr << world.error << std::endl;
}
const auto id = sim.SpawnRobot("x500", Pose::At(0.0, 0.0, 2.0), "uav1");
```

## Construction and connection

```cpp
static constexpr uint16_t kApiMajor = 1;
static constexpr uint16_t kApiMinor = 8;

SimulatorClient(const std::string& address = "127.0.0.1", uint16_t port = Connection::kDefaultPort);
explicit SimulatorClient(std::shared_ptr<Connection> connection);

bool Connect(int attempts = 1, std::chrono::milliseconds retry_delay = std::chrono::milliseconds(500));
void Disconnect();
const std::shared_ptr<Connection>& SharedConnection() const;
void SetStepTimeout(std::chrono::milliseconds timeout);
void SetSwitchTimeout(std::chrono::milliseconds timeout);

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
  `SetStepTimeout` (120 s by default); `SwitchWorld` waits up to `SetSwitchTimeout` (31 minutes by default, just over the simulator's own 30 minute limit on a switch).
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
| `GetFps` | Engine ticks per simulated second (`1 / DeltaSeconds`), not wall-clock fps when time is dilated. Compare simulated and wall time to measure real throughput. |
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
Expected<WorldList>         ListWorlds();
Expected<SwitchWorldResult> SwitchWorld(const std::string& level);
Status                SetWeather(wire::Weather weather);
Status                SetDaytime(int hour, int minute, std::optional<bool> animate = std::nullopt);
Expected<DaytimeInfo> GetDaytime();
Status                SetGraphicsSettings(wire::GraphicsQuality quality);

Expected<ViewportImage> GetViewportImage(std::optional<int> robot_id = std::nullopt, int sensor_id = -1, int view = 0, bool raw = true);
Status                  ReleaseViewport();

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
| `ListWorlds` | `WorldList{worlds, current, loading}`. Each `WorldInfo{name, package, display_name}`; `name` is what `SwitchWorld` takes. `current` is the package of the world that has begun play (empty while none has), `loading` the package a switch in progress is loading. See [`ListWorldsRequest`](../../api/sim-ops.md#list_worlds). |
| `SwitchWorld` | A name from `ListWorlds`, a package path, or a short name that is unique ignoring case. An unknown name is refused. Returns once the new world ticks, as `SwitchWorldResult{package, removed_robots}`. Robots do not survive a switch: `removed_robots` lists the ids that went with the old world. |
| `SetWeather` | `wire::Weather::SUNNY`, `CLOUDY`, `FOGGY`, `RAIN`, `RAIN_LIGHT`, `RAIN_THUNDERSTORM`, `SAND_DUST_CALM`, `SAND_DUST_STORM`, `SNOW`, `SNOW_BLIZZARDS`, `OVERCAST`. |
| `SetDaytime` | `hour` 0 to 23, `minute` 0 to 59, else fails locally with `not a time of day`. `animate` unset keeps the level's day cycle; `true` runs it at the level's day length (Ultra Dynamic Sky only). |
| `GetDaytime` | `DaytimeInfo{hour, animated, sky, weather}`; `hour` is NaN on a world lit by its own lights until `SetDaytime`; `sky` is `ultra_dynamic_sky`, `sun_sky` or `lights`. |
| `GetViewportImage` | The main viewport, read after its next frame, as `ViewportImage{image, fov_deg}` (`fov_deg` horizontal). With a `robot_id` and a camera's `sensor_id`, the viewport first takes that camera's pose, field of view and image size (`view`: stereo eye, 0 left, or fisheye face) and keeps them until `ReleaseViewport`. `raw` selects uncompressed pixels over JPEG. |
| `ReleaseViewport` | Gives the viewport its own view and window size back. See [`GetViewportImageRequest`](../../api/sim-ops.md#get_viewport_image). |
| `SetGraphicsSettings` | `wire::GraphicsQuality::LOW`, `MEDIUM`, `HIGH`, `EPIC`, `CINEMATIC`. |
| `SetForestDensity`, `SetForestHillyLevel` | Procedural forest only. |
| `SetMutualVisibility` | Partial in current 1.x: applies only to robots spawned subsequently and only some sensor types. See [Mutual visibility](../../guide/concepts/robots.md#mutual-visibility). |
| `GetCaptureMode`, `SetCaptureMode` | `wire::CaptureMode::ALL_FRAMES`, `ON_MOVEMENT`, `ON_DEMAND`. |
| `GetWorldOrigin` | The ground frame's origin in Unreal **centimetres**, only for aligning with editor coordinates. |
| `GetClassMap` | The segmentation class tree (`classes`, each with `id`, `path`, `parent_id`). |

:::warning Breaking change in C++
`SwitchWorld` returns `Expected<SwitchWorldResult>` instead of `Status` since API 1.7. Code that stores the result in a `Status` or compares it as one must change; testing it as a `bool` still works. The `WorldName::Name2Level()` table is gone: take names from `ListWorlds`.
:::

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
Expected<std::vector<double>> GetSurfaceHeight(const std::vector<Vec3>& points, const std::vector<int32_t>& robot_ids);
```

| Call | Notes |
|---|---|
| `GetWorldMesh` | `WorldMesh{vertices, indices, truncated, source_count}`, vertices in m; any `extent` component `<= 0` takes the whole world. `max_triangles = 0` uses the server's 2,000,000-triangle cap. |
| `GetDistanceBatch` | Distance in m from each point to the nearest collision surface; `max_radius` when nothing is nearer, 0 inside. |
| `GetSurfaceHeight` | Height in m of the first upward-facing surface below each point, NaN where there is none; a NaN `z` traces from the top of the world. At most 100000 points per call. The `robot_ids` overload (API 1.8) takes one id per point: point `i` leaves out only robot `robot_ids[i]` (`-1` for none) and stands on every other robot; it overrides `ignore_robots`. |

The mesh and distance queries block the simulator's game thread while they run; raise the receive timeout for
large ones. See [World queries](../../guide/worlds/world-queries.md).

## Robots

```cpp
Expected<int>                    SpawnRobot(const std::string& name, const Pose& pose, const std::string& label = "",
                                                  const std::optional<std::array<float, 3>>& propeller_color = std::nullopt);
Expected<std::vector<RobotInfo>> ListRobots();
Status                           RemoveRobot(int robot_id);

Expected<std::vector<SetStateResult>> SetStates(const std::vector<std::pair<int, RobotState>>& states,
                                                bool collide = false, bool wait_applied = true);
```

| Call | Notes |
|---|---|
| `SpawnRobot` | `name` is a shipped frame (`UavFrameType::KnownNames()`: `x500`, `t650`, `a300`, `robofly`, `wing`, `wing_2`, `gimbal`, `empty`, `drone10`, `drone20`) or an external `.glb`/`.gltf` model name. `label` names the instance. `propeller_color` is linear RGB, 0 to 1; empty keeps the default yellow (API 1.10). Returns the robot id. Inline `description_yaml` is reserved in the wire but not exposed by this C++ method and is rejected by the current simulator. |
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
