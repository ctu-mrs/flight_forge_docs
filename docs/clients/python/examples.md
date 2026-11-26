---
title: Examples
sidebar_position: 7
---

Runnable scripts live in `python/examples/` of the connector repository. Each needs a running simulator on
`127.0.0.1` and `FLIGHTFORGE_PORT` (8600 when unset). Run them from the repository root:

```bash
pip install -e "python[all]"
python3 python/examples/scene_editor.py
```

Images are written to the current directory when `opencv-python` is installed.

| Script | Shows | Extras |
|---|---|---|
| `camera_realism.py` | Configuring a camera from a real sensor's calibration | `vision` |
| `event_camera_lockstep.py` | An event camera in lockstep with a trajectory | `vision` |
| `gymnasium_random_agent.py` | A Gymnasium loop | `gym`, `vision` |
| `instance_segmentation.py` | Instance ids and the id-to-actor map | `vision` |
| `intrinsics_check.py` | Reprojection check of intrinsics and distortion | `vision` |
| `mujoco_hover.py` | MuJoCo dynamics, FlightForge rendering | `mujoco`, `vision` |
| `parallel_drones.py` | Several robots sensing in parallel threads | `mujoco`, `vision` |
| `scene_editor.py` | Build, edit, export and reload a scene | |

## camera_realism.py

Configures the default RGB camera from a 640x480 module's datasheet: off-centre intrinsics
(`set_camera_intrinsics`), Brown-Conrady distortion (`set_camera_distortion`), shot and read noise
(`set_camera_noise`), a 25 ms rolling-shutter readout (`set_rolling_shutter`) and a manual 5 ms, ISO 200
exposure with motion blur from the shutter (`set_rgb_camera_config(exposure=..., lens=...)`). It then grabs a
static frame, asynchronously teleports the camera from yaw 0 to yaw π and sleeps 50 ms before grabbing a second
frame, writing `realistic_static.png` and `realistic_spinning.png`; the second shows the rolling-shutter shear. See [RGB camera](../../guide/sensors/rgb-camera.md).

## event_camera_lockstep.py

```bash
python3 python/examples/event_camera_lockstep.py [device]    # default prophesee_evk4
```

Adds an event-camera device preset, drains its buffer, sets a 1 ms fixed timestep and lockstep, hands the robot a
20 degree yaw sweep as a trajectory sampled at 100 Hz, and steps 200 ticks (0.2 s of simulated time, however
long the GPU takes). It prints the event count, rate and dropped events and writes the accumulated events to
`events_lockstep.png`, then restores free running. See [Event camera](../../guide/sensors/event-camera.md).

## gymnasium_random_agent.py

Runs `FlightForge/CameraNav-v0` with random actions for up to 100 steps and prints the reward, final distance
and whether the robot crashed. See [Gymnasium environments](gymnasium.md).

## instance_segmentation.py

Spawns a ring of 12 cubes 5 m around the robot, reads an instance frame and the id-to-actor map, prints the pixel
count and actor for up to the first 20 visible instances, and writes a colourised `instance_seg.png`. See
[Segmentation](../../guide/sensors/segmentation.md).

## intrinsics_check.py

Spawns a grid of small cubes at known ground-frame positions, finds each cube's pixel centroid in the instance
segmentation and compares it with its pinhole projection through `camera_info`'s mount. It repeats with FOV-derived
intrinsics, custom off-centre intrinsics, and Brown-Conrady distortion, and prints the mean and maximum
reprojection error of each pass; about a pixel is expected.

## mujoco_hover.py

A minimal MuJoCo quadrotor (a free body and four thrust actuators) hovers at 2 m under a PD altitude controller
with `MujocoBridge(..., substeps=5)`; every 200 steps it grabs an RGB frame from FlightForge. See
[MuJoCo bridge](mujoco.md).

## parallel_drones.py

```bash
python3 python/examples/parallel_drones.py [num_robots]    # default 3
```

Spawns robots on a 4 m circle facing the centre, each with `own_connection=True` and its own MuJoCo model, turns
mutual visibility off, and runs one thread per robot that steps the dynamics and grabs frames for 3 s. It prints
the aggregate and per-robot camera rate and saves `robot_<i>_view.png`; with mutual visibility off the other robots
are absent from the images.

## scene_editor.py

Lists spawnable assets matching `cube`, spawns eight cubes in a 6 m ring from a YAML document, lifts every second
one by 2 m with `move_object`, lists the objects, writes `export_scene()` to `scene.yaml`, clears the scene and
restores it from the export. See [Scene editing](../../guide/worlds/scene-editing.md).
