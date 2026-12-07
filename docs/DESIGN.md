# Design notes

SkyStrip runs in the bar's embedded JavaScript runtime (JerryScript). It is not
Node.js and not a browser, and it shares the bar's CPU and memory with the
firmware and its web server. Most decisions below follow from that.

Paths without a leading directory are relative to `shared/`.

## Animations are packaged, not drawn

The firmware plays `.anim` files natively and smoothly; drawing frames from
JavaScript would cost an HTTP request per frame. So each scene layer (sky,
clouds, moon, yard, rain, fog and so on) is rendered ahead of time for every
combination of the conditions that changes it.

- Layers are stored in **banks** of up to 64 named sections, at most 128 banks
  to a directory, under `src/appmeta/scenes/` and `src/appmeta/details/`.
- `data/catalog-index.json` maps a combination of conditions to a bank and
  section. The tables store fixed-width bit fields in base64; `scene/catalog.ts`
  reads at most four characters per entry, because a decoded table would not fit
  the heap. `tools/sync_assets.py` packs the author's 16-bit tables losslessly.
  Each table records its asset-id width and, for shared rows, its row-id width;
  all-one asset bits mean missing. Package checks validate lengths, padding, row
  references and every selected native section.
- A bank's default section plays all its variants in sequence, so a layer is
  always addressed by path **and** section.
- The firmware limits animation paths to 64 characters. A longer path is
  accepted but draws a broken-asset glyph, so the limit is checked in code and
  in `tools/check_package.py`.
- Interface banks live apart from the catalog under `src/appmeta/ui/`: the
  precomposed tutorial (`tutorial.anim`), the wheel cues (`gestures.anim`) and
  the wide Play/Pause button (`buttons.anim`). Importing a catalog never touches
  them. `tools/sync_assets.py --ui /path/to/name.anim` imports one and records
  its dimensions and selectable sections in `data/ui-assets.json` and its
  SHA-256 in `tools/ui-assets.json`; the package check verifies both. The static
  report hint in `display/hints.ts` uses the same button outline.

Scenes come in two kinds. House, Forest and Skyline each have their own compiler
and extra detail layers (chimney smoke, campfire, traffic, lit windows). Grove
and Lakefront are **recipe scenes**: the pipeline renders one ground table
indexed by style, light, season and wind, plus a settled-snow overlay, and they
share the sky, cloud, wind, moon and weather layers. In the app a recipe scene
is a single entry in `SCENE_ART` (`scene/scenery.ts`). Recipe grounds are
rendered without a sun or moon position, so anything that follows one, such as
Lakefront's glitter path, is a separate overlay.

**Overlays** add detail without multiplying the ground variants. A detail that
does not change the scenery under it (lightning, fireworks and their light, a
rainbow, lake spray, glitter and ice, low cloud, the owl, the snowman, a passing
aircraft, holiday decorations) is one small transparent animation laid over
whatever the scene is showing, instead of a new dimension multiplied through
every weather and light variant of the ground. An overlay that must leave a
silhouette standing, such as lightning over the lakefront skyline, is cut out
around it in the pipeline. `SCENE_ART` says which scenes take which.

Fireworks burst behind the ground, except at the Lakefront, where they play in
front of the water and colour it. Elsewhere a second overlay casts each burst's
colour on what faces the sky: rooflines, treetops, the forest ridge, the lawn or
meadow. It is half-transparent colour that flares with the burst and fades with
its embers, shares the show's 80-frame loop, and is created in the same draw.
Holiday decorations keep their own light: a pumpkin's candle and the string
lights never dim, while night dims the skin, needles and trunk to 45% of their
daytime colour.

Heat shimmer bends light only along a long path of hot air, so it shows on
distant things, not on nearby trees and buildings. Only the Lakefront's view
reaches a far shore, so only its ground has a hot-day version: the same ground,
with the far skyline displaced by a smooth, rising noise field, sampled between
pixels so edges glide rather than jump, over a 16-second loop. The water, the
near shore and the wheel stay still. The app switches to it on a hot afternoon:
30 °C or more, the sun above 20° in a sky at most partly cloudy, no rain or fog,
and wind under 25 km/h. It replaces the ground rather than adding a layer, so it
costs no extra draw.

