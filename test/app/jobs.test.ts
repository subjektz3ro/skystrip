// SPDX-License-Identifier: GPL-2.0-or-later
// The app's background jobs on their own: what a search leaves on screen, and
// how each job puts the screen right when it throws instead of handling its
// own failure.
import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate as settle } from "node:timers/promises";
import type { App, Job } from "../../shared/app/context.ts";
import { deferred } from "../helpers/app.ts";
import type { BarWifi } from "../../shared/display/wifi.ts";
import { abandonJob, runJob } from "../../shared/app/jobs.ts";
import { initialState } from "../../shared/app/state.ts";
import { searchProblemText } from "../../shared/location/search.ts";
import type { Place } from "../../shared/model/place.ts";
import { MINUTE } from "../../shared/util/time.ts";

const NOW = Date.UTC(2026, 10, 29, 18);

/** A match as a city search returns it. */
const match = (name: string): Place => ({ zip: "", name, lat: 0, lon: 0, country: "GB", timezone: "Europe/London" });

/** The parts of the app the jobs touch, with a city search that answers `matches`. */
function app(matches: Place[] = []): App & { redraws: number } {
  const fake = {
    state: initialState(),
    stopped: false,
    refresh: { nextWeather: 0, weatherFailures: 0, manualRetryAt: 0, nextAlerts: 0, alertFailures: 0 },
    locations: { search: async () => matches },
    redraws: 0,
    redraw() {
      fake.redraws++;
    },
    logError: () => {},
  };
  return fake as unknown as App & { redraws: number };
}

test("a new search's results open at the first match", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const searching = app([match("London"), match("Londonderry")]);
  // The last list was left on its third match.
  searching.state.search.selection = 2;
  await runJob(searching, "search", () => true);
  assert.equal(searching.state.mode, "results");
  assert.equal(searching.state.search.selection, 0);
});

test("an abandoned city search says the search is unavailable", () => {
  const searching = app();
  searching.state.locating = true;
  abandonJob(searching, "search");
  assert.equal(searching.state.locating, false);
  assert.equal(searching.state.message, searchProblemText("unavailable"));
});

for (const job of ["locate", "auto"] as const) {
  test(`an abandoned ${job === "auto" ? "automatic location" : "ZIP lookup"} says the location is unavailable`, () => {
    const locating = app();
    locating.state.locating = true;
    abandonJob(locating, job);
    assert.equal(locating.state.locating, false);
    assert.equal(locating.state.message, "Location unavailable; try again");
  });
}

test("an abandoned job redraws the screen it has put right", () => {
  const locating = app();
  abandonJob(locating, "locate");
  assert.equal(locating.redraws, 1);
});

test("an abandoned warnings poll is tried again after a backoff", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const polling = app();
  abandonJob(polling, "alerts");
  assert.equal(polling.refresh.alertFailures, 1);
  assert.equal(polling.refresh.nextAlerts, NOW + 6 * MINUTE, "twice the three minutes");
  assert.equal(polling.state.warningsUnavailable, true);
});

test("an abandoned foliage job leaves no pending retry loop", () => {
  const polling = app();
  polling.refresh.foliagePending = true;
  abandonJob(polling, "foliage");
  assert.equal(polling.refresh.foliagePending, false);
  assert.equal(polling.state.message, "", "optional history does not replace weather status");
});

test("a foliage job without a live weather snapshot is a no-op", async () => {
  const polling = app();
  polling.state.place = match("London");
  polling.live = null;
  polling.refresh.foliagePending = true;
  await runJob(polling, "foliage", () => true);
  assert.equal(polling.refresh.foliagePending, false);
});

test("a weather poll cancelled while the bar's Wi-Fi answer is pending changes nothing", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const polling = app();
  polling.state.place = match("London");
  const answer = deferred<BarWifi>();
  Object.assign(polling, {
    weatherClient: {
      fetch: async () => {
        throw Error("Open-Meteo: DNS error");
      },
    },
    wifi: () => answer.promise,
  });
  let valid = true;
  const running = runJob(polling, "weather", () => valid);
  await settle();
  valid = false;
  answer.resolve("off");
  await running;
  assert.equal(polling.state.connection, null);
  assert.equal(polling.state.message, "");
});

