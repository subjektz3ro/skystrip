// SPDX-License-Identifier: GPL-2.0-or-later
// The live scene, the wheel's forecast preview and the written report.
import { MINUTE } from "../util/time.ts";
import { demoInput, DEMO_PRESETS } from "../scene/demo.ts";
import { availableHours, hourLabel, moveHour } from "../weather/forecast.ts";
import { sceneSettings } from "../model/preferences.ts";
import { liveScene } from "../weather/current.ts";
import { nextScene, SCENE_LABELS } from "../scene/scenes.ts";
import { environmentAt } from "../sky/environment.ts";
import { reportDuration, reportPages } from "../weather/report.ts";
import { guarded } from "./context.ts";
import type { App } from "./context.ts";
import { clockAt, liveOffset } from "./local-clock.ts";
import { saveScene } from "./storage.ts";
import type { SceneInput, SceneWeather } from "../model/scene.ts";
import { TUTORIAL_PATH } from "./tutorial.ts";
import type { Asset } from "../scene/catalog.ts";

/** The wheel must rest this long before the scene behind the readout changes. */
export const SCRUB_REST_MS = 450;
/** An untouched forecast preview returns to live weather after this long. */
export const SCRUB_IDLE_MS = 45_000;
/** A second Start press within this window opens the report instead of changing scene. */
export const DOUBLE_PRESS_MS = 450;
const SEED_PERIOD_MS = 10 * MINUTE;
const SCENE_REFRESH_MS = MINUTE;
const NO_FORECAST_MS = 1800;
/** How long after rain stops a rainbow may still show. */
const RAINBOW_MS = 20 * MINUTE;
const SCENE_NAME_MS = 400;

/**
 * Chooses what the scene should show and hands it to the engine. Cheap to
 * call often: an unchanged scene is re-sent at most once a minute, which is
 * how the sun and moon keep moving between weather polls. Returns whether a
 * scene was requested.
 */
export function updateScene(app: App, replace = false): boolean {
  const { state, live } = app;
  if (app.sceneFlow.readoutTimer !== null) return false;
  const now = Date.now();
  state.currentWeather = liveScene(live?.model || null, live?.station || null, now);
  if (state.mode === "tutorial" && state.tour) {
    const tour = state.tour;
    const section = String((tour.step < 3 ? tour.hour : 4) + (state.preferences.clock === "24" ? 5 : 0));
    const key = "tutorial" + section + tour.step;
    // A live download cannot replace or restart the practice scene.
    if ((tour.step >= 4 && tour.step !== 6) || (key === app.sceneFlow.renderedKey && !state.sceneProgress.error)) {
      return false;
    }
    return sendScene(app, key, false, now, () => ({ path: TUTORIAL_PATH, section }));
  }
  if (state.mode === "demo") return requestDemo(app, replace, now);
  // Menus cover the scene; astronomy and selection wait until it is visible.
  if (state.mode !== "scene" && state.mode !== "report") return false;
  dropLapsedPreview(app, now);
  const weather = state.forecast?.scene ? { ...state.forecast.scene } : state.currentWeather;
  const place = state.place;
  if (!weather || !place || !live) {
    withdrawScene(app);
    return false;
  }
  // Warnings describe the present; a future hour never inherits one.
  weather.severe = !state.forecast && app.alerts.current !== null;
  const at = state.forecast?.start || now;
  const local = clockAt(app, at);
  state.clockOffset = state.forecast ? local.offset : liveOffset(app, live, now);
  state.clockUtc = !!state.forecast && local.utc;
  const request = {
    scene: state.scene,
    latitude: place.lat,
    weather,
    dayMeanC: dayMean(app, weather.temp_c),
    foliage: live.foliage,
    frozen: live.frozen,
    settings: sceneSettings(state.preferences),
    preview: !!state.forecast,
    afterRain: afterRain(app, weather, now),
    country: place.country,
  };
  // Everything that picks artwork, so an unchanged scene is not requested again.
  const key = (state.forecast?.start || "live") + JSON.stringify(request);
  return sendScene(app, key, replace, now, () => ({
    ...request,
    seed: Math.floor((now - app.launched) / SEED_PERIOD_MS),
    environment: environmentAt(at, place.lat, place.lon, state.clockOffset),
  }));
}

