// SPDX-License-Identifier: GPL-2.0-or-later
// Instructions cover the front; each result gets a clear view before the next prompt.
import { APP_NAME } from "../../util/identity.ts";
import { loadingElements } from "../../display/loading.ts";
import { hourLabel } from "../../weather/forecast.ts";
import { onWelcomeCard, TUTORIAL_DAY, TUTORIAL_STEPS } from "../tutorial.ts";
import { CURSOR_INK, frontLines } from "./parts.ts";
import type { Canvas, FrontHints } from "./parts.ts";
import { reportScreen } from "./scene.ts";

export function tutorialScreen(canvas: Canvas): void {
  const { state, elements, rear } = canvas;
  const tour = state.tour;
  if (!tour) return;
  const step = TUTORIAL_STEPS[tour.step];
  const lessons = TUTORIAL_STEPS.length;
  // The closed report's result still belongs to the last lesson.
  let heading = `TUTORIAL ${Math.min(tour.step + 1, lessons)}/${lessons} - DEMO`;
  let top =
    tour.step === 0 ? "TURN WHEEL" : tour.step === 2 ? "PRESS ONCE" : tour.step === 3 ? "PRESS TWICE" : "PRESS WHEEL";
  let bottom: string = step?.[0] || APP_NAME.toUpperCase();
  let detail: string;
  let instruction: string = step?.[1] || "Press wheel: see live weather";
  let back = "Back: exit tutorial";
  let hints: FrontHints = {};
  if (tour.skip) {
    heading = top = "EXIT TUTORIAL?";
    bottom = tour.skipYes ? "YES" : "NO";
    detail = tour.skipYes ? "> Yes      No" : "  Yes    > No";
    instruction = "Turn: choose. Press: confirm";
    back = "Back: continue";
    hints = { gesture: "both" };
  } else if (onWelcomeCard(tour)) {
    heading = "TUTORIAL COMPLETE";
    top = "WELCOME TO";
    detail = state.currentWeather ? "Your weather is ready" : "Weather loading / retrying";
    back = "Back: live weather";
    hints = { gesture: "press" };
  } else if (tour.step === 4 || tour.step === 5) {
    reportScreen(canvas, heading, instruction, tour.step === 4, true);
    return;
  } else {
    hints.gesture = tour.step === 0 ? "turn" : tour.step === 3 ? "twice" : tour.step === 2 ? "start" : "press";
    const [hour, description] = TUTORIAL_DAY[tour.hour];
    if (tour.step === 0) bottom = `FORECAST ${TUTORIAL_DAY[tour.hour + 1][0] - TUTORIAL_DAY[0][0]} HOURS FROM NOW`;
    detail = hourLabel(Date.UTC(2026, 6, 15, hour), 0, { clock: state.preferences.clock }) + " - " + description;
    if (tour.until !== 0) instruction = tour.until === null ? "Painting your scene..." : "Watch the scene";
  }
  if (tour.skip || tour.until === 0) {
    const lines = frontLines("lesson-action", top, "lesson-caption", bottom, hints);
    const action = lines[0];
    if (step && !tour.skip && action.type === "text") action.color = CURSOR_INK;
    elements.push(...lines);
  } else if (tour.until === null && !state.sceneProgress.ready) {
    elements.push(...loadingElements("PAINTING", state.sceneProgress.error));
  }
  rear("heading", heading, 2);
  rear("detail", detail, 20);
  rear("instruction", instruction, 54);
  rear("back", back, 68);
}
