# WeatherStrip

![WeatherStrip logo](branding/weatherstrip.png)

A weather app for the [BUSY Bar](https://busy.app): a window onto the weather
where you are. It paints one small pixel-art landscape, live, and keeps painting
it all day and all year.

- **Through the day** the sun crosses the sky and the shadows turn with it. Dusk
  colours the clouds, the stars come out, the moon rises in its real phase, and
  windows and lamps light the ground after dark.
- **Through the year** the trees bud, turn and go bare with your local
  temperatures. Snow settles as deep as it lies outside and stays while it
  freezes, and a hard week of frost ices the lake.
- **Right now**, whatever the sky is doing outside, it does in the scene: rain,
  fog, wind from a breeze to a gale, a thunderstorm with lightning.
- **The picture is the data.** Every part of the scene is a reading you can see:
  how cloudy it is, how hard it rains or snows, the wind's strength and
  direction, how far you can see, how deep the snow lies, and where the sun and
  moon really are. The time and temperature sit in the corner.
- **Want to know if it will rain at 4 PM?** Turn the wheel: the scene shows the
  forecast weather for each hour ahead.

It runs entirely on the bar, anywhere in the world, with no account, API key or
companion service.

![A summer evening in the Forest, from the low sun to the stars](docs/media/evening.gif)

## An evening, a storm and a year

![A summer evening on the Skyline, from sunset to the lit city](docs/media/city-evening.gif)

A July evening in 4-minute steps, 6:40 PM to 11:40 PM. Above, the Forest: the
low sun, sunset, the coloured dusk with a young moon setting, fireflies and the
stars. Here, the Skyline: sunset behind the towers, and the windows coming on.

![A thunderstorm over the Skyline at night](docs/media/storm.gif)

A thunderstorm after dark. Each strike lights the city.

![The Grove in spring rain, summer sun, an autumn wind and winter snow](docs/media/seasons.gif)

The Grove through the year, from the scene demo: spring rain, summer sun, an
autumn wind and winter snow.

## Features

- Five scenes: House, Forest, Skyline, Grove, Lakefront.
- Live weather, refreshed every 15 minutes, with the time and temperature on the
  scene.
- A 24-hour forecast on the wheel: each detent previews the next hour.
- A written report of current conditions and the rest of today.
- Severe weather warnings in the United States and its territories (see
  [Coverage](#coverage)). While a Severe or Extreme warning is in force for your
  saved place, the bar's LED lights up red on any WeatherStrip screen, even
  after you acknowledge the warning card.
- Sun and moon positions for your coordinates, with lunar phases, the daytime
  moon and eclipses.
- Weather effects: lightning, wind-driven rain and snow, lake spray, low cloud,
  sun and moon glitter on water, fog, haze and smoke, heat shimmer over the
  Lakefront's far shore on hot afternoons, glistening snow, and a lake that
  freezes after a week of hard frost.
- Light: shadows turn and stretch with the sun, the moon lights the night by its
  phase, and the campfire, windows and lamps light what is around them.
- Trees that bud, leaf, colour and go bare with the local temperature history,
  in either hemisphere.
- Seasonal and timed details: chimney smoke, a campfire, rush-hour traffic, lit
  windows, fireflies, Christmas and Halloween decorations, a rainbow after rain,
  shooting stars, and fireworks on New Year's Eve and national days.
- Worldwide place search by city or postal code, local time, °C or °F, and a 12-
  or 24-hour clock.
- A scene demo with sixteen weather presets, and a short tutorial after setup.

## Scenes

| House                                  | Forest                                 |
| -------------------------------------- | -------------------------------------- |
| ![House](docs/media/house.gif)         | ![Forest](docs/media/forest.gif)       |
| **Skyline**                            | **Grove**                              |
| ![Skyline](docs/media/skyline.gif)     | ![Grove](docs/media/grove.gif)         |
| **Lakefront**                          | **Fireworks**                          |
| ![Lakefront](docs/media/lakefront.gif) | ![Fireworks](docs/media/fireworks.gif) |

The animations are drawn from the app's own scene plan and its packaged art:
72×16 pixels, each drawn as a separate LED, as on the bar, and without the
clock. [`screenshots/`](screenshots) holds unscaled captures from a BUSY Bar and
the BUSY Bar Emulator: 72×16 from the front, and 160×80 from the rear for
`back-*.png`.

## Under the hood

- **Art:** 23,706 pre-rendered animation variants in 400 banks (about 93 MB),
  chosen at run time through 85 bit-packed lookup tables in the app's script,
  which the firmware limits to 256,000 bytes.
- **Astronomy:** sun and moon positions, lunar phases and eclipses, from an
  ephemeris generated from Astral.
- **Weather:** Open-Meteo forecasts and temperature history, and in the US the
  nearest National Weather Service station. Every reading is validated and
  expires after two hours. Lying snow stays while it freezes: in frost the scene
  keeps the deepest snow Open-Meteo has reported, by its hourly record of the
  last seven days, and above freezing the snow goes no faster than it can melt.
- **Warnings:** a streaming parser for the National Weather Service alert feed,
  within a fixed memory budget.
- **Time and seasons:** local time from bundled IANA time-zone tables, since the
  runtime has no `Intl`; tree stages from 400 days of temperature history; lake
  ice from a week of frost.
- **Display:** one draw at a time, with leases, recovery from lost replies, and
  staged reveals so a scene change never flashes.
- **Code:** about 10,000 lines of TypeScript in 94 files, 1,324 app tests with
  at least 99% line coverage enforced, and 160 tests for the Python tools. CI
  runs the full check on every push to `main` and every pull request.

[docs/DESIGN.md](docs/DESIGN.md) explains each part and the firmware behaviour
it depends on.

## Controls

| On the scene            | Action                                       |
| ----------------------- | -------------------------------------------- |
| Turn wheel              | Preview the next 24 hours, one hour a turn   |
| Press wheel             | Settings (from a forecast: back to live)     |
| Start                   | Next scene                                   |
| Start twice quickly     | Written report; its pages turn by themselves |
| Back                    | Quit (from a forecast: back to live)         |
| Any input, on a warning | Acknowledge it                               |

If the weather could not be fetched, Start retries the download.

In menus, turn the wheel to choose, press it to continue and press Back to go
back. Start saves Settings, runs a place search, retries automatic location, and
switches the ZIP editor to city search. Every screen can be used from the front
display alone: animated cues at its right edge show which controls act there.
The rear repeats them with more detail.

## Setup

On first launch, press the wheel and follow the wizard: country, city or postal
code, clock format, temperature units and text color. Nothing is saved until the
final review is confirmed.

Setup ends with an optional tutorial that practises the controls on a sample
day. It saves nothing and can be replayed from Settings. Back offers to leave it
early.

Settings (press the wheel on the scene) has the same choices, plus holiday
dates, a US ZIP editor, automatic location, data credits, the scene demo, the
tutorial and reset.

### Scene demo

Settings → Scene demo. Turn the wheel through the presets, press Start to change
scene, and press any other button to return to Settings. The presets are sunny
day, heat wave, sunset, nightfall with a rising moon, moonlit night, spring
rain, a thunderstorm at dusk, rainbow, fog, autumn wind, snowfall, blizzard,
winter night, Halloween, Christmas and fireworks.

The demo requests no forecast and saves only the scene you leave it on. It
returns to Settings after three minutes without input.

## Coverage

| Feature                           | Where it works                                                                                |
| --------------------------------- | --------------------------------------------------------------------------------------------- |
| Scenes, live weather, forecast    | Worldwide                                                                                     |
| Sun, moon, seasons, local time    | Worldwide                                                                                     |
| Severe weather warnings           | United States, Puerto Rico, US Virgin Islands, Guam, Northern Mariana Islands, American Samoa |
| Haze, smoke, station-observed fog | United States and territories                                                                 |

Warnings and station observations come from the US National Weather Service,
which covers only the United States and its territories. A place known to be
elsewhere is never sent to it, and its confirmation screen says "Local warnings
not available". A place saved without a country is sent only if its coordinates
fall inside a rough box around the US or a territory. If warning updates fail,
the rear says "Warning updates unavailable"; warnings already received stay in
force until they expire.

## Data and privacy

Stored on the bar, in per-app storage: one place (name, coordinates and, where
known, ZIP, country and time zone), display preferences, the selected scene, a
small tree-stage cache and the depth of the snow lying there. Reset setup erases
all of it.

Sent from the bar:

- the saved coordinates, to Open-Meteo for weather, temperature history and, at
  3 °C or colder, the last week's snow record, and to the National Weather
  Service for places in its coverage;
- typed search text and the chosen country, when searching for a place;
- for automatic location only, one request signed with the bar's device
  certificate, containing no coordinates.

Details: [PRIVACY.md](PRIVACY.md).

| Data                          | Provider                                                                         |
| ----------------------------- | -------------------------------------------------------------------------------- |
| Weather and forecast          | [Open-Meteo](https://open-meteo.com/) (CC BY 4.0)                                |
| City search                   | Open-Meteo geocoding, using [GeoNames](https://www.geonames.org/) (CC BY 4.0)    |
| Postal-code search            | [Photon](https://photon.komoot.io/), using OpenStreetMap data (ODbL)             |
| US observations, alerts       | [National Weather Service](https://www.weather.gov/) (US Government public data) |
| Automatic location (optional) | BUSY's weather service                                                           |

Full attributions: [NOTICE.md](NOTICE.md).

## Development

Requirements: Node.js 24, [uv](https://docs.astral.sh/uv/) for the Python tools,
and a bar on firmware 1.5.1 (API 27.16.0) or newer. uv runs the tools under the
Python version in `.python-version` with the packages in
`tools/requirements.txt`.

```sh
npm ci
npm run check   # type checks, lint, format, tests and coverage, build, package limits
npm run install:usb -- --host 10.0.4.20 --output dist/install.json
```

`10.0.4.20` is the bar's default address over USB. The unpacked package is about
90 MB, which takes longer to install than `busy-cli app install` waits, so
`install:usb` performs the same install with a longer timeout and logs each
step.

| Command                   | Purpose                                                                  |
| ------------------------- | ------------------------------------------------------------------------ |
| `npm test`                | Unit and app-level tests, in Node, with no bar or network                |
| `npm run test:coverage`   | The same tests; fails below 99% of lines or 95% of branches of `shared/` |
| `npm run typecheck`       | Type-checks the app and the tests                                        |
| `npm run build`           | `busy-cli build` → `dist/<id>.tgz`                                       |
| `npm run check:package`   | Verifies the archive against the BUSY Apps Catalog's limits              |
| `npm run test:tools`      | Tests of the Python tools, on a synthetic package                        |
| `npm run typecheck:tools` | Type-checks the Python tools and their tests                             |
| `npm run install:usb`     | Installs the built archive on a bar over USB                             |

Node tests cannot show how fast code runs on the bar.
[docs/REVIEW.md](docs/REVIEW.md) lists the checks that need a bar.

## How it works

The firmware plays animations itself, so the app never draws scene frames. Every
layer of every scene is rendered ahead of time for each combination of
conditions that changes it, and packaged with the app. At run time the app
chooses layers and tells the firmware which to play.

```
weather + coordinates + clock
        │
        ▼
 weather/open-meteo.ts      provider response → validated conditions
 sky/environment.ts         sun and moon position, phase, eclipses
        │
        ▼
 scene/plan.ts              conditions → list of packaged animation layers
        │
        ▼
 scene/engine.ts            sends changed layers, renews leases, plays effects
```

[docs/DESIGN.md](docs/DESIGN.md) covers the design decisions and the firmware
behaviour the code depends on.

### Repository layout

```
src/
  main.ts            firmware entry point; starts the app
  appmeta/           manifest, icons and packaged animation banks
  LICENSE.txt        licence, packaged with the app
  NOTICE.txt         attributions, packaged with the app
shared/              application code, bundled into one script
  app/               controller: state, input per mode, screens, jobs, storage
  scene/             scene selection, layer engine, clock, demo presets
  alerts/            US weather warnings (CAP): streaming parser, state, card
  weather/           providers, validation, forecast, written report
  location/          place search, place names, automatic location, time zones
  sky/               astronomy: sun, moon, eclipses
  display/           display channel, bitmaps, hints, loading card
  model/             shared records: place, weather, scene input, preferences
  util/              JSON narrowing, bounded response reading, small helpers
  data/              generated lookup tables and fonts
test/                unit tests by area; app-level tests in app/; the harness and fake
                     clock in helpers/; recorded replies and reference values in fixtures/
tools/               package check, USB install, asset import
docs/                design notes, review checks, README media
screenshots/         BUSY Apps Catalog listing images: front 72×16, rear 160×80
branding/            logo
types/               firmware globals
```

Folders under `shared/` import only from folders listed below them;
`test/architecture.test.ts` enforces it.

Application code sits in `shared/`, not `src/`, because `busy-cli build` emits
every module under `src/` as its own script and copies other files there into
the package. Code imported from outside `src/` is bundled into `main.js`.

### Generated files

The animations under `src/appmeta/`, everything in `shared/data/` except
`ui-assets.json`, and `shared/sky/ephemeris/generated.js` are generated by the
authors' art tools, which are not part of this repository. They are committed
because the BUSY Apps Catalog, BUSY's app store, builds the app from this
repository with `busy-cli build` alone.

`tools/sync_assets.py` imports a rebuilt scene catalog: the banks, their lookup
tables (bit-packed losslessly on import) and the art data, such as fonts, clock
digits and the warning card. The interface animations in `src/appmeta/ui/` (the
tutorial, the wheel cues and the Play/Pause button) are imported one at a time
with `python tools/sync_assets.py --ui /path/to/name.anim`, which records each
one's sections and size in `shared/data/ui-assets.json` and its SHA-256 in
`tools/ui-assets.json`. The country, time-zone, display-option and
weather-vocabulary tables and the ephemeris are copied in by hand.

## License

[GPL-3.0-or-later](LICENSE). Source files are marked GPL-2.0-or-later, except
the generated ephemeris, which contains code adapted from Astral (Apache-2.0)
and is GPL-3.0-or-later; that makes version 3 the licence of the combined app.
See [NOTICE.md](NOTICE.md).