/** Shows the selected demo preset in the selected scene. */
function requestDemo(app: App, replace: boolean, now: number): boolean {
  const { state } = app;
  return sendScene(app, `demo${state.demo}${state.scene}`, replace, now, () =>
    demoInput(DEMO_PRESETS[state.demo], state.scene, sceneSettings(state.preferences)),
  );
}

/**
 * Hands the scene to the engine unless the same one, by `key`, was sent in
 * the last minute. `input` is built only when it is sent.
 */
function sendScene(app: App, key: string, replace: boolean, now: number, input: () => SceneInput | Asset): boolean {
  const { sceneFlow } = app;
  if (!replace && key === sceneFlow.renderedKey && now - sceneFlow.renderedAt < SCENE_REFRESH_MS) return false;
  app.engine.request(input());
  sceneFlow.renderedKey = key;
  sceneFlow.renderedAt = now;
  return true;
}

/** Lets go of a previewed hour that has left the forecast window. */
function dropLapsedPreview(app: App, now: number): void {
  const { state } = app;
  if (!state.forecast) return;
  const start = state.forecast.start;
  state.forecast = availableHours(state.hours, state.forecastAt, now).find((hour) => hour.start === start) || null;
  if (!state.forecast) app.redraw();
}

/** Takes the scene off the bar when there is nothing to draw. */
function withdrawScene(app: App): void {
  if (!app.sceneFlow.renderedKey && !app.state.sceneProgress.ready) return;
  app.sceneFlow.renderedKey = "";
  app.engine.invalidate();
}

/** Whether a rainbow may show: rain has only just stopped. A forecast never gets one. */
function afterRain(app: App, weather: SceneWeather, now: number): boolean {
  const { state, sceneFlow } = app;
  const wet = weather.rain || weather.thunder;
  if (wet && !state.forecast) sceneFlow.lastRain = now;
  return !state.forecast && !wet && !weather.snow && now - sceneFlow.lastRain < RAINBOW_MS;
}

/**
 * The average temperature across the forecast hours, in whole degrees, or
 * `fallback` without a forecast. Seasons are judged on this, not on the
 * temperature of the moment, so they do not change between noon and night.
 */
function dayMean(app: App, fallback: number): number {
  const hours = app.state.hours;
  if (!hours.length) return Math.round(fallback);
  let total = 0;
  for (const hour of hours) total += hour.tempC;
  return Math.round(total / hours.length);
}

/** Forgets the scene on the bar so the next update starts from nothing. */
export function forgetScene(app: App): void {
  app.sceneFlow.renderedKey = "";
  app.engine.invalidate();
}

export function cancelStart(app: App): void {
  if (app.sceneFlow.startTimer !== null) clearTimeout(app.sceneFlow.startTimer);
  app.sceneFlow.startTimer = null;
}

export function cancelReadout(app: App): void {
  if (app.sceneFlow.readoutTimer !== null) clearTimeout(app.sceneFlow.readoutTimer);
  app.sceneFlow.readoutTimer = null;
  app.state.readoutUntil = 0;
  app.state.readoutLabel = "";
  endReveal(app);
}

/** Stops holding the readout over the scene. */
export function endReveal(app: App): void {
  app.state.revealing = false;
}

export function backToLive(app: App): void {
  cancelStart(app);
  cancelReadout(app);
  app.state.forecast = null;
  app.state.mode = "scene";
  app.state.report = null;
  // Choosing the scene takes about a second on the bar, so the cover goes out
  // first: this callback is queued behind the painter's, which sends it.
  // Without weather there is no scene to cover, only the loading screen.
  const { state } = app;
  state.revealing = !!(app.live && state.place && state.currentWeather);
  app.redraw();
  void Promise.resolve().then(() =>
    guarded(app, () => {
      if (app.stopped) return;
      if (app.state.mode === "scene") revealScene(app);
      else endReveal(app);
      app.redraw();
    }),
  );
}