The art pipeline that produces the banks is separate Python tooling and is not
needed to build or run the app. The BUSY Apps Catalog, BUSY's app store, builds
the app with a plain `busy-cli build`, so the generated banks and lookup tables
are committed.

## Light

Every scene is lit by physics, in transparent light layers rendered ahead of
time like the rest of the art. The tool that renders them, the lighting pack, is
not part of this repository either. Today's art is the exposure: by day it shows
a level surface in the open under the sun and sky, and at night a half-moon
night. What differs from that is computed.

- **The sun, the sky or the moon** gives one light layer. By day the light comes
  from where the sun is drawn: shadows fall toward the viewer and stretch as the
  sun gets low, faces turned to the viewer are in shade, and roofs, treetops and
  backlit leaves catch the light. Under overcast only the sky's light is left,
  which darkens what stands under and beside things. Twilight softens what faces
  the viewer. At night the moon's brightness follows the lunar phase law, so a
  full moon brightens the scene and casts shadows, and a moonless night is
  darker than today's art.
- **The scene's own lamps, fire and windows** give a second layer, from 4
  degrees below the horizon. Their light falls off with the square of distance,
  stops at whatever stands in the way, and shows only against the light already
  there. Rain wets the ground and the lake's open water reflects each light
  toward the viewer; a frozen lake reflects nothing.
- **In fog** the lights glow, in a layer above the fog. Over Skyline and
  Lakefront, an overcast night's cloud base is lit from below by the city.
- Light layers sit at `Z.light`, above the scenery and below rain, snow and fog.
  They leave the scene's lights, the stars and the moon as they are.
- Each light kind is a **block**: its variants fill consecutive sections in
  index order, so `scene/catalog.ts` finds one by calculation
  (`{"d": dims, "o": first}`) and the block adds no lookup table to the script.
  The old moonlight layers are gone.

## One display request at a time

Every draw is an HTTP request to the bar's own web server. `DisplayChannel`
allows one in flight. Menus take the next free slot; a scene update that cannot
be sent is skipped, not queued, and the newest state is sent later.

The firmware applies a draw element by element, and a reply can be lost after
the draw has landed. Two consequences shape `app/painter.ts` and
`scene/engine.ts`:

- **Widgets are reused.** An existing element can change its text, its animation
  section or its lease, but not its position or colour. A changed appearance
  needs a new id plus an explicit retirement of the old one. Menus keep one
  opaque background element alive so the scene never shows through between two
  element updates. Old labels are retired before replacements are painted, so
  two screens cannot overlap. Backgrounds retire last, after any replacements,
  so uncovering artwork cannot leave old instructions over the scene.
- **Possibly-drawn elements are tracked.** After a failed or unanswered draw,
  the element may or may not be on the bar. Both modules remember such ids until
  a later draw retiring them is accepted or their lease expires.

The painter waits for channel backoff before constructing another draw. If a
reply is lost, it resends the complete attempted screen under the same ids until
accepted, then draws the latest view. It retains at most the previous and
attempted views, so retries cannot accumulate widgets. Geometry or colour
changes still receive new ids when a view is adopted. Possible menu and
warning-card leases are tracked through request completion plus their lifetime,
because the firmware may apply a draw after it was sent.

The firmware rejects an empty element array, including a request that only
changes the notification LED. A warning reminder therefore renews the existing
rear background when it has nothing else to draw; scrolling labels are not
restarted.

Elements carry a 120-second lease and are renewed every 60 seconds, so nothing
is left on the display if the app dies. A renewal resends a report page's
scrolling summary and restarts it, so while a page is up the renewal waits for
the page to end, at most until just before the leases would run out; the page's
own draw renews every widget instead. Short-lived elements use shorter leases:
the warning card (20 seconds), and the one-off effects: a shooting star or a
lightning strike (2 seconds each), or the forest owl (8 seconds). An effect that
plays in front of the ground in one scene and behind it in another uses a
different element id for each, because the firmware does not restack an element
it already has.

