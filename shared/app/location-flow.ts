// SPDX-License-Identifier: GPL-2.0-or-later
// Moving between the location screens, and switching to a confirmed place.
import { newSearch } from "./location-entry.ts";
import { BLANK_ZIP } from "../model/place.ts";
import type { Place } from "../model/place.ts";
import type { Preferences } from "../model/preferences.ts";
import type { App } from "./context.ts";
import { forgetScene } from "./scene-flow.ts";
import { clearMessage, setMessage } from "./state.ts";
import { syncAlert } from "./warnings.ts";

/** COUNTRIES[0] is "worldwide"; the first real country follows it. */
export const FIRST_COUNTRY = 1;

/**
 * Until the user has saved preferences, units and clock format follow the
 * place: Fahrenheit and 12-hour in the US, Celsius and 24-hour elsewhere.
 */
export function suggestedPreferences(app: App, place: Place | null): Preferences {
  const result = { ...app.state.preferences };
  if (app.preferencesStored) return result;
  const international = !!place?.country && place.country !== "US";
  result.units = international ? "c" : "f";
  if (international) result.clock = "24";
  else delete result.clock;
  return result;
}

/** Abandons any lookup in progress and returns to the location menu. */
export function leaveEditor(app: App): void {
  const { state } = app;
  app.jobs.cancel();
  state.weatherLoading = false;
  state.search.results = [];
  state.locating = false;
  state.candidate = null;
  state.mode = "location";
  state.countryForSearch = false;
  clearMessage(state);
}

export function openLocation(app: App, fromSettings: boolean): void {
  const { state } = app;
  app.locationFromSettings = fromSettings;
  leaveEditor(app);
  state.locationChoice = 0;
  Object.assign(state.search, newSearch(null));
  state.zip = state.place?.zip || BLANK_ZIP;
  state.digit = 0;
  // First-run setup starts with the country, not the method menu.
  if (!state.place && !fromSettings) {
    state.mode = "country";
    state.search.country = FIRST_COUNTRY;
  }
}

/** Drops everything known about the previous place's weather and warnings. */
export function forgetWeather(app: App): void {
  const { state, refresh } = app;
  state.obs = null;
  state.hours = [];
  state.forecastAt = 0;
  state.forecast = null;
  // Rain at the old place earns no rainbow at the new one.
  app.sceneFlow.lastRain = -Infinity;
  state.currentWeather = null;
  app.live = null;
  app.weatherClient.forgetFoliage();
  refresh.foliagePending = false;
  state.warningsUnavailable = false;
  forgetScene(app);
  app.alerts.clear();
  refresh.nextAlerts = 0;
  refresh.alertFailures = 0;
  refresh.nextWeather = 0;
  refresh.weatherFailures = 0;
}

/** Makes the confirmed candidate the live place, and fetches its weather if `fetchNow`. */
export function activateLocation(app: App, fetchNow = true): void {
  const { state } = app;
  const place = state.candidate;
  if (!place) return;
  app.jobs.cancel();
  state.place = place;
  state.candidate = null;
  state.preferences = suggestedPreferences(app, state.place);
  state.search.results = [];
  forgetWeather(app);
  syncAlert(app);
  // A location chosen from Settings returns there with its other drafts intact.
  state.mode = app.locationFromSettings ? "settings" : "scene";
  if (!app.locationFromSettings) state.draft = null;
  app.locationFromSettings = false;
  state.settingEdit = false;
  state.setupStep = 0;
  state.weatherLoading = true;
  if (state.mode === "scene") setMessage(state, "Checking local weather...");
  // Back in Settings the menu looks as it did, so it says what just happened.
  else setMessage(state, "Location saved: " + place.name, "location-saved");
  if (fetchNow) app.jobs.enqueue("weather");
}