/**
 * Changes the scene behind the readout, and removes the readout only once
 * the new scene is on the bar. Uncovering first would flash the old scene.
 */
function revealScene(app: App): void {
  const { state } = app;
  state.revealing = true;
  let requested = false;
  try {
    requested = updateScene(app, true);
  } finally {
    // A slow draw stays covered until it finishes. An arbitrary timeout can
    // expose half of the old scene and half of the new one.
    if (!requested) endReveal(app);
    if (state.revealing) app.engine.pause(false);
    else app.redraw();
  }
}

/** Shows `text` over the scene, then reveals the updated scene after `delay`. */
export function readout(app: App, text: string, delay = SCRUB_REST_MS): void {
  cancelReadout(app);
  app.state.readoutLabel = text;
  app.state.readoutUntil = Date.now() + delay;
  app.sceneFlow.readoutTimer = setTimeout(() => {
    guarded(app, () => {
      app.sceneFlow.readoutTimer = null;
      app.state.readoutUntil = 0;
      if (!app.stopped) revealScene(app);
    });
  }, delay);
  app.redraw();
}

/** Moves the forecast preview by wheel detents; no request or flash write. */
export function scrub(app: App, delta: number): void {
  const { state } = app;
  cancelStart(app);
  state.mode = "scene";
  state.report = null;
  app.sceneFlow.lastTouched = Date.now();
  const hours = availableHours(state.hours, state.forecastAt, app.sceneFlow.lastTouched);
  if (!hours.length) {
    state.forecast = null;
    // Before the first download there is nothing to preview yet, which is not
    // the same as none at all.
    readout(app, state.weatherLoading ? "LOADING" : "NO FORECAST", NO_FORECAST_MS);
    return;
  }
  state.forecast = moveHour(hours, state.forecast?.start || null, delta);
  if (!state.forecast || !app.live || !state.place) {
    readout(app, "LIVE");
    return;
  }
  const local = clockAt(app, state.forecast.start);
  state.clockOffset = local.offset;
  state.clockUtc = local.utc;
  readout(app, hourLabel(state.forecast.start, local.offset, { utc: local.utc, clock: state.preferences.clock }));
}

function openReport(app: App): void {
  const { state } = app;
  cancelStart(app);
  cancelReadout(app);
  state.forecast = null;
  state.mode = "report";
  updateScene(app, true);
  const now = Date.now();
  const pages = reportPages({
    obs: state.obs,
    weather: state.currentWeather,
    hours: state.hours,
    fetchedAt: state.forecastAt,
    now,
    localTime: (at: number) => clockAt(app, at),
    preferences: state.preferences,
  });
  state.report = { pages, page: 0 };
  app.sceneFlow.reportUntil = now + reportDuration(pages[0]);
  app.redraw();
}

/** Moves to the next scene and names it on the front while it loads. */
export function showNextScene(app: App): void {
  app.state.scene = nextScene(app.state.scene);
  app.sceneFlow.lastTouched = Date.now();
  readout(app, SCENE_LABELS[app.state.scene].toUpperCase(), SCENE_NAME_MS);
}

function changeScene(app: App): void {
  const { state } = app;
  if (app.stopped || state.mode !== "scene") return;
  showNextScene(app);
  try {
    saveScene(state.scene);
  } catch (error) {
    // The scene still changes for this session; only remembering it failed.
    app.logError(error);
  }
}

/** One Start press changes the scene; a second within the window opens the report. */
export function startPress(app: App, single = changeScene, double = openReport): void {
  if (app.sceneFlow.startTimer !== null) {
    cancelStart(app);
    double(app);
    return;
  }
  app.sceneFlow.startTimer = setTimeout(() => {
    guarded(app, () => {
      app.sceneFlow.startTimer = null;
      single(app);
    });
  }, DOUBLE_PRESS_MS);
}

export function nextReportPage(app: App): void {
  const report = app.state.report;
  if (!report || report.page + 1 >= report.pages.length) {
    backToLive(app);
    return;
  }
  report.page++;
  app.sceneFlow.reportUntil = Date.now() + reportDuration(report.pages[report.page]);
  app.redraw();
}
