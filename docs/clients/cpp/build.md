---
title: Build and link
sidebar_position: 1
---

The C++ client is the `flight_forge_connector` library in the
[connector repository](https://github.com/ctu-mrs/mrs_flight_forge_connector). It has two classes,
`flightforge::SimulatorClient` and `flightforge::RobotClient`, plus the plain data types they return.

## Requirements

- CMake 3.15 or newer and a C++20 compiler (GCC or Clang on Linux; Windows links `ws2_32`).
- Threads.
- Nothing else at run time: the FlatBuffers headers (version 25.12.19) and the generated wire code are bundled in
  `include/`.
- The examples and the top-level `CMakeLists.txt` also build [fpng](https://github.com/richgel999/fpng), fetched
  with [gitman](https://github.com/jacebrowning/gitman) into `.gitman/fpng`.

## Build the repository

```bash
git clone https://github.com/ctu-mrs/mrs_flight_forge_connector.git
cd mrs_flight_forge_connector
pip install gitman && gitman install     # fetches fpng into .gitman/
./build.sh                               # cmake -S . -B build && make -C build
```

`build.sh` configures and builds into `build/`. When the connector is the top-level project and no build type is
given, it builds `Release`: an unoptimised client spends longer copying a raw frame than the simulator takes to
render it.

| CMake option | Default | Meaning |
|---|---|---|
| `BUILD_EXAMPLES` | `ON` | Builds the [command-line tools](cli.md) in `build/examples/cli/`. |
| `BUILD_TESTS` | `OFF` | Builds the tests; run them with `ctest --test-dir build`. |
| `SSE` | `ON` | Compiles fpng with SSE4.1 and PCLMUL; set `OFF` on non-x86 machines. |

```bash
cmake -S . -B build -DBUILD_TESTS=ON
cmake --build build -j
ctest --test-dir build --output-on-failure
```

The tests are `wire_roundtrip` (messages built, verified and read back, no I/O), `unit_tests` (client logic
against a local fake) and `sim_integration` (the full API against a live simulator; it is skipped, exit code 77,
when none is running).

## Link from your own CMake project

The library target is an object library named `flight_forge_connector` with no install rules, so bring the
repository into your tree and add it as a subdirectory:

```cmake
cmake_minimum_required(VERSION 3.15)
project(my_app CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

set(BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
add_subdirectory(third_party/mrs_flight_forge_connector)

add_executable(my_app main.cpp)
target_link_libraries(my_app PRIVATE flight_forge_connector)
```

Linking the target adds `include/` to your include path and links `Threads::Threads`. The top-level
`CMakeLists.txt` still compiles fpng, so run `gitman install` in the connector checkout first.

Alternatively, compile the three sources yourself: `src/connection.cpp`, `src/robot_client.cpp` and
`src/simulator_client.cpp`, with `include/` on the include path, C++20, and pthreads. This is how the ROS 2 node
carries the connector (see [ROS 2 install](../ros/install.md)).

A minimal `main.cpp`:

```cpp
#include <iostream>

#include <flight_forge_connector/robot_client.h>
#include <flight_forge_connector/simulator_client.h>

int main() {
  flightforge::SimulatorClient sim("127.0.0.1", 8600);
  if (!sim.Connect(10)) {
    std::cerr << "no simulator" << std::endl;
    return 1;
  }

  const auto info = sim.GetInfo();
  if (!info || info->major != flightforge::SimulatorClient::kApiMajor) {
    std::cerr << "API mismatch" << std::endl;
    return 1;
  }

  const auto id = sim.SpawnRobot("x500", flightforge::Pose::At(0.0, 0.0, 2.0), "uav1");
  if (!id) {
    std::cerr << id.error << std::endl;
    return 1;
  }

  flightforge::RobotClient robot(sim.SharedConnection(), *id);
  const auto state = robot.GetState();
  if (state && state->state.base) {
    std::cout << "z = " << state->state.base->position.z << " m at " << state->stamp << " s" << std::endl;
  }

  sim.RemoveRobot(*id);
  return 0;
}
```

## Headers

| Header | Contents |
|---|---|
| `flight_forge_connector/simulator_client.h` | `SimulatorClient` |
| `flight_forge_connector/robot_client.h` | `RobotClient` |
| `flight_forge_connector/data_types.h` | `Status`, `Expected<T>`, geometry and result structs; see [Data types](data-types.md) |
| `flight_forge_connector/connection.h` | `Connection`, the framed TCP transport |
| `flight_forge_connector/wire_convert.h` | Conversions between the plain types and the generated `wire::` types |
| `flight_forge_connector/wire/*_generated.h` | Generated FlatBuffers code for the schema, namespace `flightforge::wire` |
