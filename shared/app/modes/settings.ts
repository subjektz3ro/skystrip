// SPDX-License-Identifier: GPL-2.0-or-later
// Input on the Settings menu, its Holidays page, About and Reset.
// Edits change a draft; Start saves every change with one write.
import { samePreferences } from "../../model/preferences.ts";
import { mod } from "../../util/math.ts";
import { cyclePreference, MAIN_SETTINGS, settingsItems } from "../settings-menu.ts";
import { ABOUT_PAGES } from "../about.ts";
import type { App } from "../context.ts";
import { enterDemo } from "../demo-flow.ts";
import { startTutorial } from "./tutorial.ts";
import { openLocation } from "../location-flow.ts";
import { closeSettings, resetSetup } from "../settings-flow.ts";
import { clearMessage, setMessage } from "../state.ts";
import { savePreferences } from "../storage.ts";
import type { ModeHandler } from "./types.ts";

function stopEditing(app: App): void {
  app.state.settingEdit = false;
  app.editOriginal = null;
  clearMessage(app.state);
}

function back(app: App): void {
  const { state } = app;
  if (state.settingEdit) {
    state.draft = app.editOriginal;
    stopEditing(app);
  } else if (state.settingsPage === "holidays") {
    state.settingsPage = undefined;
    state.setting = MAIN_SETTINGS.findIndex((item) => item.action === "holidays");
    clearMessage(state);
  } else {
    closeSettings(app);
  }
}

function save(app: App): void {
  const { state } = app;
  const draft = state.draft;
  if (!draft) return;
  if (!samePreferences(state.preferences, draft)) {
    try {
      savePreferences(draft);
    } catch (error) {
      app.logError(error);
      setMessage(state, "Settings could not be saved", "save-failed");
      return;
    }
    app.preferencesStored = true;
    state.preferences = draft;
  }
  closeSettings(app);
}

function select(app: App): void {
  const { state } = app;
  const item = settingsItems(state.settingsPage)[state.setting];
  if (state.settingEdit) {
    stopEditing(app);
  } else if (item.preference !== undefined && state.draft) {
    app.editOriginal = { ...state.draft };
    state.settingEdit = true;
    clearMessage(state);
  } else if (item.action === "holidays") {
    state.settingsPage = "holidays";
    state.setting = 0;
    clearMessage(state);
  } else if (item.action === "location") {
    openLocation(app, true);
  } else if (item.action === "demo") {
    enterDemo(app);
  } else if (item.action === "tutorial") {
    // Unsaved edits are dropped, as Back drops them.
    startTutorial(app);
  } else if (item.action === "reset") {
    state.mode = "reset";
    clearMessage(state);
  } else {
    state.mode = "about";
    state.about = 0;
  }
}

export const settings = {
  turn(app, delta) {
    const { state } = app;
    const items = settingsItems(state.settingsPage);
    const preference = items[state.setting].preference;
    if (state.settingEdit && state.draft && preference !== undefined) {
      state.draft = cyclePreference(state.draft, preference, delta);
    } else {
      state.setting = mod(state.setting + delta, items.length);
    }
    clearMessage(state);
  },
  press(app, button) {
    if (button === "back") back(app);
    else if (button === "start") save(app);
    else if (button === "ok") select(app);
  },
} satisfies ModeHandler;

export const about: ModeHandler = {
  turn(app, delta) {
    app.state.about = mod(app.state.about + delta, ABOUT_PAGES.length);
  },
  press(app) {
    app.state.mode = "settings";
  },
};

export const reset: ModeHandler = {
  press(app, button) {
    if (button === "back") {
      app.state.mode = "settings";
      clearMessage(app.state);
    } else if (button === "ok" || button === "start") {
      resetSetup(app);
    }
  },
};
