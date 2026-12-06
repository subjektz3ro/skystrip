// SPDX-License-Identifier: GPL-2.0-or-later
// Only the requested gesture advances a lesson. Live jobs and idle timers cannot.
import type { App } from "../context.ts";
import type { State } from "../state.ts";
import type { ModeHandler } from "./types.ts";
import { backToLive, cancelReadout, cancelStart, forgetScene, startPress, updateScene } from "../scene-flow.ts";
import { onWelcomeCard, TUTORIAL_WATCH_MS, TUTORIAL_REPORT } from "../tutorial.ts";
import type { Tutorial } from "../tutorial.ts";
import { discardDraft } from "../settings-flow.ts";

export function startTutorial(app: App): void {
  const { state } = app;
  cancelStart(app);
  cancelReadout(app);
  discardDraft(app);
  state.forecast = null;
  state.report = null;
  state.mode = "tutorial";
  state.tour = { step: 0, hour: 0, skip: false, skipYes: false, until: null };
  forgetScene(app);
  updateScene(app, true);
}

export function tutorialSettled(state: State): void {
  const tour = state.tour;
  if (tour && tour.until === null && state.sceneProgress.settled) {
    tour.until = Date.now() + TUTORIAL_WATCH_MS;
  }
}

/** End the viewing pause, never the lesson itself. Warnings get the time back. */
export function tutorialTick(state: State, now: number, pending: boolean): boolean {
  const tour = state.tour;
  if (!tour?.until) return false;
  if (state.alert || tour.skip || pending) tour.until = now + TUTORIAL_WATCH_MS;
  if (now < tour.until) return false;
  tour.until = 0;
  return true;
}

function finish(app: App): void {
  discardDraft(app);
  app.state.tour = null;
  forgetScene(app);
  backToLive(app);
}

function showResult(app: App, tour: Tutorial): void {
  tour.until = null;
  updateScene(app, true);
}

function advance(app: App, tour: Tutorial): void {
  const { state } = app;
  tour.step++;
  if (tour.step < 4) {
    showResult(app, tour);
  } else if (tour.step < 6) {
    const pages = TUTORIAL_REPORT;
    state.report = { pages, page: tour.step - 4 };
    app.sceneFlow.reportUntil = Infinity;
  } else {
    // Closing the report shows demo now again before the welcome card.
    state.report = null;
    state.revealing = true;
    showResult(app, tour);
  }
  app.redraw();
}

function singlePress(app: App): void {
  if (app.stopped || app.state.tour?.step !== 2) return;
  advance(app, app.state.tour);
}

function doublePress(app: App): void {
  if (app.state.tour?.step === 3) advance(app, app.state.tour);
}

export const tutorial: ModeHandler = {
  turn(app, delta) {
    cancelStart(app);
    const tour = app.state.tour;
    if (!tour) return;
    if (tour.skip) {
      tour.skipYes = delta > 0;
    } else if (tour.step === 0 && tour.until === 0 && delta) {
      // One sample per gesture: a doubled detent must not skip the rain.
      const hour = Math.max(0, tour.hour + (delta > 0 ? 1 : -1));
      if (hour === tour.hour) return;
      tour.hour = hour;
      if (hour === 3) tour.step = 1;
      showResult(app, tour);
    }
  },
  press(app, button) {
    const tour = app.state.tour;
    if (!tour) return;
    if (tour.skip) {
      if (button !== "back" && tour.skipYes) finish(app);
      else tour.skip = false;
    } else if (onWelcomeCard(tour)) {
      // The wheel or Back goes to live weather. Until the card is up, the
      // closed report's result behaves like any other viewing pause.
      if (button !== "start") finish(app);
    } else if (button === "back") {
      if (tour.step === 5) {
        advance(app, tour);
      } else {
        tour.skip = true;
        tour.skipYes = false;
      }
    } else if (tour.until === 0) {
      if (button === "ok" && tour.step === 1) {
        tour.hour = 0;
        advance(app, tour);
      } else if (button === "start") {
        if (tour.step === 2 || tour.step === 3) startPress(app, singlePress, doublePress);
        else if (tour.step === 4) advance(app, tour);
      }
    }
  },
};
