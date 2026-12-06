// SPDX-License-Identifier: GPL-2.0-or-later
// Which handler takes the wheel and the buttons in each mode.
import type { Mode } from "../state.ts";
import { demo } from "./demo.ts";
import { auto, confirm, country, location, results, search, zip } from "./location.ts";
import { offer, setup, welcome } from "./setup.ts";
import { report, scene } from "./scene.ts";
import { about, reset, settings } from "./settings.ts";
import type { ModeHandler } from "./types.ts";
import { tutorial } from "./tutorial.ts";

export const MODES: Record<Mode, ModeHandler> = {
  welcome,
  country,
  search,
  results,
  zip,
  auto,
  location,
  confirm,
  setup,
  offer,
  tutorial,
  scene,
  report,
  settings,
  about,
  demo,
  reset,
};