When the scene changes behind a readout, such as the hour shown while the wheel
turns, the readout stays up until the visible update is accepted. Returning from
a menu or forecast uses the same cover, and sends it before choosing the scene:
planning a scene and its sky takes about a second on the bar, and the firmware
shows the cover meanwhile. Back from Settings shows the cover within about a
second, and the scene two to three seconds after the press. An unanswered draw
cannot remove the cover on a fixed deadline, because that can expose mixed old
and new layers. A preparation error releases it; navigation can always cancel
the transition.

The firmware creates new widgets before sorting the completed batch by depth
([canvas implementation](https://github.com/busy-app/busybar-firmware/blob/1.5.1/applications/services/canvas/canvas.c)),
so an animation created at full opacity flashes over an existing cover. The
engine therefore creates unconfirmed or expired widgets at zero opacity, and
reveals them at their intended opacity only after an accepted draw. A lost reply
cannot prove that creation happened, so the invisible step is repeated. Existing
widgets, clock changes and timely renewals take a single draw. The scene is not
reported settled during this preparation.

Requests have no app-side deadline. The firmware cannot abort a request, so
abandoning one and starting another would put two in flight; a stalled request
ends when the firmware's own timeout does.

A running animation is renewed with `await_previous_end`, which lets its current
loop finish; without it the firmware restarts playback and the loop visibly
jumps. The painter renews the animated control cues the same way. Loading uses
the firmware's stock spinner and, while waiting for weather, a native
`time_since` counter, so both keep moving without redraw timers or competing
with scene draws. The counter starts with each weather attempt and keeps its
origin through lease renewals and visits to Settings. The front says PEEKING
OUTSIDE while checking weather, PAINTING while preparing a scene and TRYING
AGAIN during a retry; a scene transition shows the scene name or forecast hour
beside the spinner until the visible draw is accepted. No progress percentage or
completion time is estimated. The firmware's own loading screen precedes
JavaScript execution and cannot be updated by the app.

The report uses a static weather icon and NOW/TODAY heading with a small
Play/Pause symbol. Its scrolling text leaves space for the Back symbol at the
lower left. The outlook icon gives wet weather priority and uses only the same
uninterrupted run of local-day hours as the text. Missing data gets a question
mark.

The forest owl uses the same one-off effect lifecycle as lightning and shooting
stars. On dry, dark live scenes it plays one eight-second blink sequence every
three to six minutes at 40% opacity, instead of looping with the scenery. It is
cancelled when the scene is covered or becomes ineligible, and is omitted from
forecast previews and demos.

From 19:00 to 01:00 local time, including evenings when sunset is later, the
House window plays its TV animation. Each of those hours has one continuous
10–20 minute break showing the warm window glow; its start and length depend on
the local date and hour, so previews, redraws and restarts agree. From 01:00 to
05:00, while it is dark, a dim bedtime lamp shows instead. All three are catalog
sections played with their authored colours, timing and opacity. Outside these
hours the window is part of the ground art.

## Seasons follow the climate, not only the calendar

Live tree stages are reconstructed from 400 completed local days of mean
Open-Meteo temperature (`model/foliage.ts`). This covers a full growing and
leaf-fall cycle in either hemisphere, including leap years. Weather returns with
the current tree stage immediately; a separate job refreshes the history after
weather and any due warning poll. All these jobs share one serial queue, so a
stalled history request cannot delay weather already received, although the
firmware must finish or time out that request before another network job can
run.

History is fetched once per local day while viewing the scene, report or
tutorial. A failed request keeps the last stage and is retried no sooner than
six hours later. One successful stage is saved with its rounded location and
local date. Missing, corrupt, future-dated, other-place or previous-cycle cache
records are ignored. A growing cycle starts in March in the north and September
in the south, matching the model's spring, and the cache starts afresh at that
boundary. A confirmed bare tree cannot regrow during autumn or winter, even if a
later history revises past temperatures. A calendar and climate guess has no
such authority: the first valid history can replace it.

After a restart, a valid saved stage is available before the background refresh.
Without one, the calendar and climate fallback is held until valid history
arrives. Reset clears both the saved and in-memory caches. A failed cache write
keeps the new stage in memory and is retried with the next day's history; it
never discards weather or the current scene.

Months shift six months south of the equator. During local autumn and winter, 55
accumulated degree-days below 18 °C turn leaves autumn colours. A further 60
degree-days below 10 °C thin the crown, and another 60 make it bare. Warm spells
pause cooling but never reverse these stages. Regrowth happens only in local
spring and summer: 20 degree-days above 5 °C produce buds, 60 young leaves and
120 a full crown. A cold spell pauses growth. Warm climates can keep their
leaves; within the tropics the artwork always does. These thresholds describe
generic deciduous artwork, not a botanical forecast for any climate or species.

House, the Forest's aspen pair and Grove use the intermediate stages. Small
transparent layers attach buds and sparse crowns to the bare branches; the
Forest masks them behind its pines. Grove's young stage reuses its spring leaves
and blossoms. Full, autumn and bare trees, and all evergreen pines, are the
scene catalog's own art. The forecast wheel keeps the live stage rather than
changing a tree within 24 hours. Fixed demos keep their authored seasons and
need no history request.

Snow is never seasonal: falling snow comes from the weather code, and snow on
the ground and branches from the reported snow depth. Settled snow glistens: on
each snowy surface one mark, two in deep snow, flares into a small cross of
light once per eight-second loop. The flares are part of the snowy ground art,
so they cost no draws or timers, and their arms are half-transparent white that
brightens whatever lies beneath. They show in any weather: every weather style
shares one snowy ground, and splitting it by weather would add about 12 KB to
the bundled catalog index, more than the script limit allows.

The same daily history freezes the Lakefront's lake. When each of the last seven
complete days averaged below 0 °C and the week -5 °C or colder, an ice sheet
covers the water, drifted when snow lies, and no spray breaks on the wall. The
sun's or moon's glitter then lies on the ice. The state is saved with the tree
stage, so a restart keeps it, and the forecast wheel keeps it too; the tropics
never freeze. Demo presets with a day mean of -5 °C or colder show it.

## Only what was observed is shown

- Per-byte JavaScript is slow on the bar: a plain `charCodeAt` loop costs about
  35 µs a character. The small-response reader therefore converts 128 bytes per
  native call with `String.fromCharCode.apply` (spreading a typed array takes an
  iterator step per byte, twelve times slower) and yields every 2 KB. UTF-8 is
  decoded by one regular-expression pass, and ASCII is not decoded at all. A
  character loop would be quadratic: reading a string by index walks it from the
  start once it holds any character from 128 up, and Open-Meteo replies always
  contain "°C".
- Every provider response is size-bounded and each field is range-checked before
  use: `util/stream.ts` for ordinary responses, and the incremental parser in
  `alerts/cap-stream.ts` for the alert feed, which is too large to parse whole
  in the app's heap. Bodies are read with `arrayBuffer()`, whose bytes stay in
  the firmware's memory. A body that declares a `Content-Length` over its limit
  is released unread; the National Weather Service sends one, Open-Meteo does
  not.
- The forecast model and the nearest weather station expire independently after
  two hours. A stale reading is shown as missing, never as clear sky.
- The forecast preview stops at the first missing or duplicated hour instead of
  skipping over it.
- Local time comes from bundled IANA transition tables
  (`location/local-time.ts`); JerryScript has no `Intl`. If a zone's rules are
  unknown, or disagree with the provider's offset, the live clock shows the
  provider's own offset, forecast hours and warning end times are labelled UTC,
  and the report's rest-of-today page says local time is unavailable.
- Live warnings and station observations are never copied into future hours.

A failed or abandoned warning poll sets a rear-screen "Warning updates
unavailable" message on the scene and the active warning card. Existing warnings
keep their own deadlines. A successful poll clears the message, as do a change
of location and confirmed absence of NWS coverage.

## Small, infrequent storage writes

`localStorage` rewrites the whole store to flash on each write. The app writes
profile settings only on an explicit action: the final step of setup, Start in
Settings, confirming a new location, changing the scene, and Reset. Turning the
wheel never writes and never starts a request. The one automatic write is the
small `foliage-v1` cache, and only when a successful history changes the
confirmed stage, location or growing cycle.

A failed profile write keeps the unsaved state on screen with a visible error on
the front, so it can be retried. The scene is the exception: it has no screen of
its own to hold an error, so a scene that could not be remembered still changes
for the session and the failure is only logged. During setup, preferences are
written before the place, so if the second write fails the next launch still
runs setup.

## Input

Buttons act on the `short` action, which fires once after release. `press` fires
on key-down and is followed by `short`, so reacting to it double-fires.

Start does two things: one press changes the scene, two presses within 450 ms
open the report. The single-press action therefore waits out that window.
Another button, a warning or opening Settings cancels it.

### Control cues

The front supports every workflow without the rear. At its right edge, native
animations show the controls that act on the current screen: a rocking notch for
turning the wheel, a downward arrow for pressing it, both together where both
work, and an outlined Play/Pause key, tapped twice for the double press, where
Start acts. Only controls that do something are shown: a press-only confirmation
such as Reset shows no turning, an unchosen country shows only turning, and
search results show turning only for more than one match. Character entry
switches its cue to Play/Pause once the search minimum of two characters is
typed, and finishing a Settings edit with unsaved changes switches it to
Play/Pause for saving; a failed save keeps that cue. A pending search hides the
editing cues.

A Back symbol marks the lower-left corner of navigation screens, never temporary
scene names, forecast-hour readouts or loading status. The rear repeats the
controls in words and keeps clear of the firmware's rightmost 20 status columns.
Text reserves the full height of the cue column. The painter leases and renews
the cue animations like any other widget, without timers.

### Tutorial

The tutorial has its own input mode (`app/modes/tutorial.ts`) and screen. Its
`tour` state is separate from the saved scene, settings and live forecast.
`app/tutorial.ts` supplies a fixed House day: sunny 10 AM, cloudy 2 PM, rainy 5
PM and moonlit 9 PM, with Forest for practising scene changes. These samples are
composed ahead of time into one 124,250-byte bank whose ten sections cover both
clock formats. A sample change switches the section of one resident animation;
it does not run the scene planner or rebuild weather layers. The clock is baked
into each sample. The report pages are fixed sample text that cannot expire or
show live observations.

Only the expected input advances a lesson; other controls do nothing. Back opens
an Exit tutorial Yes/No question with No selected, except in the lesson that
teaches Back and on the welcome card. Holding Back still quits through the
firmware. Practice never writes preferences; only the background tree-stage
cache may be saved meanwhile.

After a sample is accepted, it gets a 2.2-second viewing pause before the next
instruction or the welcome card covers it. The one-second tick ends that pause,
never a lesson. Warnings, the exit question and pending or uncertain menu draws
extend it, so loading and display recovery cannot use up the viewing time.

The tutorial does not teach Settings. Its wheel press moves practice on, so a
card about Settings would have to either open Settings or describe a press that
does something else. Settings is named on the rear wherever a press opens it:
the first-launch welcome screen and every live scene. The “Welcome to SkyStrip”
card ends practice: its rear says whether live weather is ready, and the wheel
or Back goes to live weather.

Instructions are amber and results white. Each forecast prompt names the hour it
previews, counted from the sample's now. Real weather, warning and tree-history
jobs continue in the background and never restart the practice scene; leaving
uses fresh live weather when it has arrived, otherwise the ordinary loading or
retry screen.

The offer that ends setup picks its answer by the wheel's direction, so a quick
or doubled turn cannot flip it. Nothing is fetched while it is up: the weather
for the new place is requested once the offer is answered.

## App structure

`app/app.ts` builds one `App` object (`app/context.ts`) holding the state, the
scene engine, the job queue and the painter, and wires three inputs to it: the
firmware's input events, a one-second tick, and job completions.

- **State** (`app/state.ts`) is plain data: the mode, the saved place and
  preferences, and whatever the current screen is editing.
- **Modes** (`app/modes/`) handle input. `Record<Mode, ModeHandler>` maps each
  mode to its `turn` and `press` handlers, which change state and enqueue jobs.
  They do not build display elements: `app/input.ts` redraws after every
  handler, and requests made in the same turn share one build of the view.
- **Screens** (`app/screens/`, dispatched by `app/view.ts`) turn state into
  display elements. They are pure, so every screen is tested by comparing
  elements, without a device.
- **The painter** (`app/painter.ts`) sends the menus and readouts, and the
  **scene engine** (`scene/engine.ts`) sends the animated scene. Both go through
  the one display channel (`display/channel.ts`).
- **Jobs** (`app/jobs.ts`, `app/job-queue.ts`) are the only code that fetches
  from the internet: one runs at a time, and each checks it is still wanted
  after every `await`.

Folders under `shared/` form layers, lowest first: `data`, `util`, `model`,
`display`, `sky`, `location`, `weather`, `alerts`, `scene`, `app`. A folder
imports only from itself and from lower ones; `test/architecture.test.ts` fails
on any other import.

## Lifecycle

The firmware keeps the app alive only while a listener, timer or request is
pending. Quitting means releasing every one of them (`app/app.ts`): stop the
tick, cancel pending timers, mark network replies still in flight as unwanted,
wait for display requests to settle, clear the display, and unbind the input
listener last, from a zero-delay timer, because unbinding inside the handler
would stop the process mid-callback.

## Runtime constraints

- A nested **async arrow function** does not reliably keep lexical `this`, so
  classes capture `this` in a local variable before such callbacks.
- Promise callbacks run in the order they were queued, before any timer or
  reply, and the firmware applies a draw already sent while the script is still
  busy. `backToLive` relies on both to show its cover before the slow scene
  choice.
- There is no `TextDecoder`; `util/stream.ts` decodes UTF-8 by hand.
- A response body is never read through a stream reader (`getReader()` or
  `for await`). On firmware 1.5.1, when the garbage collector frees a spent
  reader, the firmware runs queued promise jobs inside the collector
  (`async_iterator_free_cb` in `js_readable_stream.c`); JerryScript then fails
  an internal check (fatal error 120) and the bar restarts. The BUSY Bar
  emulator, built from the same firmware sources, shows it within 100 cycles of
  a loop that reads with a reader while other promises are pending, and not in
  2,300 cycles of the same loop with `arrayBuffer()`.
- There is no `String.prototype.normalize`; `util/text.ts` folds accents with a
  table, because the firmware's text is ASCII-only and one non-ASCII character
  fails the whole draw.
- The lunar series is generated as plain numeric expressions
  (`sky/ephemeris/generated.js`), because looking the terms up in tables is too
  slow in JerryScript.

## Size and heap

The firmware loads scripts of at most 256,000 bytes, and the bundled script uses
nearly all of that; about 146 KB of it is the lookup tables, fonts and time-zone
data in `shared/data/`. `npm run check:package` prints the exact size as
`scriptBytes`, fails past the limit and warns past 250,000 bytes.

`heap_size_kib` is 512, the maximum, and parsing the script needs nearly all of
it; with 448 KB the bar runs out of memory while parsing and restarts. On
firmware 1.5.1 the bar spends 19–37 s parsing the 245–252 KB bundle, varying
between launches, before the first statement runs (from the firmware log's
`[JsRunner] Running script` line to a timestamp at the top of `main.js`).
Meanwhile the firmware's launch screen stays up and input does nothing. Module
set-up then takes 1.3–2.4 s and `startApp` about 0.15 s, and the first scene
appears about 30 s after launch. SkyStrip's code alone, with the data stubbed
out, parses in 13.5 s, and its data tables alone in under 4.1 s, so parse time
grows much faster than size. The bundled tables stay in the heap for the life of
the app. Treat any growth of the script as a risk to launch time and to the
heap, and measure it on the bar.
