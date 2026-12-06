// SPDX-License-Identifier: GPL-2.0-or-later
// Screens for first-run setup: the welcome card and the wizard.
import { APP_NAME } from "../../util/identity.ts";
import { preferenceLabel, SETUP_FIELDS } from "../settings-menu.ts";
import { RECOMMENDED_INK } from "../../model/preferences.ts";
import { frontLines, SETUP_PLACE_STEPS, setupHeading } from "./parts.ts";
import type { Canvas } from "./parts.ts";

export function welcomeScreen({ elements, rear }: Canvas): void {
  elements.push(...frontLines("welcome-front", "PRESS WHEEL", "welcome-action", "TO SET UP", { gesture: "press" }));
  rear("heading", APP_NAME, 2);
  rear("welcome", "Press the scroll wheel", 20);
  rear("setup", "Location, units, clock, text", 33);
  rear("hint", "Wheel opens settings in use", 51);
  rear("back", "Back: exit", 68);
}

/** The last step of first-run setup: whether to take the tutorial. */
export function offerScreen({ state, elements, rear }: Canvas): void {
  elements.push(
    ...frontLines("offer-front", "SHOW TUTORIAL?", "offer-value", state.offerNo ? "No" : "Yes", { gesture: "both" }),
  );
  rear("heading", "TUTORIAL", 2);
  rear("offer", "Turn: yes or no. Press: choose", 20);
  rear("back", "Back: no", 33);
}

export function setupScreen({ state, elements, rear }: Canvas): void {
  const draft = state.draft || state.preferences;
  const field = SETUP_FIELDS[state.setupStep];
  if (!field) {
    const top = state.message ? "NOT SAVED" : "PRESS TO SAVE";
    elements.push(...frontLines("setup-front", top, "setup-value", "Back: review", { gesture: "press" }));
    rear("heading", "READY TO START", 2);
    rear("place", state.candidate?.name || "", 15);
    rear("units", "Temperature: " + preferenceLabel(draft, "units"), 28);
    rear("clock", "Clock: " + preferenceLabel(draft, "clock"), 39);
    rear("colour", "Text color: " + preferenceLabel(draft, "ink"), 50);
    rear("save", state.message || "Press wheel: save and start", 61);
    rear("back", "Back: review preferences", 72);
    return;
  }
  const value = preferenceLabel(draft, field.preference);
  const isInk = field.preference === "ink";
  const recommended = isInk && draft.ink === RECOMMENDED_INK;
  elements.push(
    ...frontLines("setup-front", field.short, "setup-value", value + (recommended ? " (rec)" : ""), {
      gesture: "both",
    }),
  );
  rear("heading", setupHeading(SETUP_PLACE_STEPS + 1 + state.setupStep, field.label), 2);
  rear("selected", "> " + value, 20);
  rear("meaning", field.meaning, 33);
  rear("advice", isInk ? "Recommended: " + preferenceLabel({ ...draft, ink: RECOMMENDED_INK }, "ink") : " ", 47);
  rear("next", "Turn: value. Press: next", 59);
  rear("back", "Back: previous. Not saved yet", 71);
}
