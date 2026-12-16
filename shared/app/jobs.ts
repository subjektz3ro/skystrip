// SPDX-License-Identifier: GPL-2.0-or-later
// The network jobs: location lookups, the weather poll and the warnings poll.
// Each checks `valid()` before touching state, because the user may have
// cancelled or moved on while the request was in flight.
import { discoverLocation } from "../location/automatic.ts";
import { countryCodeAt } from "../location/names.ts";
import { locateZip, SearchError, searchProblemText } from "../location/search.ts";
import { fetchAlerts } from "../alerts/fetch.ts";
import { timedOut } from "../weather/client.ts";
import { MINUTE } from "../util/time.ts";
import type { Place } from "../model/place.ts";
import type { App, Job } from "./context.ts";
import type { StillValid } from "./job-queue.ts";
import { updateScene } from "./scene-flow.ts";
import { clearMessage, setMessage } from "./state.ts";
import type { MessageKind } from "./state.ts";
import { syncAlert } from "./warnings.ts";
import { shownMessage } from "../util/errors.ts";
import { connectionProblem, connectionText } from "./connection.ts";
import type { ConnectionProblem } from "./connection.ts";
import type { BarWifi } from "../display/wifi.ts";

const WEATHER_INTERVAL_MIN = 15;
const MAX_WEATHER_FAILURES = 5;
const ALERT_INTERVAL_MS = 3 * MINUTE;
const MAX_ALERT_FAILURES = 4;
const MANUAL_RETRY_MS = 5000;
/**
 * What the display says when a ZIP lookup or automatic location fails for a
 * reason it cannot name, the connection being fine.
 */
const LOCATION_UNAVAILABLE = "Location unavailable; try again";

/** The message kind a location screen reads to put the connection problem on its front. */
const CONNECTION_KINDS: Record<ConnectionProblem, MessageKind> = {
  wifi: "no-wifi",
  joining: "joining-wifi",
  internet: "no-internet",
};
/**
 * How often a joining bar is asked whether it is on yet. Joining takes the
 * firmware some seconds at startup and after a short drop; a bar still at it
 * after a minute is asked once a minute, like one that is off Wi-Fi.
 */
const JOINING_CHECK_MS = 5000;

function searchMessageKind(error: unknown): MessageKind {
  if (!(error instanceof SearchError)) return "search-failed";
  const problem = error.problem;
  return problem === "no-matches" || problem === "query-short" || problem === "query-long" ? problem : "search-failed";
}

async function search(app: App, valid: StillValid): Promise<void> {
  const { state } = app;
  try {
    const results = await app.locations.search(state.search.query, countryCodeAt(state.search.country));
    if (!valid()) return;
    state.search.results = results;
    state.search.selection = 0;
    state.mode = "results";
    clearMessage(state);
  } catch (error) {
    if (!valid()) return;
    app.logError(error);
    const problem = await connectionProblem(app, error);
    if (!valid()) return;
    if (problem) setMessage(state, connectionText(problem), CONNECTION_KINDS[problem]);
    else setMessage(state, shownMessage(error, searchProblemText("unavailable")), searchMessageKind(error));
  } finally {
    if (valid()) state.locating = false;
  }
}

/** Finds a candidate place, by ZIP or automatically, and asks the user to confirm it. */
async function locate(app: App, valid: StillValid, automatic: boolean): Promise<void> {
  const { state } = app;
  const zip = state.zip;
  try {
    const found = automatic ? await discoverLocation() : null;
    const place = found ? found.place : await locateZip(zip, app.locations);
    if (!valid()) return;
    state.candidate = place;
    state.simulated = found?.simulated ?? false;
    state.mode = "confirm";
    clearMessage(state);
  } catch (error) {
    if (!valid()) return;
    app.logError(error);
    const problem = await connectionProblem(app, error);
    if (!valid()) return;
    if (problem) setMessage(state, connectionText(problem), CONNECTION_KINDS[problem]);
    else setMessage(state, shownMessage(error, LOCATION_UNAVAILABLE));
  } finally {
    if (valid()) state.locating = false;
  }
}

