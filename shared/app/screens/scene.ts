// SPDX-License-Identifier: GPL-2.0-or-later
// What accompanies the scene itself: its rear-screen summary, the written
// report and a weather warning.
import { SUMMARY_SCROLL } from "../../weather/report.ts";
import { APP_NAME } from "../../util/identity.ts";
import { hourLabel } from "../../weather/forecast.ts";
import { skyWords } from "../../weather/words.ts";
import { loadingElements, waitingElement } from "../../display/loading.ts";
import { BACK_MARGIN, hintElement, gestureElement, gestureTextWidth } from "../../display/hints.ts";
import { reportIdentity } from "../../display/weather.ts";
import { ROW_HEIGHT } from "../../display/panel.ts";
import { freshObservation } from "../../model/weather.ts";
import { MINUTE } from "../../util/time.ts";
import { temperature } from "../../model/units.ts";
import { SCENE_LABELS } from "../../scene/scenes.ts";
import { label, frontLines, readingOut, title } from "./parts.ts";
import type { Canvas } from "./parts.ts";
import type { AlertLabels, State } from "../state.ts";
import type { Place } from "../../model/place.ts";
import type { Hour, Observation } from "../../model/weather.ts";
import type { SceneProgress } from "../../scene/engine.ts";
import { weatherMissing } from "../state.ts";
import {
  CONNECTION_LABELS,
  connectionText,
  RECONNECT_HINT,
  RESTART_HINT,
  RESTART_HINT_AFTER_MS,
} from "../connection.ts";
import type { ConnectionProblem } from "../connection.ts";

const WARNINGS_UNAVAILABLE = "Warning updates unavailable";

/** How the age line names a connection problem while an older reading is still shown. */
const STALE_BECAUSE: Record<ConnectionProblem, string> = {
  wifi: "No Wi-Fi",
  joining: "Joining Wi-Fi",
  internet: "No internet",
};

/** The warning's text, which covers whichever screen is showing. */
export function alertScreen({ state, rear }: Canvas, alert: AlertLabels): void {
  rear("heading", "LOCAL WEATHER WARNING", 2);
  rear("event", alert.event, 19);
  rear("deadline", alert.expiry, 36);
  if (state.warningsUnavailable) rear("warning-status", WARNINGS_UNAVAILABLE, 49);
  rear("acknowledge", "Turn / press: acknowledge", 61);
}

/** The written report; the live scene's screen when there is none to show. */
export function reportScreen(canvas: Canvas, heading?: string, controls?: string, next = true, guided = false): void {
  const { state, elements, rear } = canvas;
  const report = state.report;
  if (!report) {
    sceneScreen(canvas);
    return;
  }
  const index = report.page;
  const page = report.pages[index];
  rear("heading", heading || page.heading, 2);
  // A steady weather header leaves the summary readable on black. The small
  // Start hint keeps page navigation visible without competing with the weather.
  elements.push(reportIdentity(page.icon, index === 0 ? "NOW" : "TODAY"));
  if (next) elements.push(guided ? gestureElement("start") : hintElement("start", 0));
  elements.push({
    ...label("report", page.summary, BACK_MARGIN, ROW_HEIGHT, "front"),
    width: (guided && next ? gestureTextWidth("start") : 72) - BACK_MARGIN,
    scroll_rate: SUMMARY_SCROLL.pixelsPerMinute,
    scroll_start_delay: SUMMARY_SCROLL.startDelayMs,
  });
  page.lines.forEach((line, i) => {
    rear("report-line-" + i, line, 15 + i * 10);
  });
  rear("controls", controls || (index === 0 ? "Start: today. Back: close" : "Start: close. Turn: forecast"), 68);
}

/** The live scene, or a forecast hour, with what the rear display says about it. */
export function sceneScreen(canvas: Canvas): void {
  const { state, now, rear } = canvas;
  const obs = freshObservation(state.obs, now) ? state.obs : null;
  const forecast = state.forecast;
  // A fresh reading that lacks a field the artwork needs cannot draw a scene.
  const incomplete = !!obs && state.currentWeather === null && !forecast;
  const canRetry = !forecast && weatherMissing(state, now);
  const shown = forecast || obs;
  if (state.place && shown && !incomplete) {
    weatherShown(canvas, state.place, shown, obs);
  } else {
    noWeatherScreen(canvas, incomplete, canRetry);
  }

  let controls = "Turn: forecast. Start: scene";
  if (canRetry) controls = state.weatherLoading ? "Waiting for an update" : "Start: retry now";
  rear("controls", controls, 55);
  // The report needs a current reading for its first page.
  const live = obs ? "Press: settings. 2x Start: report" : "Press: settings. Back: quit";
  rear("setup", forecast ? "Press / Back: live weather" : live, 66);
}

