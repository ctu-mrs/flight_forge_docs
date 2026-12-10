---
title: Weather and time of day
sidebar_position: 2
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

Three sim ops control the environment:

- `set_weather` (`SetWeatherRequest`)
- `set_daytime` (`SetDaytimeRequest`)
- `get_daytime` (`GetDaytimeRequest` / `GetDaytimeResponse`)

FlightForge looks for the world's sky system at runtime and drives it directly, so these ops work the same way in [built-in](./built-in-worlds.md) and [custom](./custom-worlds.md) worlds.

## Sky systems

The simulator checks each level for the following, in order. `get_daytime` reports which one it found in its `sky` field.

| `sky` | Found when the level has | Time of day | Day cycle (`animate`) | Weather |
|---|---|---|---|---|
| `ultra_dynamic_sky` | an `Ultra_Dynamic_Sky` actor (or a Blueprint subclass) | yes, through its `Time of Day` | yes | only if the level also has an `Ultra_Dynamic_Weather` actor |
| `sun_sky` | a `SunSky` actor from the SunPosition plugin | yes, through `SolarTime` | no | no |
| `lights` | neither of the above, but a visible directional or sky light that is not static | yes, by moving and dimming the lights | no | no |
| (none) | none of the above | refused | refused | refused |

How the `lights` fallback works:

- **Sun choice.** It uses the directional light marked as the atmosphere sun (index 0), or else the brightest one.
- **Sun motion.** A **movable** sun rises at 06:00 in its own azimuth, is overhead at 12:00 and sets at 18:00: elevation = (hour − 6) × 15°. A **stationary** sun is not rotated, only switched off below the horizon.
- **Sky lights.** Non-static sky lights are scaled between 2 % and 100 % of their original intensity, following the sun's elevation.
- **What counts.** Hidden lights, and lights that do not affect the world, are ignored.

## Weather

`set_weather` takes a `Weather` enum value. Every change is instant (no transition), and Ultra Dynamic Weather's random variation is switched off so the weather stays as requested. Each value applies the matching preset from Ultra Dynamic Weather's `Weather_Presets` folder:

![The same view in sunny, cloudy, foggy and sand storm weather.](/img/shots/weather-strip.jpg)

*Unchanged from erding_airbase: the same RGB pose at 14:00, HIGH quality, 1280x720, 90 degrees, after set_weather SUNNY, CLOUDY, FOGGY and SAND_DUST_STORM (dead_spruce_forest has no weather system).*

| `Weather` | Value | Preset |
|---|---|---|
| `SUNNY` | 0 | `Clear_Skies` |
| `CLOUDY` | 1 | `Cloudy` |
| `FOGGY` | 2 | `Foggy` |
| `RAIN` | 3 | `Rain` |
| `RAIN_LIGHT` | 4 | `Rain_Light` |
| `RAIN_THUNDERSTORM` | 5 | `Rain_Thunderstorm` |
| `SAND_DUST_CALM` | 6 | `Sand_Dust_Calm` |
| `SAND_DUST_STORM` | 7 | `Sand_Dust_Storm` |
| `SNOW` | 8 | `Snow` |
| `SNOW_BLIZZARDS` | 9 | `Snow_Blizzard` |
| `OVERCAST` | 10 | `Overcast` |

