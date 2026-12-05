// SPDX-License-Identifier: GPL-2.0-or-later
// A predictable practice day, independent of the saved place and live weather.
import type { ReportPage } from "../weather/report.ts";

export interface Tutorial {
  step: number;
  hour: number;
  skip: boolean;
  skipYes: boolean;
  /** Null while loading, a deadline while watching, or zero while awaiting input. */
  until: number | null;
}

/** Time to see the result, counted from the scene's accepted draw. */
export const TUTORIAL_WATCH_MS = 2200;

/** The package check and tutorial tests pin this bank and all ten sections. */
export const TUTORIAL_PATH = "appmeta/ui/tutorial.anim";

/**
 * Settings is not a lesson. The wheel press moves practice on, so a card about
 * the Settings press would have to open Settings, say one thing and do
 * another, or ignore the wheel. Live weather's rear names it instead.
 */
export const TUTORIAL_STEPS = [
  ["", "Turn forward: later weather"],
  ["RETURN TO LIVE WEATHER", "Press wheel: return to live weather"],
  ["NEXT SCENE", "Press Start/Pause once"],
  ["READ REPORT", "Press Start/Pause twice quickly"],
  ["", "Press Start/Pause: next page"],
  ["", "Press Back: close report"],
] as const;

/** Whether the welcome card is up: every lesson is done and its last result has been seen. */
export function onWelcomeCard(tour: Tutorial): boolean {
  return tour.step === TUTORIAL_STEPS.length && tour.until === 0;
}

/** Local hour and description, in the bank's first four section slots. */
export const TUTORIAL_DAY = [
  [10, "Sunny morning"],
  [14, "Cloudy afternoon"],
  [17, "Evening rain"],
  [21, "Moonlit night"],
] as const;

/** Fixed practice pages describe the same sample day and cannot age or expose live data. */
export const TUTORIAL_REPORT: ReportPage[] = [0, 1].map((page) => {
  const lines = TUTORIAL_DAY.slice(page, page ? 4 : 1).map((sample) => sample[1]);
  return { icon: page ? "rain" : "clear", heading: "DEMO", lines, summary: "DEMO: " + lines.join(". ") + "." };
});