test("a Wi-Fi check the bar can't answer goes back to polling at once, and logs why", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const checking = app();
  const logged: unknown[] = [];
  Object.assign(checking, {
    wifi: async () => {
      throw Error("Wi-Fi status unavailable (503)");
    },
    logError: (error: unknown) => logged.push(error),
  });
  checking.refresh.offWifi = true;
  await runJob(checking, "wifi", () => true);
  assert.equal(checking.refresh.offWifi, false);
  assert.equal(checking.refresh.nextWeather, NOW);
  assert.equal(checking.refresh.nextAlerts, NOW);
  assert.equal(logged.length, 1);
});

/**
 * Runs `job` on `fake` with the bar's Wi-Fi answer held, cancels the job,
 * then lets the bar `answer`: its Wi-Fi state, or an error.
 */
async function cancelledWhileAsking(fake: App, job: Job, answer: BarWifi | Error) {
  const held = deferred<BarWifi>();
  Object.assign(fake, { wifi: () => held.promise });
  let valid = true;
  const running = runJob(fake, job, () => valid);
  await settle();
  valid = false;
  if (answer instanceof Error) held.reject(answer);
  else held.resolve(answer);
  await running;
}

test("a Wi-Fi check cancelled while the bar's answer is pending changes nothing", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const checking = app();
  checking.refresh.offWifi = true;
  checking.refresh.nextWifiCheck = NOW - MINUTE;
  await cancelledWhileAsking(checking, "wifi", "on");
  assert.equal(checking.refresh.offWifi, true);
  assert.equal(checking.refresh.nextWifiCheck, NOW - MINUTE);
});

test("a Wi-Fi check cancelled while the bar's answer is pending logs nothing when it fails", async () => {
  const checking = app();
  const logged: unknown[] = [];
  Object.assign(checking, { logError: (error: unknown) => logged.push(error) });
  await cancelledWhileAsking(checking, "wifi", Error("Wi-Fi status unavailable (503)"));
  assert.equal(logged.length, 0);
});

test("a ZIP lookup cancelled while the bar's Wi-Fi answer is pending leaves no message", async () => {
  const locating = app();
  locating.state.zip = "60666";
  locating.state.locating = true;
  Object.assign(locating, {
    locations: {
      search: async () => {
        throw Error("DNS error");
      },
    },
  });
  await cancelledWhileAsking(locating, "locate", "off");
  assert.equal(locating.state.message, "");
});

test("a warnings poll cancelled while the bar's Wi-Fi answer is pending records no problem", async (t) => {
  const polling = app();
  polling.state.place = match("London");
  t.mock.method(globalThis, "fetch", async () => {
    throw Error("DNS error");
  });
  await cancelledWhileAsking(polling, "alerts", "off");
  assert.equal(polling.state.connection, null);
  assert.notEqual(polling.refresh.offWifi, true);
});

test("an abandoned Wi-Fi check goes back to polling at once", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const checking = app();
  checking.state.connection = "wifi";
  checking.refresh.offWifi = true;
  abandonJob(checking, "wifi");
  assert.equal(checking.refresh.offWifi, false);
  assert.equal(checking.refresh.nextWeather, NOW);
  assert.equal(checking.refresh.nextAlerts, NOW);
  assert.equal(checking.state.connection, "wifi", "the scene names the problem until a poll reports");
});

test("an abandoned weather download says so and is tried again a minute later", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const downloading = app();
  abandonJob(downloading, "weather");
  assert.equal(downloading.state.message, "Weather update unavailable");
  assert.equal(downloading.refresh.weatherFailures, 1);
  assert.equal(downloading.refresh.nextWeather, NOW + MINUTE);
});
