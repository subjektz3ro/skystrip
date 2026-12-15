// SPDX-License-Identifier: GPL-2.0-or-later
// Everything the view needs to draw one frame of either display.
import type { LocationSearch } from "./location-entry.ts";
import { newSearch } from "./location-entry.ts";
import type { Hour, Observation } from "../model/weather.ts";
import { BLANK_ZIP } from "../model/place.ts";
import type { Place } from "../model/place.ts";
import type { SceneProgress } from "../scene/engine.ts";
import type { Preferences } from "../model/preferences.ts";
import type { SettingsPage } from "./settings-menu.ts";
import { storedPreferences } from "../model/preferences.ts";
import { DEFAULT_SCENE } from "../scene/scenes.ts";
import type { SceneName, SceneWeather } from "../model/scene.ts";
import type { ReportPage } from "../weather/report.ts";
import { freshObservation } from "../model/weather.ts";
import { availableHours } from "../weather/forecast.ts";
import type { Tutorial } from "./tutorial.ts";
import type { ConnectionProblem } from "./connection.ts";

export type Mode =
  | "welcome"
  | "country"
  | "search"
  | "results"
  | "zip"
  | "auto"
  | "location"
  | "confirm"
  | "setup"
  | "offer"
  | "tutorial"
  | "scene"
  | "report"
  | "settings"
  | "about"
  | "demo"
  | "reset";

/** Why a message is showing, for screens whose front label depends on it. */
export type MessageKind =
  | "info"
  | "save-failed"
  | "no-matches"
  | "query-short"
  | "query-long"
  | "search-failed"
  | "location-saved"
  | "no-wifi"
  | "joining-wifi"
  | "no-internet";

/** A warning as its card and the rear display word it. */
export interface AlertLabels {
  event: string;
  expiry: string;
}

export interface State {
  mode: Mode;

  // Saved profile.
  place: Place | null;
  preferences: Preferences;
  scene: SceneName;

  // One-line status or error for the current screen.
  message: string;
  messageKind: MessageKind;

  // Location editor.
  search: LocationSearch;
  /** The place awaiting confirmation. */
  candidate: Place | null;
  /** True when `candidate` is the emulator's canned sample. */
  simulated: boolean;
  zip: string;
  /** Cursor position in the ZIP editor. */
  digit: number;
  locationChoice: number;
  /** A postal search is waiting for the user to name its country. */
  countryForSearch: boolean;
  locating: boolean;

  // First-run wizard and settings. Edits stay in `draft` until Start saves them.
  draft: Preferences | null;
  setupStep: number;
  setting: number;
  settingEdit: boolean;
  settingsPage: SettingsPage;
  about: number;
  /** Index of the demo weather preset on show. */
  demo: number;

  // Weather.
  weatherLoading: boolean;
  /** Start of the current weather attempt, for the native elapsed-time display. */
  weatherStartedAt: number;
  warningsUnavailable: boolean;
  /** What kept the last poll from its service, if the connection was to blame. */
  connection: ConnectionProblem | null;
  /** When `connection` took its present value; 0 while there is no problem. */
  connectionSince: number;
  obs: Observation | null;
  hours: Hour[];
  /** When `hours` was received. */
  forecastAt: number;
  currentWeather: SceneWeather | null;

  // Forecast preview and wheel readout.
  forecast: Hour | null;
  /** The UTC offset, in seconds, the scene's clock and the readout are shown in. */
  clockOffset: number;
  /** The previewed hour's local time is not known, so it is labelled UTC. */
  clockUtc: boolean;
  readoutLabel: string;
  /** The readout covers the scene until this time. */
  readoutUntil: number;
  /** The readout stays up a moment longer, until the scene behind it has changed. */
  revealing: boolean;

  report: { pages: ReportPage[]; page: number } | null;
  /** Practice state, kept separate from the saved scene and live forecast. */
  tour: Tutorial | null;
  /** NO is selected on the tutorial offer at the end of setup. */
  offerNo: boolean;
  alert: AlertLabels | null;
  sceneProgress: SceneProgress;
}

export function initialState(): State {
  return {
    mode: "welcome",
    place: null,
    preferences: storedPreferences(null),
    scene: DEFAULT_SCENE,
    message: "",
    messageKind: "info",
    search: newSearch(null),
    candidate: null,
    simulated: false,
    zip: BLANK_ZIP,
    digit: 0,
    locationChoice: 0,
    countryForSearch: false,
    locating: false,
    draft: null,
    setupStep: 0,
    setting: 0,
    settingEdit: false,
    settingsPage: undefined,
    about: 0,
    demo: 0,
    weatherLoading: false,
    weatherStartedAt: Date.now(),
    warningsUnavailable: false,
    connection: null,
    connectionSince: 0,
    obs: null,
    hours: [],
    forecastAt: 0,
    currentWeather: null,
    forecast: null,
    clockOffset: 0,
    clockUtc: false,
    readoutLabel: "",
    readoutUntil: 0,
    revealing: false,
    report: null,
    tour: null,
    offerNo: false,
    alert: null,
    sceneProgress: { ready: false, building: false, error: false, settled: false },
  };
}

export function setMessage(state: State, text: string, kind: MessageKind = "info"): void {
  state.message = text;
  state.messageKind = kind;
}

export function clearMessage(state: State): void {
  setMessage(state, "");
}

/** Whether the animated scene is what the display shows: live, or demo weather. */
export function showsScene(state: State): boolean {
  const tour = state.tour;
  return (
    state.mode === "scene" ||
    state.mode === "demo" ||
    (state.mode === "tutorial" && !!tour && (tour.step < 4 || tour.step === 6) && !tour.skip && tour.until !== 0)
  );
}

/** True when there is neither a fresh reading nor a usable forecast to show. */
export function weatherMissing(state: State, now: number): boolean {
  return !freshObservation(state.obs, now) && !availableHours(state.hours, state.forecastAt, now).length;
}
