// SPDX-License-Identifier: GPL-2.0-or-later
// Every menu, editor and status screen the app can show, built with the
// production view. Tests use them to check layout contracts across screens.
// Building them takes some 150 calls into the view, so it happens on first
// use, not on import. There is one builder per group of screens: Settings,
// first-run setup, choosing a place, and the scene.
import { initialState } from "../../shared/app/state.ts";
import type { MessageKind, State } from "../../shared/app/state.ts";
import { LETTERS, newSearch } from "../../shared/app/location-entry.ts";
import { cyclePreference, settingsItems } from "../../shared/app/settings-menu.ts";
import { DEFAULT_PREFERENCES, preferenceOptions } from "../../shared/model/preferences.ts";
import { frame, stableLayout } from "../../shared/app/view.ts";
import { verifiedLocalTime } from "../../shared/location/local-time.ts";
import { reportPages } from "../../shared/weather/report.ts";
import { SCRUB_REST_MS } from "../../shared/app/scene-flow.ts";
import { HOUR, MINUTE } from "../../shared/util/time.ts";
import type { Hour } from "../../shared/model/weather.ts";
import { sceneWeather } from "./scene.ts";
import { clearHours, PLACE } from "./weather.ts";
import { TUTORIAL_REPORT, TUTORIAL_STEPS } from "../../shared/app/tutorial.ts";
import { ABOUT_PAGES } from "../../shared/app/about.ts";

export interface ScreenFixtures {
  /** The elements of each screen, by fixture name. */
  fixtures: Record<string, ReturnType<typeof frame>>;
  /** Each screen's stable-layout key, or "" where widgets may come and go. */
  layouts: Record<string, string>;
}

let built: ScreenFixtures | undefined;

/** Every screen fixture, built once on first use. */
export function screenFixtures(): ScreenFixtures {
  built ??= buildScreenFixtures();
  return built;
}

/** When every fixture is drawn: 12:15 in Chicago on 29 November 2026. */
const NOW = Date.UTC(2026, 10, 29, 18, 15);

/** Adds the screen `change` makes of the base state, under `name`. */
type AddScreen = (name: string, change: Partial<State>) => void;

/** The saved place, with a ZIP that starts with zeros. */
const zeroZipPlace = () => ({ ...PLACE, zip: "00666" });

/** A place found by a worldwide city search. */
const londonPlace = () => ({
  zip: "",
  name: "London, GB",
  lat: 51.5085,
  lon: -0.1257,
  country: "GB",
  timezone: "Europe/London",
});

/** Fair weather with a westerly wind. */
const westerlyWeather = () => sceneWeather({ wind_dir: 270 });

/** Settings, open at a saved place with a fresh reading and a scene playing. */
function settingsState(): State {
  return {
    ...initialState(),
    mode: "settings",
    place: zeroZipPlace(),
    zip: "00666",
    draft: DEFAULT_PREFERENCES,
    obs: { at: NOW, tempC: 10, feelsC: 8, description: "Clear" },
    currentWeather: westerlyWeather(),
    forecastAt: NOW,
    simulated: true,
    sceneProgress: { ready: true, building: false, error: false, settled: true },
  };
}

function buildScreenFixtures(): ScreenFixtures {
  const base = settingsState();
  const fixtures: ScreenFixtures["fixtures"] = {};
  const layouts: ScreenFixtures["layouts"] = {};
  const add: AddScreen = (name, change) => {
    const state = { ...base, ...change };
    fixtures[name] = frame(state, NOW);
    layouts[name] = stableLayout(state, NOW);
  };
  settingsScreens(add);
  setupScreens(add);
  locationScreens(add);
  sceneScreens(add, base);
  tutorialScreens(add);
  return { fixtures, layouts };
}

/** Instructions, practice views, confirmation and completion use the same screen contracts. */
function tutorialScreens(add: AddScreen): void {
  for (let step = 0; step <= TUTORIAL_STEPS.length; step++) {
    const tour = { step, hour: 0, skip: false, skipYes: false, until: 0 };
    add("tutorial-" + step, {
      mode: "tutorial",
      tour,
      report: step === 4 || step === 5 ? { pages: TUTORIAL_REPORT, page: step - 4 } : null,
    });
  }
  for (const until of [null, NOW + 2200]) {
    add("tutorial-wait-" + until, {
      mode: "tutorial",
      tour: { step: 0, hour: 2, skip: false, skipYes: false, until },
    });
  }
  // The closed report's result, before the welcome card covers it.
  add("tutorial-closing", {
    mode: "tutorial",
    tour: { step: TUTORIAL_STEPS.length, hour: 0, skip: false, skipYes: false, until: NOW + 2200 },
  });
  for (const skipYes of [false, true]) {
    add("tutorial-exit-" + skipYes, {
      mode: "tutorial",
      tour: { step: 0, hour: 0, skip: true, skipYes, until: 0 },
    });
  }
}

