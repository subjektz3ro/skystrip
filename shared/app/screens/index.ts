// SPDX-License-Identifier: GPL-2.0-or-later
// Which screen draws each mode.
import type { Mode } from "../state.ts";
import { demoScreen } from "./demo.ts";
import {
  autoScreen,
  confirmScreen,
  countryScreen,
  locationScreen,
  resultsScreen,
  searchScreen,
  zipScreen,
} from "./location.ts";
import type { Screen } from "./parts.ts";
import { reportScreen, sceneScreen } from "./scene.ts";
import { aboutScreen, resetScreen, settingsScreen } from "./settings.ts";
import { offerScreen, setupScreen, welcomeScreen } from "./setup.ts";
import { tutorialScreen } from "./tutorial.ts";

/** Each mode's screen. A warning takes over whichever is showing. */
export const SCREENS: Record<Mode, Screen> = {
  welcome: welcomeScreen,
  setup: setupScreen,
  offer: offerScreen,
  tutorial: tutorialScreen,
  settings: settingsScreen,
  reset: resetScreen,
  about: aboutScreen,
  demo: demoScreen,
  auto: autoScreen,
  location: locationScreen,
  country: countryScreen,
  search: searchScreen,
  results: resultsScreen,
  zip: zipScreen,
  confirm: confirmScreen,
  report: reportScreen,
  scene: sceneScreen,
};
