// SPDX-License-Identifier: GPL-2.0-or-later
// Quitting: the firmware keeps the app alive while any listener, timer or
// request is pending, so everything the app holds has to be let go.
import assert from "node:assert/strict";
import test from "node:test";
import type { TestContext } from "node:test";
import { HOUR, MINUTE } from "../../shared/util/time.ts";
import type { LiveWeather } from "../../shared/weather/client.ts";
import { appHarness, deferred, weather } from "../helpers/app.ts";
import type { AppHarness } from "../helpers/app.ts";
import { openLocationSearch, TALLINN, typeQuery } from "../helpers/onboarding.ts";

/** Presses Back on the live scene, which quits, and lets the shutdown finish. */
async function quit(h: AppHarness) {
  await h.press("back");
  await h.advance(0);
}

/** The running app, quit an hour ago, with every button pressed and the wheel turned since. */
async function longAfterQuitting(t: TestContext) {
  const h = appHarness(t);
  await h.start();
  await quit(h);
  const draws = h.draws.length;
  const polls = h.fetchWeather.mock.callCount();
  await h.advance(HOUR);
  for (const key of ["ok", "start", "back"]) await h.press(key);
  await h.turn();
  return { h, draws, polls };
}

test("Back on the live scene quits, clearing the app's drawing from the display", async (t) => {
  const h = appHarness(t);
  await h.start();
  await quit(h);
  assert.equal(h.cleared(), 1);
});

test("quitting stops every timer, the one-second tick included", async (t) => {
  const h = appHarness(t);
  await h.start();
  assert.equal(h.intervals(), 1, "the one-second tick");
  await quit(h);
  assert.equal(h.intervals(), 0);
});

test("quitting reports no error", async (t) => {
  const h = appHarness(t);
  await h.start();
  await quit(h);
  assert.deepEqual(h.errors, []);
});

test("the input listener is released from a timer, after the quitting handler has returned", async (t) => {
  const h = appHarness(t);
  await h.start();
  await h.press("back");
  assert.equal(h.cleared(), 1, "quitting has finished");
  assert.equal(h.unbound(), 0, "never from inside the firmware's input callback");
  await h.advance(0);
  assert.equal(h.unbound(), 1);
});

test("nothing is drawn after quitting, however long the bar stays on", async (t) => {
  const { h, draws } = await longAfterQuitting(t);
  assert.equal(h.draws.length, draws);
});

test("nothing is fetched after quitting, however long the bar stays on", async (t) => {
  const { h, polls } = await longAfterQuitting(t);
  assert.equal(h.fetchWeather.mock.callCount(), polls);
});

test("input after quitting does not release the listener again", async (t) => {
  const { h } = await longAfterQuitting(t);
  assert.equal(h.unbound(), 1);
});

test("a weather reply that arrives after quitting is ignored", async (t) => {
  const h = appHarness(t);
  const pending = deferred<LiveWeather>();
  h.fetchWeather.mock.mockImplementation(() => pending.promise);
  await h.start();
  await quit(h);
  const draws = h.draws.length;
  pending.resolve(weather());
  await h.advance(1000);
  assert.equal(h.scenes.length, 0);
  assert.equal(h.draws.length, draws);
  assert.equal(h.unbound(), 1);
});

test("quitting drops a weather download still waiting behind another request", async (t) => {
  const h = appHarness(t);
  h.metadata.mock.mockImplementation(() => ({ coverage: true, timezone: "America/Chicago" }));
  // The warnings poll can be held open; the city search answers at once.
  let holdWarnings = false;
  let warningsPolls = 0;
  const heldPoll = deferred<Response>();
  h.fetch.mock.mockImplementation(async (url) => {
    if (!String(url).startsWith("https://api.weather.gov/alerts/")) return Response.json({ results: [TALLINN] });
    warningsPolls++;
    return holdWarnings ? heldPoll.promise : new Response('{"features":[]}');
  });
  await h.start();
  await h.advance(1000);
  assert.equal(warningsPolls, 1);

  // Find a new place, and stop on the screen that asks whether to save it.
  await openLocationSearch(h);
  await typeQuery(h, "TAL");
  await h.press("start");
  await h.press("ok");
  assert.deepEqual(h.texts("front"), ["SAVE LOCATION?", "Tallinn fixture, EE"]);

  // The next warnings poll goes out three minutes after the first, and is not answered.
  holdWarnings = true;
  await h.advance(3 * MINUTE);
  assert.equal(warningsPolls, 2);

  // Saving the place asks for its weather, which has to wait for that poll.
  await h.press("ok");
  assert.ok(h.texts("front").includes("LOCATION SAVED"));
  assert.equal(h.fetchWeather.mock.callCount(), 1, "one request at a time");

  await h.press("back"); // Settings -> the live scene
  await quit(h);
  assert.equal(h.unbound(), 1);

  heldPoll.resolve(new Response('{"features":[]}'));
  await h.advance(MINUTE);
  assert.equal(h.fetchWeather.mock.callCount(), 1, "the waiting download never starts");
  assert.equal(h.intervals(), 0);
});