/** After a poll: the normal interval on success, a growing backoff on failure. */
function scheduleAlerts(app: App, failed: boolean): void {
  const { refresh } = app;
  app.state.warningsUnavailable = failed;
  refresh.alertFailures = failed ? Math.min(refresh.alertFailures + 1, MAX_ALERT_FAILURES) : 0;
  refresh.nextAlerts = Date.now() + ALERT_INTERVAL_MS * Math.pow(2, refresh.alertFailures);
}

/**
 * After a poll: 15 minutes on success; 1, 2, 4, 8 and then 15 minutes after
 * consecutive failures.
 */
function scheduleWeather(app: App, failed: boolean): void {
  const { refresh } = app;
  app.state.weatherLoading = false;
  refresh.weatherFailures = failed ? Math.min(refresh.weatherFailures + 1, MAX_WEATHER_FAILURES) : 0;
  const backoff = Math.min(WEATHER_INTERVAL_MIN, Math.pow(2, refresh.weatherFailures - 1));
  refresh.nextWeather = Date.now() + (failed ? backoff : WEATHER_INTERVAL_MIN) * MINUTE;
}

/**
 * Records that the connection kept a poll from its service. Off Wi-Fi, polls
 * wait and the bar is asked again in a minute; while it is joining, every few
 * seconds for the first minute.
 */
function connectionLost(app: App, problem: ConnectionProblem): void {
  const { state, refresh } = app;
  const now = Date.now();
  if (state.connection !== problem) state.connectionSince = now;
  state.connection = problem;
  refresh.offWifi = problem !== "internet";
  if (problem === "joining") {
    if (!refresh.joiningSince) refresh.joiningSince = now;
    refresh.nextWifiCheck = now + (now - refresh.joiningSince < MINUTE ? JOINING_CHECK_MS : MINUTE);
  } else {
    refresh.joiningSince = 0;
    if (refresh.offWifi) refresh.nextWifiCheck = now + MINUTE;
  }
}

/** Records that a poll got through, or failed for a reason of the service's own. */
function connectionFine(app: App): void {
  app.state.connection = null;
  app.state.connectionSince = 0;
  app.refresh.offWifi = false;
  app.refresh.joiningSince = 0;
}

/**
 * Polls again at once. Until the weather poll reports, the scene goes on
 * naming the problem, rather than flashing NO WEATHER between the two.
 */
function resumePolling(app: App): void {
  const { refresh } = app;
  refresh.offWifi = false;
  refresh.joiningSince = 0;
  refresh.nextWeather = Date.now();
  refresh.nextAlerts = Date.now();
}

async function alerts(app: App, valid: StillValid, place: Place): Promise<void> {
  let failed = false;
  try {
    const candidates = await fetchAlerts(place, valid);
    if (valid()) {
      app.alerts.commit(candidates, Date.now());
      // A poll got through: the weather can be fetched now, not at its next retry.
      if (app.state.connection) resumePolling(app);
    }
  } catch (error) {
    failed = true;
    if (valid()) {
      app.logError(error);
      // Warnings are polled more often than the weather, so a lost connection
      // shows sooner. A failure of the warnings service itself says nothing
      // about the weather.
      const problem = await connectionProblem(app, error);
      if (valid() && problem) connectionLost(app, problem);
    }
  }
  if (!valid()) return;
  // A failed poll keeps the last known alerts; each still expires at its own
  // deadline through the one-second tick.
  scheduleAlerts(app, failed);
  syncAlert(app);
  updateScene(app);
}