// Settings and the screens it opens.

function settingsScreens(add: AddScreen): void {
  settingRows(add);
  settingsSaveFailures(add);
  for (let about = 0; about < ABOUT_PAGES.length; about++) add(`about-${about}`, { mode: "about", about });
  add("reset", { mode: "reset" });
  add("reset-failed", { mode: "reset", message: "Reset failed; Start: retry" });
}

/**
 * Every row of the main and holiday menus on every value it can take, selected
 * and being edited.
 */
function settingRows(add: AddScreen): void {
  for (const settingsPage of [undefined, "holidays"] as const) {
    const items = settingsItems(settingsPage);
    const prefix = settingsPage ? "holiday-" : "";
    for (let setting = 0; setting < items.length; setting++) {
      let draft = { ...DEFAULT_PREFERENCES };
      const preference = items[setting].preference;
      const count = preference === undefined ? 1 : preferenceOptions(preference).length;
      for (let option = 0; option < count; option++) {
        add(`${prefix}setting-${setting}-${option}`, { setting, draft, settingsPage });
        if (preference !== undefined) {
          add(`${prefix}editing-${setting}-${option}`, { setting, draft, settingsPage, settingEdit: true });
          draft = cyclePreference(draft, preference);
        }
      }
    }
  }
}

/** A failed save, on either menu, with a row selected or being edited. */
function settingsSaveFailures(add: AddScreen): void {
  const saveFailed = { message: "Settings could not be saved", messageKind: "save-failed" as MessageKind };
  add("save-failure", saveFailed);
  add("edit-save-failure", { settingEdit: true, ...saveFailed });
  add("holiday-save-failure", { settingsPage: "holidays", ...saveFailed });
  add("holiday-edit-save-failure", { settingsPage: "holidays", settingEdit: true, ...saveFailed });
}

// First-run setup.

function setupScreens(add: AddScreen): void {
  const candidate = zeroZipPlace();
  add("welcome", { mode: "welcome", place: null });
  add("setup-country", { mode: "country", place: null, search: { ...newSearch(null), country: 1 } });
  add("setup-country-unchosen", { mode: "country", place: null, search: newSearch(null) });
  for (const offerNo of [false, true]) add("offer-" + offerNo, { mode: "offer", offerNo });
  // Each wizard step, with the suggested preferences and with every one changed.
  for (let setupStep = 0; setupStep < 4; setupStep++) {
    add("setup-" + setupStep, { mode: "setup", place: null, candidate, setupStep });
    add("setup-" + setupStep + "-changed", {
      mode: "setup",
      place: null,
      candidate,
      setupStep,
      draft: { ...DEFAULT_PREFERENCES, units: "c", clock: "24", ink: "pink" },
    });
  }
  add("setup-save-failed", {
    mode: "setup",
    place: null,
    candidate,
    setupStep: 3,
    message: "Setup could not be saved",
  });
}

// Choosing a place.

function locationScreens(add: AddScreen): void {
  for (let locationChoice = 0; locationChoice < 4; locationChoice++) {
    add("location-" + locationChoice, { mode: "location", locationChoice });
  }
  citySearchScreens(add);
  zipEntryScreens(add);
  add("automatic", { mode: "auto", locating: true });
  add("automatic-failed", { mode: "auto", message: "Location unavailable; try again" });
  add("automatic-no-wifi", { mode: "auto", message: "Bar is not on Wi-Fi", messageKind: "no-wifi" });
  add("confirm", { mode: "confirm", candidate: zeroZipPlace() });
  add("confirm-failed", { mode: "confirm", candidate: zeroZipPlace(), message: "Location could not be saved" });
}

/**
 * The country picker, the search editor on every character, its problems,
 * results and confirmation.
 */
function citySearchScreens(add: AddScreen): void {
  const london = londonPlace();
  const search = newSearch(london);
  add("country", { mode: "country", search });
  add("country-world", { mode: "country", search: newSearch(null) });
  add("search-empty", { mode: "search", search });
  add("search-typed", { mode: "search", search: { ...search, query: "LON" } });
  add("search-space", { mode: "search", search: { ...search, letter: LETTERS.indexOf(" ") } });
  for (let letter = 0; letter < LETTERS.length; letter++) {
    add("character-" + letter, { mode: "search", search: { ...search, letter } });
  }
  add("search-pending", { mode: "search", search: { ...search, query: "LON" }, locating: true });
  const problems: [string, MessageKind][] = [
    ["Enter 2+ letters or postcode", "query-short"],
    ["Search unavailable; try again", "search-failed"],
    ["No matches; try a nearby city", "no-matches"],
    ["Bar is not on Wi-Fi", "no-wifi"],
  ];
  for (const [message, messageKind] of problems) add(message, { mode: "search", search, message, messageKind });
  for (const [message, messageKind] of problems) {
    add(message + "-typed", { mode: "search", search: { ...search, query: "LON" }, message, messageKind });
  }
  add("search-no-results", { mode: "results", search });
  add("search-results", { mode: "results", search: { ...search, results: [london] } });
  add("search-multiple-results", { mode: "results", search: { ...search, results: [london, zeroZipPlace()] } });
  add("global-confirm", { mode: "confirm", candidate: london });
}

