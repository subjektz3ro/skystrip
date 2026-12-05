// SPDX-License-Identifier: GPL-2.0-or-later
// Opening and closing Settings, and resetting the app to first-run setup.
import { storedPreferences } from "../model/preferences.ts";
import { DEFAULT_SCENE } from "../scene/scenes.ts";
import type { App } from "./context.ts";
import { backToLive, cancelReadout, cancelStart } from "./scene-flow.ts";
import { forgetWeather, leaveEditor, openLocation } from "./location-flow.ts";
import { clearMessage, setMessage } from "./state.ts";
import { clearProfile } from "./storage.ts";
import { syncAlert } from "./warnings.ts";

export function openSettings(app: App): void {
  const { state } = app;
  cancelStart(app);
  cancelReadout(app);
  if (!state.place) leaveEditor(app);
  state.mode = "settings";
  state.settingsPage = undefined;
  state.setting = 0;
  state.settingEdit = false;
  app.editOriginal = null;
  state.draft = { ...state.preferences };
  clearMessage(state);
}

/** Leaves no draft or partially edited value behind when changing workflows. */
export function discardDraft(app: App): void {
  app.state.draft = null;
  app.state.settingEdit = false;
  app.editOriginal = null;
}

export function closeSettings(app: App): void {
  const { state } = app;
  discardDraft(app);
  if (!state.place) {
    openLocation(app, false);
    return;
  }
  backToLive(app);
}

/**
 * Erases the saved profile with one app-scoped write, then starts the wizard.
 * If the write fails the running profile is kept and the error stays visible.
 */
export function resetSetup(app: App): void {
  const { state } = app;
  try {
    clearProfile();
  } catch (error) {
    setMessage(state, "Reset failed; Start: retry");
    app.logError(error);
    return;
  }
  cancelStart(app);
  cancelReadout(app);
  state.place = null;
  state.candidate = null;
  state.preferences = storedPreferences(null);
  app.preferencesStored = false;
  discardDraft(app);
  state.settingsPage = undefined;
  state.setupStep = 0;
  state.scene = DEFAULT_SCENE;
  state.report = null;
  app.sceneFlow.reportUntil = 0;
  state.clockOffset = 0;
  state.clockUtc = false;
  state.simulated = false;
  forgetWeather(app);
  app.refresh.manualRetryAt = 0;
  // Also cancels any weather or location request still in flight.
  openLocation(app, false);
  syncAlert(app);
}