async function weather(app: App, valid: StillValid, place: Place): Promise<void> {
  const { state, refresh } = app;
  let failed = false;
  state.weatherLoading = true;
  state.weatherStartedAt = Date.now();
  refresh.manualRetryAt = Date.now() + MANUAL_RETRY_MS;
  app.redraw();
  try {
    const snapshot = await app.weatherClient.fetch(place, app.live?.station, valid);
    if (valid()) {
      app.live = snapshot;
      refresh.foliagePending = true;
      state.obs = snapshot.model.current;
      state.hours = snapshot.model.hours;
      state.forecastAt = Date.now();
      state.simulated = false;
      // The "location saved" confirmation in Settings stays until the wheel moves.
      if (state.messageKind !== "location-saved") clearMessage(state);
      connectionFine(app);
      if (app.weatherClient.metadata(place).coverage === false) {
        app.alerts.clear();
        state.warningsUnavailable = false;
      }
      syncAlert(app);
      updateScene(app);
    }
  } catch (error) {
    failed = true;
    if (valid()) {
      app.logError(error);
      const problem = await connectionProblem(app, error);
      if (valid()) weatherFailed(app, problem, error);
    }
  }
  if (valid()) scheduleWeather(app, failed);
}

/** Says why a weather poll failed: the connection, a timeout, or the weather service. */
function weatherFailed(app: App, problem: ConnectionProblem | null, error: unknown): void {
  const { state } = app;
  if (problem) {
    connectionLost(app, problem);
    setMessage(state, connectionText(problem));
    return;
  }
  connectionFine(app);
  setMessage(state, timedOut(error) ? "Weather request timed out" : "Weather service unavailable");
}

/**
 * Off Wi-Fi or joining: asks the bar again, and polls at once when it is on or
 * cannot say. Otherwise the scene names what the bar says now, so a bar that
 * gives up joining reads as off Wi-Fi, and one that starts rejoining as joining.
 */
async function wifiCheck(app: App, valid: StillValid): Promise<void> {
  let wifi: BarWifi = "on";
  try {
    wifi = await app.wifi();
  } catch (error) {
    if (valid()) app.logError(error);
  }
  if (!valid()) return;
  if (wifi === "on") resumePolling(app);
  else connectionLost(app, wifi === "joining" ? "joining" : "wifi");
}

/**
 * The optional work after a poll: the daily history behind the trees and the
 * lake's ice, then, in frost, the hourly record that says what snow still lies.
 * Each asks the service only when its own answer has gone stale.
 */
async function foliage(app: App, valid: StillValid, place: Place): Promise<void> {
  app.refresh.foliagePending = false;
  const live = app.live;
  if (!live) return;
  await app.weatherClient.refreshFoliage(place, live, valid);
  await app.weatherClient.refreshSnowCover(place, live, valid);
  if (valid()) updateScene(app);
}

/**
 * What a job does, and how the screen is put right if it throws instead of
 * handling its own failure.
 */
interface JobHandler {
  run(app: App, valid: StillValid): Promise<void>;
  abandoned(app: App): void;
}

/** Runs `job` only while a place is saved; with none there is nothing to poll. */
function forPlace(job: (app: App, valid: StillValid, place: Place) => Promise<void>): JobHandler["run"] {
  return (app, valid) => (app.state.place ? job(app, valid, app.state.place) : Promise.resolve());
}

function locationFailed(app: App): void {
  app.state.locating = false;
  setMessage(app.state, LOCATION_UNAVAILABLE);
}

const JOBS: Record<Job, JobHandler> = {
  search: {
    run: search,
    abandoned(app) {
      app.state.locating = false;
      setMessage(app.state, searchProblemText("unavailable"), "search-failed");
    },
  },
  locate: { run: (app, valid) => locate(app, valid, false), abandoned: locationFailed },
  auto: { run: (app, valid) => locate(app, valid, true), abandoned: locationFailed },
  alerts: { run: forPlace(alerts), abandoned: (app) => scheduleAlerts(app, true) },
  foliage: {
    run: forPlace(foliage),
    abandoned(app) {
      app.refresh.foliagePending = false;
    },
  },
  weather: {
    run: forPlace(weather),
    abandoned(app) {
      setMessage(app.state, "Weather update unavailable");
      scheduleWeather(app, true);
    },
  },
  wifi: { run: wifiCheck, abandoned: resumePolling },
};

export function abandonJob(app: App, job: Job): void {
  JOBS[job].abandoned(app);
  app.redraw();
}

export async function runJob(app: App, job: Job, valid: StillValid): Promise<void> {
  const check = () => !app.stopped && valid();
  await JOBS[job].run(app, check);
  if (check()) app.redraw();
}
