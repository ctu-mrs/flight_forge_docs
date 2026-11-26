---
title: Requirements
sidebar_position: 1
---

FlightForge has two halves with very different needs: the **simulator**, which renders and needs a capable GPU, and the **clients** (Python, C++, ROS 2), which are light and can run on another machine.

## Simulator

| | Requirement |
|---|---|
| Operating system | Linux, x86-64. The 1.x development builds are developed and measured on Ubuntu 24.04. Windows builds are unverified and no Windows 1.x package is published. |
| Graphics API | Vulkan, with a device that passes Unreal Engine's Shader Model 6 profile (see [below](#gpu)). |
| GPU | A discrete GPU. Measured on an NVIDIA Quadro RTX 5000 (Turing, 16 GB). |
| GPU driver | The vendor's Vulkan driver; on NVIDIA the proprietary driver (measurements used 580.178). |
| Video memory | 2.3 to 4.4 GB in use with one robot, depending on the world and quality level (measured with about 1 GB of that taken by the desktop). |
| System memory | The packaged simulator holds 1.2 to 2.1 GB resident in the measured worlds. |
| CPU | Several cores if you use the lidar: the default 2048 x 128 raster lidar traces 262 144 rays per scan across all cores. |
| Disk | Allow several GB for a packaged simulator and its worlds, plus additional space for Unreal's derived-data cache. There is no published 1.x artifact from which to quote an exact download size. |

The packaged simulator needs no Unreal Engine installation.

### GPU

The shipped build targets Vulkan **Shader Model 6** only. At start the engine checks the GPU against its SM6 Vulkan profile, which requires among other things mesh shaders (`VK_EXT_mesh_shader`) and at least 9 bound descriptor sets. A GPU that fails the check leaves no usable renderer, and the packaged simulator exits with code 1 about a second after start, without a window, without opening its port and without printing anything.

| GPU class | Status |
|---|---|
| NVIDIA Quadro RTX 5000 (Turing) | Measured and used for the 1.x development measurements. Other NVIDIA discrete GPUs are expected to work but are not individually verified. |
| AMD discrete GPUs with mesh shaders | Expected to work; not measured. |
| Intel UHD 6xx, Iris Xe (Gen9 to Gen12 integrated graphics) | **Does not start.** No mesh shaders. |
| AMD Radeon 680M / 780M (RDNA2 / RDNA3 integrated) | Have mesh shaders under RADV and may run the shipped build; not measured. |
| Intel Arc and Meteor Lake (Xe-LPG) integrated | Have mesh shaders; whether the driver reports the 9 descriptor sets the profile needs has not been checked. |
| CPU rendering (lavapipe), no GPU | Does not start. |

:::warning Integrated GPUs
On an Intel UHD 630 the SM6-only build does not start. The same project run with Shader Model 5 does work there, but slowly: the warehouse world holds 30 fps with one RGB camera at 10 Hz, while the valley world manages about 7 fps with no robot at all. No SM5 1.x package is published; these measurements used the editor at SM5, not a shipped SM5 package. See [Performance and hardware](../performance.md#integrated-gpus) for the measured numbers.
:::

Forcing SM6 onto an unsupported GPU with `-SkipVulkanProfileCheck` gets the renderer up, but on Intel integrated graphics it crashes in the driver on the first compute pipeline. It is not a workaround.

### Remote GPU servers

Clients reach the simulator over TCP, so a common setup is the simulator on a GPU server and the client on a laptop. The simulator listens on 127.0.0.1 by default; start it with `-FlightForgeBindAddress=0.0.0.0` (or forward the port over SSH). See [Run the simulator](./run-the-simulator.md#port-and-bind-address).

## Clients

| Client | Requirements |
|---|---|
| Python package `flightforge` | Python 3.8 or newer, `numpy`, `flatbuffers` 25.12.19. Optional: `opencv-python` (or Pillow) to decode JPEG and PNG frames, `gymnasium` 0.29 or newer, `mujoco` 3.0 or newer. Nothing is compiled. See [Install](../../clients/python/install.md). |
| C++ library `flight_forge_connector` | A C++20 compiler, CMake 3.15 or newer, POSIX threads. The FlatBuffers runtime is vendored. See [Build](../../clients/cpp/build.md). |
| ROS 2 node `mrs_uav_flightforge_simulator` | ROS 2 Jazzy, the [MRS UAV System](https://github.com/ctu-mrs/mrs_uav_system) and `mrs_multirotor_simulator`. See [Install](../../clients/ros/install.md). |

A client needs a simulator with the same API **major** version; see [Versioning](../../api/versioning.md).

## Building the simulator from source

Only needed to change the plugin or package your own build. You need:

- Unreal Engine **5.7.4**. The stock 5.7.0 binary can crash in `RHICreateTransition` ([Troubleshooting](../troubleshooting.md#the-simulator-crashes-in-rhicreatetransition)), so take 5.7.4. A stock engine builds and runs everything; a source engine with the FlightForge [engine patch](../../development/engine-patch.md) applied additionally enables exact Nanite instance ids in segmentation.
- A host Unreal project into which the plugins are placed: `FlightForgePlugin`, `UnrealYAML` and `glTFRuntime` (with the 5.7 patch shipped in the plugin repository).
- Disk space and time for shader compilation.

Start with [Set up an Unreal project](./unreal-project-setup.md), which includes the automated setup script, then see [Build from source](../../development/build-from-source.md).