/** The ZIP editor on each digit, with each of its problems, and while looking the ZIP up. */
function zipEntryScreens(add: AddScreen): void {
  for (let digit = 0; digit < 5; digit++) add(`zip-${digit}`, { mode: "zip", digit });
  for (const message of ["Enter a valid US ZIP", "ZIP not found", "Location unavailable; try again"]) {
    add(message, { mode: "zip", message });
  }
  add("zip-no-wifi", { mode: "zip", message: "Bar is not on Wi-Fi", messageKind: "no-wifi" });
  add("zip-finding", { mode: "zip", locating: true });
}

// The live scene, the forecast readout and the written report.

function sceneScreens(add: AddScreen, base: State): void {
  liveSceneScreens(add, base);
  for (const demo of [0, 4, 8]) {
    for (const revealing of [false, true]) {
      add(`demo-${demo}-${revealing}`, {
        mode: "demo",
        demo,
        revealing,
        readoutUntil: revealing ? 0 : NOW + SCRUB_REST_MS,
      });
    }
  }
  const hours = wetThenSnowyHours();
  forecastReadouts(add, hours);
  reportScreens(add, base, hours);
}

/**
 * The live scene with and without weather to show, while its artwork loads, and
 * under a warning.
 */
function liveSceneScreens(add: AddScreen, base: State): void {
  add("live", { mode: "scene" });
  add("partial", { mode: "scene", currentWeather: null });
  add("unavailable", { mode: "scene", obs: null, currentWeather: null });
  add("weather-loading", { mode: "scene", obs: null, currentWeather: null, weatherLoading: true });
  add("weather-timeout", { mode: "scene", obs: null, currentWeather: null, message: "Weather request timed out" });
  add("no-wifi", { mode: "scene", obs: null, currentWeather: null, connection: "wifi" });
  add("no-internet", { mode: "scene", obs: null, currentWeather: null, connection: "internet" });
  add("no-wifi-old-scene", { mode: "scene", connection: "wifi" });
  add("old", { mode: "scene", obs: { ...base.obs!, at: NOW - 24 * HOUR }, currentWeather: null });
  add("no-forecast", { mode: "scene", obs: null, readoutUntil: NOW + 1800, readoutLabel: "NO FORECAST" });
  add("loading", { mode: "scene", sceneProgress: { ready: false, building: true, error: false, settled: false } });
  add("loading-failed", {
    mode: "scene",
    sceneProgress: { ready: false, building: false, error: true, settled: false },
  });
  add("warning", { mode: "scene", alert: { event: "SEVERE THUNDERSTORM WARNING", expiry: "UNTIL 11/30 11:59 PM" } });
}

/** A forecast that turns to rain after two hours and to windy, freezing snow after nine. */
function wetThenSnowyHours(): Hour[] {
  return clearHours(NOW - 15 * MINUTE, 25, (i) => ({
    tempC: i > 8 ? -7 : 10,
    windKmh: i === 9 ? 80 : 10,
    rainChance: i > 1 ? 90 : 0,
    scene: { ...westerlyWeather(), rain: i > 1, snow: i > 8 },
  }));
}

/** The wheel readout over different forecast hours, scenes and clock formats. */
function forecastReadouts(add: AddScreen, hours: Hour[]): void {
  for (const [index, hour] of [hours[1], hours[5], hours[12], hours[24]].entries()) {
    for (const revealing of [false, true]) {
      add(`readout-${index}${revealing ? "-loading" : ""}`, {
        mode: "scene",
        forecast: hour,
        revealing,
        readoutUntil: revealing ? 0 : NOW + SCRUB_REST_MS,
        readoutLabel: `${index + 1}PM`,
        scene: (["house", "forest", "skyline", "grove"] as const)[index],
        preferences: index % 2 ? { ...DEFAULT_PREFERENCES, units: "c", clock: "24" } : DEFAULT_PREFERENCES,
        sceneProgress: { ready: index !== 2, building: index === 2, error: false, settled: index !== 2 && !revealing },
      });
    }
  }
}

/** Every page of the written report for the base reading and `hours`. */
function reportScreens(add: AddScreen, base: State, hours: Hour[]): void {
  const pages = reportPages({
    obs: base.obs,
    weather: westerlyWeather(),
    hours: hours,
    fetchedAt: NOW,
    now: NOW,
    localTime: (at: number) => verifiedLocalTime("America/Chicago", -21600, NOW, at),
    preferences: DEFAULT_PREFERENCES,
  });
  for (let page = 0; page < pages.length; page++) add(`report-${page}`, { mode: "report", report: { pages, page } });
}