The lidar reacts to the weather and the sun too: see [Lidar, weather and sun](../sensors/lidar.md#weather-and-sun).

Animated weather effects such as rain and lightning run on simulated time. They slow down under time dilation and freeze while [lockstep](../concepts/time-and-lockstep.md) holds the world paused.

## Time of day

`set_daytime` takes `hour` (0–23) and `minute` (0–59) and sets the sky's clock. Both clients reject other values before sending; the simulator rejects them too, with `H:MM is not a time of day`.

![The same view at dawn, noon, dusk and night.](/img/shots/daytime-strip.jpg)

*The same RGB pose in dead_spruce_forest (HIGH quality, 1280x720, 90 degrees, ALL_FRAMES capture) after set_daytime at 06:30, 09:30, 12:00 and 17:15; the world is lit by its own lights and is black at night, so no night frame.*

The optional `animate` flag controls the sky's own day cycle:

| `animate` | Effect |
|---|---|
| absent (default) | Leaves the level's day cycle as it is. |
| `true` | Turns on Ultra Dynamic Sky's day cycle, running at the day and night lengths set on the level's sky actor. Refused on other sky systems. |
| `false` | Stops Ultra Dynamic Sky's day cycle. On other sky systems it does nothing. |

The simulator applies `animate` first. If that is refused, the clock is not set either. `set_daytime` itself never stops a running cycle.

`get_daytime` returns:

| Field | Type | Meaning |
|---|---|---|
| `hour` | double | Hours since midnight, 0–24. In a `lights` world it is NaN until the first `set_daytime`. |
| `animated` | bool | Whether the sky's day cycle is running. Always false outside Ultra Dynamic Sky. |
| `sky` | string | `ultra_dynamic_sky`, `sun_sky` or `lights` |
| `weather` | `Weather` | The last `set_weather`, `SUNNY` until then (since 1.9). A level that starts rainy still reports `SUNNY` until the first call. |

An animated clock advances with **simulated** time. It follows time dilation and holds still while the world is paused, including between lockstep steps, so a run replayed in lockstep sees the same sky at the same simulated time.

## Examples

<Tabs groupId="client">
<TabItem value="python" label="Python">

```python
from flightforge import Simulator, Weather, FlightForgeError

sim = Simulator()
sim.set_weather(Weather.RAIN)          # or "rain", or 3
sim.set_daytime(18, 30)                # 18:30, the level's cycle untouched
sim.set_daytime(10, 0, animate=True)   # start the day cycle from 10:00

hour, animated, sky = sim.daytime()
print(f"{hour:.2f} h, animated={animated}, sky={sky}, weather={sim.weather()}")

try:
    sim.set_weather("snow")
except FlightForgeError as error:
    if "has no sky system" in str(error):
        print("this world has no weather")
    else:
        raise
```

</TabItem>
<TabItem value="cpp" label="C++">

```cpp
#include <flight_forge_connector/simulator_client.h>

namespace ffw = flightforge::wire;

flightforge::SimulatorClient sim;
sim.Connect();

if (const auto s = sim.SetWeather(ffw::Weather::RAIN); !s) {
  // s.error contains "has no sky system" in a world without weather
  std::cerr << s.error << "\n";
}

sim.SetDaytime(18, 30);        // animate unset: keep the level's cycle
sim.SetDaytime(10, 0, true);   // run Ultra Dynamic Sky's cycle from 10:00

if (const auto day = sim.GetDaytime()) {
  std::cout << day->hour << " h, " << day->sky << (day->animated ? ", animated" : "") << "\n";
}
```

</TabItem>
<TabItem value="ros" label="ROS 2">

The node sets the weather and the time once at startup:

```yaml
mrs_uav_flightforge_simulator:
  weather_type: "cloudy"   # a Weather name, any case
  daytime:
    hour: 18
    minute: 25
```

Hours must be 0–23 and minutes 0–59. A missing sky/weather system logs a warning and startup continues. Invalid clock values and other rejected settings log an **error**, but startup still continues with the existing lighting. An unknown configured `weather_type` or `graphics_settings` name is more severe and makes the node exit. The node does not set `animate`. See [ROS configuration](../../clients/ros/configuration.md).

</TabItem>
</Tabs>

## Errors

All failures come back as a failed reply with an error string. Every error caused by a missing sky system contains the phrase **`has no sky system`**. Clients can match on it to tell an unsupported world apart from a real failure; the ROS node does exactly that.

| Situation | Error |
|---|---|
| `set_weather` in a world without an `Ultra_Dynamic_Weather` actor | `this world has no sky system for weather: no Ultra_Dynamic_Weather actor` |
| `set_daytime` or `get_daytime` in a world with no sky actor and no light that can change | `this world has no sky system: no Ultra_Dynamic_Sky or SunSky actor and no visible directional or sky light that can change at runtime` |
| `animate: true` on `sun_sky` or `lights` | `this world's sky (...) has no day cycle of its own; only Ultra Dynamic Sky animates time of day` |
| A weather value outside the enum | `N is not a weather type` |
| The preset asset was not cooked into the build | `the weather preset ... is not in this build` |

:::caution Brightness and night
Some worlds that accept `set_daytime` stay bright at night because they are lit from inside, for example `industrial_warehouse`. The [built-in worlds](./built-in-worlds.md) table lists the sky system of each world.
:::

To give your own level weather and time of day, see [Custom worlds](./custom-worlds.md#sky-weather-and-time-of-day).
