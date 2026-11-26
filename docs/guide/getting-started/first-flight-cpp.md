---
title: First flight in C++
sidebar_position: 4
---

This page takes you from a running simulator to a drone that has flown a few metres and an image saved to disk, using the C++ client library. It assumes the simulator is [running](./run-the-simulator.md) on the same machine with the default port, 8600.

## 1. Get the library

Clone the connector repository and fetch its dependencies as described in [Build](../../clients/cpp/build.md). Then create a project directory next to it:

```text
first_flight/
├── CMakeLists.txt
├── first_flight.cpp
└── mrs_flight_forge_connector/     the cloned repository
```

`CMakeLists.txt` builds the library as part of your project:

```cmake
cmake_minimum_required(VERSION 3.15)
project(first_flight CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

set(BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
add_subdirectory(mrs_flight_forge_connector)

add_executable(first_flight first_flight.cpp)
target_link_libraries(first_flight PRIVATE flight_forge_connector)
```

## 2. Fly and take a picture

`first_flight.cpp`:

```cpp
#include <chrono>
#include <cmath>
#include <fstream>
#include <iostream>
#include <memory>
#include <numbers>
#include <thread>

#include <flight_forge_connector/robot_client.h>
#include <flight_forge_connector/simulator_client.h>

using namespace flightforge;
using namespace std::chrono_literals;

int main() {
  auto            connection = std::make_shared<Connection>("127.0.0.1", 8600);
  SimulatorClient sim(connection);
  if (!sim.Connect(5)) {
    std::cerr << "no simulator on 127.0.0.1:8600" << std::endl;
    return 1;
  }

  const auto info = sim.GetInfo();
  if (!info.ok || info->major != SimulatorClient::kApiMajor) {
    std::cerr << "the simulator does not speak API " << SimulatorClient::kApiMajor << ".x" << std::endl;
    return 1;
  }

  const auto world = sim.SwitchWorld("warehouse");  // returns once the new world ticks
  if (!world.ok) {
    std::cerr << "switch failed: " << world.error << std::endl;
    return 1;
  }

  // an x500 quadrotor 1.5 m above the floor, facing +x
  const auto id = sim.SpawnRobot("x500", Pose::At(0.0, 0.0, 1.5), "uav1");
  if (!id.ok) {
    std::cerr << "spawn failed: " << id.error << std::endl;
    return 1;
  }
  RobotClient robot(connection, *id);

  // 3 m forward while turning 90 degrees to the left, as 50 small teleports
  for (int i = 0; i <= 50; ++i) {
    const double s      = i / 50.0;
    const auto   result = robot.SetPose(Pose::At(3.0 * s, 0.0, 1.5, std::numbers::pi_v<double> / 2.0 * s), true);
    if (!result.ok) {
      std::cerr << "set_state failed: " << result.error << std::endl;
      return 1;
    }
    if (result->hit) {
      std::cout << "stopped by a collision" << std::endl;
      break;
    }
    std::this_thread::sleep_for(40ms);
  }

  const auto state = robot.GetState();
  if (state.ok && state->state.base) {
    const Vec3& p = state->state.base->position;
    std::cout << "position [m]: " << p.x << " " << p.y << " " << p.z << std::endl;
  }

  // the first read adds a default RGB camera; its frames arrive as JPEG
  std::this_thread::sleep_for(200ms);
  const auto image = robot.GetRgbCameraData();
  if (!image.ok || image->compression != wire::Compression::JPEG) {
    std::cerr << "no JPEG frame: " << image.error << std::endl;
    return 1;
  }
  std::ofstream("rgb.jpg", std::ios::binary).write(reinterpret_cast<const char*>(image->data.data()), image->data.size());
  std::cout << "saved a " << image->width << "x" << image->height << " image taken at sim time " << image->stamp << " s" << std::endl;

  sim.RemoveRobot(*id);
  return 0;
}
```

## 3. Build and run

```bash
cmake -S first_flight -B build -DCMAKE_BUILD_TYPE=Release
cmake --build build
./build/first_flight
```

Build in Release: copying large frames in an unoptimised client can take longer than rendering them.

## What happened

- Every simulator request returns a `Status` or an `Expected<T>`: check `.ok`, read `.error` on failure, and dereference (`*id`, `image->data`) for the value. Request failures are returned rather than thrown. Lifecycle and accessor methods have ordinary return types: for example `Connect()` returns `bool`, `Disconnect()` returns `void` and `Id()` returns `int`.
- `SimulatorClient` and `RobotClient` share one `Connection`. A `RobotClient` addresses its robot by id; there is no per-robot port.
- Positions and orientations are in the **ground frame**: metres, x forward, y left, z up from the floor under the level's start point. `Pose::At(x, y, z, yaw)` builds a pose with a yaw in radians. See [Frames and units](../concepts/frames-and-units.md).
- FlightForge has no dynamics: `SetPose` teleports the robot. With collision checks on, the robot sweeps from its old pose to the new one and stops at the first obstacle (`hit`, `impact_point`).
- Reading a sensor type the robot does not have adds a default one: a 640x480 RGB camera with a 90° field of view, 0.25 m in front of the base, capturing at 30 Hz of simulated time. Its frames are JPEG at quality 90 unless you change the camera's encoding.

## Next steps

- [SimulatorClient](../../clients/cpp/simulator-client.md), [RobotClient](../../clients/cpp/robot-client.md) and the [data types](../../clients/cpp/data-types.md).
- The [command-line tools](../../clients/cpp/cli.md) and [examples](../../clients/cpp/examples.md) shipped with the library, such as `capture_all`, which saves one frame from every camera type.
- [Time, lockstep and capture rates](../concepts/time-and-lockstep.md) for deterministic runs.
