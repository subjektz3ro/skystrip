// SPDX-License-Identifier: GPL-2.0-or-later
// Turns the app state into display elements for the front (72x16) and rear
// (160x80) displays. Pure: no device, network or storage access.
import type { State } from "./state.ts";
import type { Element } from "../display/channel.ts";
import type { Canvas } from "./screens/parts.ts";
import { settingsItems, SETUP_FIELDS } from "./settings-menu.ts";
import { preferenceOptions } from "../model/preferences.ts";
import { TEXT_Z, background, readingOut, rearWriter } from "./screens/parts.ts";
import { SCREENS } from "./screens/index.ts";
import { countryChosen, searchReady } from "./screens/location.ts";
import { alertScreen } from "./screens/scene.ts";
import { unsavedSettings } from "./screens/settings.ts";
import { showsScene } from "./state.ts";
import { onWelcomeCard } from "./tutorial.ts";
import { BACK_MARGIN, hintElement } from "../display/hints.ts";

/**
 * Names a layout in which only text changes between wheel detents, or returns
 * "" when widgets may come and go. The painter relies on this to update text
 * in place instead of comparing every widget on the bar's small runtime.
 */
export function stableLayout(state: State, now: number): string {
  if (state.alert) return "";
  switch (state.mode) {
    case "scene":
      // The wheel's readout over a forecast hour. This is the hot path: every
      // detent redraws it, and only its texts change.
      return state.place && state.forecast && readingOut(state, now)
        ? "scene-readout" + (state.revealing ? "-loading" : "")
        : "";
    case "setup":
      return state.setupStep < SETUP_FIELDS.length ? "setup-field" : "setup-review";
    case "search":
      if (state.locating) return "search-loading";
      if (state.message) return "search-status" + (searchReady(state) ? "-ready" : "");
      return searchReady(state) ? "search-ready" : "search-characters";
    case "settings": {
      if (state.messageKind === "location-saved" || state.messageKind === "save-failed") return "";
      if (!state.settingEdit) {
        return (
          (state.settingsPage === "holidays" ? "holidays-browse" : "settings-browse") +
          (unsavedSettings(state) ? "-unsaved" : "")
        );
      }
      // A two-option preference has no separate "previous" row.
      const preference = settingsItems(state.settingsPage)[state.setting].preference;
      const binary = preference !== undefined && preferenceOptions(preference).length === 2;
      return "settings-edit-" + (binary ? "binary" : "many");
    }
    case "demo":
      return readingOut(state, now) ? "demo-readout" + (state.revealing ? "-loading" : "") : "";
    case "country":
      return countryChosen(state) ? "country" : "country-unchosen";
    case "results":
      return "results-" + Math.min(2, state.search.results.length);
    case "offer":
    case "location":
    case "about":
    case "reset":
      return state.mode;
    default:
      return "";
  }
}

/** Every element both displays should show for this state. */
export function frame(state: State, now: number): Element[] {
  const elements: Element[] = [background("back")];
  // The front stays uncovered only while the scene itself is playing.
  const tour = state.tour;
  const sceneVisible = showsScene(state) && state.sceneProgress.ready && !readingOut(state, now);
  if (!sceneVisible) elements.push(background("front"));
  const canvas: Canvas = { state, now, elements, rear: rearWriter(elements) };

  if (state.alert) {
    alertScreen(canvas, state.alert);
  } else {
    SCREENS[state.mode](canvas);
    // Status labels are not navigation. In the tutorial, show Back only in
    // the report-exit lesson and welcome card; the rear explains leaving early.
    const back =
      !["scene", "demo", "offer", "tutorial"].includes(state.mode) ||
      (tour && !tour.skip && (tour.step === 5 || onWelcomeCard(tour)));
    if (back) {
      elements.push(hintElement("back", 1));
      for (const element of elements) {
        if (element.type === "text" && element.display === "front" && element.y === 8 && element.x === 0) {
          element.x = BACK_MARGIN;
          element.width = (element.width ?? 72) - BACK_MARGIN;
        }
      }
    }
  }

  for (const element of elements) element.z_index ??= TEXT_Z;
  return elements;
}
