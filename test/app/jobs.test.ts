// SPDX-License-Identifier: GPL-2.0-or-later
// The app's background jobs on their own: what a search leaves on screen, and
// how each job puts the screen right when it throws instead of handling its
// own failure.
import assert from "node:assert/strict";
import test from "node:test";
import type { App } from "../../shared/app/context.ts";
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
  test(`an abandoned ${job === "auto" ? "automatic location" : "ZIP lookup"} asks for the Wi-Fi to be checked`, () => {
    const locating = app();
    locating.state.locating = true;
    abandonJob(locating, job);
    assert.equal(locating.state.locating, false);
    assert.equal(locating.state.message, "Check Wi-Fi; try again");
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

test("an abandoned weather download says so and is tried again a minute later", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW });
  const downloading = app();
  abandonJob(downloading, "weather");
  assert.equal(downloading.state.message, "Weather update unavailable");
  assert.equal(downloading.refresh.weatherFailures, 1);
  assert.equal(downloading.refresh.nextWeather, NOW + MINUTE);
});
