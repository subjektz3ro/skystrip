// SPDX-License-Identifier: GPL-2.0-or-later
// Input on the first-run screens: the welcome card and the setup wizard.
import { cyclePreference, SETUP_FIELDS } from "../settings-menu.ts";
import { activateLocation, openLocation } from "../location-flow.ts";
import type { App } from "../context.ts";
import { updateScene } from "../scene-flow.ts";
import { startTutorial } from "./tutorial.ts";
import { clearMessage, setMessage } from "../state.ts";
import { savePlace, savePreferences } from "../storage.ts";
import type { ModeHandler } from "./types.ts";

export const welcome: ModeHandler = {
  press(app, button) {
    if (button === "ok") openLocation(app, false);
    else if (button === "back") void app.quit().catch(app.logError);
  },
};

export const setup: ModeHandler = {
  turn(app, delta) {
    const { state } = app;
    const field = SETUP_FIELDS[state.setupStep];
    if (!state.draft || !field) return;
    state.draft = cyclePreference(state.draft, field.preference, delta);
    clearMessage(state);
  },
  press(app, button) {
    const { state } = app;
    const reviewing = state.setupStep >= SETUP_FIELDS.length;
    if (button === "back") {
      if (state.setupStep > 0) state.setupStep--;
      else state.mode = "confirm";
      clearMessage(state);
    } else if (!reviewing) {
      if (button !== "ok" && button !== "start") return;
      state.setupStep++;
      clearMessage(state);
    } else if ((button === "ok" || button === "start") && state.candidate && state.draft) {
      // Preferences first: if the place then fails to save, the next launch
      // still runs setup instead of skipping the unfinished choices.
      try {
        savePreferences(state.draft);
        savePlace(state.candidate);
      } catch (error) {
        setMessage(state, "Setup could not be saved", "save-failed");
        app.logError(error);
        return;
      }
      app.preferencesStored = true;
      state.preferences = state.draft;
      // Nothing is downloaded until the last question has been answered: the
      // wheel stays quick while it is asked.
      activateLocation(app, false);
      state.mode = "offer";
      state.offerNo = false;
    }
  },
};

/** Leaves the tutorial offer for the live scene, with the tutorial if the answer was yes. */
export function answerOffer(app: App, yes: boolean): void {
  const { state } = app;
  state.mode = "scene";
  if (yes) startTutorial(app);
  else updateScene(app, true);
  app.jobs.enqueue("weather");
}

/** The last step of first-run setup: whether to take the tutorial. Back means no. */
export const offer: ModeHandler = {
  // The direction picks the answer, so a quick or doubled turn cannot flip it.
  turn(app, delta) {
    app.state.offerNo = delta > 0;
  },
  press(app, button) {
    answerOffer(app, button !== "back" && !app.state.offerNo);
  },
};
