// SPDX-License-Identifier: GPL-2.0-or-later
// Slow weather, transitions and retries remain visibly active without repaint loops.
import assert from "node:assert/strict";
import test from "node:test";
import type { TestContext } from "node:test";
import { appHarness, deferred, weather } from "../helpers/app.ts";
import type { LiveWeather } from "../../shared/weather/client.ts";
import { MINUTE } from "../../shared/util/time.ts";

async function waiting(t: TestContext) {
  const h = appHarness(t);
  const reply = deferred<LiveWeather>();
  h.fetchWeather.mock.mockImplementation(() => reply.promise);
  await h.start();
  return { h, reply };
}

test("a slow weather request keeps native activity and elapsed time without extra draws", async (t) => {
  const { h } = await waiting(t);
  const activity = h.onBar("loading-activity")[0];
  const counter = h.onBar("weather-wait")[0];
  assert.equal(activity.loop, true);
  assert.equal(counter.direction, "time_since");
  assert.equal(counter.timestamp, String(Date.now() / 1000));
  const draws = h.draws.length;
  await h.advance(30_000);
  assert.equal(h.draws.length, draws, "native widgets animate while the app waits");
  assert.equal(h.fetchWeather.mock.callCount(), 1);
  assert.deepEqual(h.onBar("loading-activity"), [activity]);
  assert.deepEqual(h.onBar("weather-wait"), [counter]);
  await h.advance(MINUTE);
  assert.equal(h.onBar("loading-activity")[0].id, activity.id, "renewal retains the animation");
  assert.equal(h.onBar("weather-wait")[0].timestamp, counter.timestamp, "renewal keeps elapsed time");
});

test("Settings can interrupt a wait and returning resumes the same elapsed time", async (t) => {
  const { h } = await waiting(t);
  const start = h.onBar("weather-wait")[0].timestamp;
  await h.press("ok");
  assert.equal(h.onBar("loading-activity").length, 0);
  assert.equal(h.onBar("weather-wait").length, 0);
  await h.advance(12_000);
  await h.press("back");
  assert.equal(h.onBar("weather-wait")[0].timestamp, start);
  assert.equal(h.onBar("loading-activity")[0].loop, true);
});

test("closing Settings during a wait goes straight back to it, with no scene to cover", async (t) => {
  const { h } = await waiting(t);
  await h.press("ok");
  const first = h.draws.length;
  await h.press("back");
  const shown = h.draws.slice(first).flatMap((draw) => draw.elements.map((element) => element.text));
  assert.ok(shown.includes("PEEKING OUTSIDE"));
  assert.ok(!shown.includes("NO FORECAST"), "no readout stands in for a scene that is not there");
});

test("turning the wheel before weather arrives retains activity and explains the unavailable preview", async (t) => {
  const { h } = await waiting(t);
  const activity = h.onBar("loading-activity")[0].id;
  await h.turn();
  assert.ok(h.texts("front").includes("LOADING"));
  assert.equal(h.onBar("loading-activity")[0].id, activity);
  await h.advance(2000);
  assert.ok(h.texts("front").includes("PEEKING OUTSIDE"));
  assert.equal(h.onBar("loading-activity")[0].id, activity);
});

test("a failed attempt ends the wait and a manual retry starts a new elapsed counter", async (t) => {
  const { h, reply } = await waiting(t);
  const start = h.onBar("weather-wait")[0].timestamp;
  await h.advance(20_000);
  reply.reject(Error("Inactivity timeout"));
  await h.advance(0);
  assert.equal(h.onBar("loading-activity").length, 0);
  assert.equal(h.onBar("weather-wait").length, 0);
  assert.ok(h.texts().includes("Weather request timed out"));
  assert.ok(h.texts("front").includes("Start: retry"));
  const retry = deferred<LiveWeather>();
  h.fetchWeather.mock.mockImplementation(() => retry.promise);
  await h.press("start");
  const counter = h.onBar("weather-wait")[0];
  assert.notEqual(counter.timestamp, start);
  assert.equal(counter.timestamp, String(Date.now() / 1000));
  retry.resolve(weather());
  await h.advance(0);
  assert.equal(h.onBar("loading-activity").length, 0);
  assert.equal(h.onBar("weather-wait").length, 0);
});

test("a background weather refresh leaves the live artwork unobstructed", async (t) => {
  const h = appHarness(t);
  await h.start();
  h.fetchWeather.mock.mockImplementation(() => deferred<LiveWeather>().promise);
  await h.advance(15 * MINUTE);
  assert.equal(h.fetchWeather.mock.callCount(), 2);
  assert.equal(h.onBar("loading-activity").length, 0);
  assert.equal(h.onBar("weather-wait").length, 0);
});
