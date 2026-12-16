# AGENTS.md

Notes for AI coding agents working on WeatherStrip, an app for the BUSY Bar.

- The app runs in the bar's JerryScript runtime, not Node.js or a browser. Read
  [docs/DESIGN.md](docs/DESIGN.md) before changing anything that draws, stores
  or fetches; it lists the firmware behaviours the code depends on.
- `src/main.ts` is the firmware entry point and must not export anything.
  Application code lives in `shared/` and is bundled by `busy-cli build`.
- Do not edit generated files: everything in `shared/data/` (catalog data,
  fonts, vocabulary, country and timezone tables),
  `shared/sky/ephemeris/generated.js` and the animations under
  `src/appmeta/scenes`, `src/appmeta/details` and `src/appmeta/ui`. The one
  exception is `shared/data/ui-assets.json`, which names the interface
  animations; their hashes are in `tools/ui-assets.json`. `tools/sync_assets.py`
  imports a rebuilt catalog; the art tools themselves are not part of this
  repository (README, "Generated files").
- Run `npm run check` before finishing. It type-checks the app, the tests and
  the Python tools, lints both, checks formatting, runs the app tests with a
  coverage floor (99% of lines, 95% of branches) and the tool tests, builds, and
  verifies the package against the BUSY Apps Catalog's limits.
- Passing `npm run check` does not establish input timing on the bar or clear
  controls. Changes to input handling, display traffic, timers, startup,
  response parsing, bulk data processing or storage also need a run on a bar or
  in the BUSY Bar emulator; [docs/REVIEW.md](docs/REVIEW.md) lists what to
  measure and which screens and controls to cover.
- Never patch BUSY Bar firmware. If a capability is missing, degrade gracefully.