/**
 * What happens next while there is no weather to show: the scene retries by
 * itself, unless the bar is off Wi-Fi, which someone has to put right, or the
 * internet has stayed out of reach long enough that a restart is worth trying.
 */
function retryText(state: State, now: number, sceneName: string): string {
  if (state.connection === "wifi") return RECONNECT_HINT;
  if (state.connection === "internet" && now - state.connectionSince >= RESTART_HINT_AFTER_MS) return RESTART_HINT;
  return sceneName + ". Retries by itself.";
}

/**
 * A reading to draw the scene from: the place or forecast hour, its
 * temperature, and how the scene is doing.
 */
function weatherShown(canvas: Canvas, place: Place, shown: Hour | Observation, obs: Observation | null): void {
  const { state, now, elements, rear } = canvas;
  const forecast = state.forecast;
  const sceneName = SCENE_LABELS[state.scene];
  const progress = state.sceneProgress;
  if (state.revealing) elements.push(...loadingElements(state.readoutLabel || sceneName.toUpperCase(), progress.error));
  else if (readingOut(state, now)) elements.push(title(state.readoutLabel || sceneName.toUpperCase()));
  else if (!progress.ready) elements.push(...loadingElements("PAINTING", progress.error));

  const when = forecast
    ? "FORECAST " +
      hourLabel(forecast.start, state.clockOffset, {
        utc: state.clockUtc,
        date: true,
        clock: state.preferences.clock,
      })
    : place.name;
  rear("place", when, 2);
  // The live scene is drawn from the model and the station together, so its
  // words come from that merged reading; a forecast hour carries its own.
  const live = forecast ? null : state.currentWeather;
  const words = live ? skyWords(live, shown.description) : shown.description;
  rear("temperature", temperature(shown.tempC, state.preferences.units) + "  " + words, 15);
  rear("scene-name", state.warningsUnavailable ? WARNINGS_UNAVAILABLE : sceneName, 28);
  rear("age", sceneStatus(progress, state.revealing, forecast, obs, now, state.connection), 41);
}

/**
 * The line about the scene under the reading: how it is loading, or how
 * current the reading is, and why it is not newer when the connection is to
 * blame. A cover is up only while the scene changes.
 */
function sceneStatus(
  progress: SceneProgress,
  covered: boolean,
  forecast: Hour | null,
  obs: Observation | null,
  now: number,
  connection: ConnectionProblem | null,
): string {
  if (progress.error) return "Scene update failed; retrying";
  if (covered || !progress.settled) return "Painting your scene...";
  if (forecast) {
    return forecast.rainChance === null ? "Precip chance unavailable" : `Precip chance ${forecast.rainChance}%`;
  }
  if (!obs) return "";
  const minutes = Math.max(0, Math.floor((now - obs.at) / MINUTE));
  return connection ? `${STALE_BECAUSE[connection]}: weather ${minutes}m old` : `Local weather: ${minutes}m ago`;
}

/** No reading to draw a scene from: why, and what the controls can do about it. */
function noWeatherScreen(canvas: Canvas, incomplete: boolean, canRetry: boolean): void {
  const { state, now, elements, rear } = canvas;
  const sceneName = SCENE_LABELS[state.scene];
  if (readingOut(state, now)) {
    const text = state.readoutLabel || "NO FORECAST";
    if (state.weatherLoading) elements.push(...loadingElements(text));
    else elements.push(title(text));
  } else if (incomplete) {
    elements.push(title("DATA MISSING"));
  } else if (state.weatherLoading) {
    elements.push(...loadingElements("PEEKING OUTSIDE"));
  } else {
    const top = state.connection ? CONNECTION_LABELS[state.connection] : state.obs ? "OLD WEATHER" : "NO WEATHER";
    const bottom = canRetry ? "Start: retry" : "Turn: forecast";
    elements.push(...frontLines("weather-front", top, "weather-help", bottom));
  }
  let status = state.connection ? connectionText(state.connection) : state.message || "Weather unavailable";
  if (incomplete) status = "Scene weather incomplete";
  else if (state.weatherLoading) status = "Checking local weather...";
  rear("place", state.place?.name || APP_NAME, 2);
  rear("status", status, 15);
  if (state.weatherLoading) {
    rear("retry", "Elapsed", 28);
    elements.push(waitingElement(state.weatherStartedAt));
  } else {
    rear("retry", retryText(state, now, sceneName), 28);
  }
  if (state.warningsUnavailable) rear("warning-status", WARNINGS_UNAVAILABLE, 41);
}
