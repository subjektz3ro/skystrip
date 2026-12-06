// SPDX-License-Identifier: GPL-2.0-or-later
// Getting the weather through the whole app: the download in progress, the
// poll every fifteen minutes, which waits while a menu covers the scene, what
// the scene says when the weather is missing or incomplete, and how a failed
// download is retried, by itself or with Start.
import assert from "node:assert/strict";
import test from "node:test";
import type { TestContext } from "node:test";
import { MINUTE } from "../../shared/util/time.ts";
import type { LiveWeather } from "../../shared/weather/client.ts";
import { appHarness, deferred, weather } from "../helpers/app.ts";
import type { AppHarness } from "../helpers/app.ts";
import { openLocationMethod, openLocationSearch, TALLINN, typeQuery } from "../helpers/onboarding.ts";

/** Start may retry a failed download no sooner than this after the last attempt. */
const MANUAL_RETRY_MS = 5000;
/** The app asks for the weather every fifteen minutes. */
const POLL_MS = 15 * MINUTE;

/** The running app whose first weather download is still on its way. */
async function launchWaiting(t: TestContext) {
  const h = appHarness(t);
  const pending = deferred<LiveWeather>();
  h.fetchWeather.mock.mockImplementation(() => pending.promise);
  await h.start();
  return { h, pending };
}

/**
 * From the live scene, saves Tallinn as the place from Settings and returns to
 * the scene, its weather on its way.
 */
async function moveToTallinn(h: AppHarness) {
  await openLocationSearch(h);
  await typeQuery(h, "TAL");
  h.fetch.mock.mockImplementation(async () => new Response(JSON.stringify({ results: [TALLINN] })));
  await h.press("start");
  await h.press("ok");
  await h.press("ok");
  await h.press("back");
}

// While the weather is on its way.

test("while the first weather is on its way, the scene says it is getting it", async (t) => {
  const { h } = await launchWaiting(t);
  assert.ok(h.texts("front").includes("PEEKING OUTSIDE"));
});

test("Settings opens and closes while the first weather is on its way", async (t) => {
  const { h } = await launchWaiting(t);
  await h.press("ok");
  assert.ok(h.texts().includes("SETTINGS 1/9"));
  await h.press("back");
  assert.ok(h.texts("front").includes("PEEKING OUTSIDE"));
});

test("the scene appears once the first weather arrives", async (t) => {
  const { h, pending } = await launchWaiting(t);
  pending.resolve(weather());
  await h.advance(0);
  assert.ok(!h.texts("front").includes("PEEKING OUTSIDE"));
});

test("while a new place's weather is on its way, the scene says it is getting it, not that it is missing", async (t) => {
  const h = appHarness(t);
  await h.start();
  h.fetchWeather.mock.mockImplementation(() => deferred<LiveWeather>().promise);
  await moveToTallinn(h);
  assert.ok(h.texts("front").includes("PEEKING OUTSIDE"));
  assert.ok(!h.texts("front").includes("NO WEATHER"));
});

/** The running app at a new place whose first weather download timed out. */
async function newPlaceTimedOut(t: TestContext) {
  const h = appHarness(t);
  await h.start();
  const pending = deferred<LiveWeather>();
  h.fetchWeather.mock.mockImplementation(() => pending.promise);
  await moveToTallinn(h);
  pending.reject(Error("Inactivity timeout"));
  await h.advance(0);
  return h;
}

test("a new place's weather timing out says so", async (t) => {
  const h = await newPlaceTimedOut(t);
  assert.ok(h.texts("front").includes("NO WEATHER"));
  assert.ok(h.texts().includes("Weather request timed out"));
});

test("a new place's weather timing out offers Start to retry", async (t) => {
  const h = await newPlaceTimedOut(t);
  assert.ok(h.texts("front").includes("Start: retry"));
});

test("a slow download is not joined by another, however long it takes", async (t) => {
  const { h } = await launchWaiting(t);
  await h.advance(30 * MINUTE);
  assert.equal(h.fetchWeather.mock.callCount(), 1);
});

/**
 * The running app whose slow first download was cancelled by a visit to the
 * location editor, and has now arrived.
 */
async function downloadCancelledByEditor(t: TestContext) {
  const { h, pending } = await launchWaiting(t);
  await openLocationMethod(h, "zip");
  for (let screen = 0; screen < 3; screen++) await h.press("back"); // the editor, the location menu, Settings
  pending.resolve(weather());
  await h.advance(1);
  return h;
}

test("a download cancelled by a visit to the location editor is not shown when it arrives", async (t) => {
  const h = await downloadCancelledByEditor(t);
  assert.equal(h.scenes.length, 0);
});

test("after a cancelled download, the next one starts at once", async (t) => {
  const h = await downloadCancelledByEditor(t);
  await h.advance(1000);
  assert.equal(h.fetchWeather.mock.callCount(), 2);
});

// Polling.

test("the weather is asked for again every fifteen minutes", async (t) => {
  const h = appHarness(t);
  await h.start();
  await h.advance(POLL_MS - 1000);
  assert.equal(h.fetchWeather.mock.callCount(), 1, "not before fifteen minutes");
  await h.advance(1000);
  assert.equal(h.fetchWeather.mock.callCount(), 2);
});

/** The running app with Settings left open past the time the next poll was due. */
async function settingsOpenPastPoll(t: TestContext) {
  const h = appHarness(t);
  await h.start();
  await h.press("ok");
  await h.advance(POLL_MS + MINUTE);
  return h;
}

test("no weather is asked for while a menu covers the scene", async (t) => {
  const h = await settingsOpenPastPoll(t);
  assert.equal(h.fetchWeather.mock.callCount(), 1);
});

test("a poll that fell due under a menu is made once the menu closes", async (t) => {
  const h = await settingsOpenPastPoll(t);
  await h.press("back");
  await h.advance(1000);
  assert.equal(h.fetchWeather.mock.callCount(), 2);
});

// Missing or incomplete weather.

test("a current reading missing what the scene needs says so, rather than loading forever", async (t) => {
  const h = appHarness(t);
  h.fetchWeather.mock.mockImplementation(async () => ({ ...weather(), model: { ...weather().model, scene: null } }));
  await h.start();
  assert.ok(h.texts("front").includes("DATA MISSING"));
  assert.ok(h.texts().includes("Scene weather incomplete"));
});

test("without a current reading, the front display offers the forecast instead", async (t) => {
  const h = appHarness(t);
  h.fetchWeather.mock.mockImplementation(async () => ({
    ...weather(),
    model: { ...weather().model, current: null, scene: null },
  }));
  await h.start();
  assert.ok(h.texts("front").includes("Turn: forecast"));
});

// Retrying.

test("failed downloads are retried after 1, 2, 4 and 8 minutes, then every 15, however often Settings is opened", async (t) => {
  const h = appHarness(t);
  h.fetchWeather.mock.mockImplementation(async () => {
    throw Error("HTTP 503");
  });
  await h.start();
  let downloads = 1;
  for (const minutes of [1, 2, 4, 8, 15]) {
    await h.press("ok");
    await h.press("back");
    await h.advance(minutes * MINUTE - 1000);
    assert.equal(h.fetchWeather.mock.callCount(), downloads, `not before ${minutes} minutes`);
    await h.advance(1000);
    assert.equal(h.fetchWeather.mock.callCount(), ++downloads, `after ${minutes} minutes`);
  }
});

test("a download that succeeds after failures brings the scene back", async (t) => {
  const h = appHarness(t);
  let failing = true;
  h.fetchWeather.mock.mockImplementation(async () => {
    if (failing) throw Error("HTTP 503");
    return weather();
  });
  await h.start();
  // The retries after 1, 2, 4, 8 and 15 minutes all fail.
  await h.advance((1 + 2 + 4 + 8 + 15) * MINUTE);
  failing = false;
  await h.advance(15 * MINUTE);
  assert.equal(h.scenes.at(-1)!.preview, false);
  assert.ok(!h.texts("front").includes("NO WEATHER"));
  assert.deepEqual(h.writes, []);
});

/** The running app whose first download timed out, and whose next will stay on its way. */
async function firstDownloadTimedOut(t: TestContext) {
  const h = appHarness(t);
  const pending = deferred<LiveWeather>();
  let attempts = 0;
  h.fetchWeather.mock.mockImplementation(async () => {
    if (++attempts === 1) throw Error("Inactivity timeout");
    return pending.promise;
  });
  await h.start();
  return { h, pending, attempts: () => attempts };
}

test("Start does not retry within five seconds of the last attempt", async (t) => {
  const { h, attempts } = await firstDownloadTimedOut(t);
  await h.press("start");
  assert.equal(attempts(), 1, "a floor between attempts prevents bursts of requests");
});

test("Start retries the weather once five seconds have passed", async (t) => {
  const { h, attempts } = await firstDownloadTimedOut(t);
  await h.advance(MANUAL_RETRY_MS);
  await h.press("start");
  assert.equal(attempts(), 2);
  assert.ok(h.texts("front").includes("PEEKING OUTSIDE"));
});

test("Start pressed again while a retry is on its way does nothing", async (t) => {
  const { h, attempts } = await firstDownloadTimedOut(t);
  await h.advance(MANUAL_RETRY_MS);
  await h.press("start");
  for (let i = 0; i < 8; i++) await h.press("start");
  await h.advance(500);
  assert.equal(attempts(), 2, "no second request");
  assert.deepEqual(h.writes, [], "and no change of scene");
});

/** The running app whose retry, asked for with Start, is on its way while Settings is opened. */
async function settingsDuringRetry(t: TestContext) {
  const { h, pending } = await firstDownloadTimedOut(t);
  await h.advance(MANUAL_RETRY_MS);
  await h.press("start");
  await h.press("ok");
  return { h, pending };
}

test("Settings opens while a retry is on its way", async (t) => {
  const { h } = await settingsDuringRetry(t);
  assert.ok(h.texts().includes("SETTINGS 1/9"));
});

test("a retry that succeeds brings the scene back, Settings visited meanwhile", async (t) => {
  const { h, pending } = await settingsDuringRetry(t);
  await h.press("back");
  pending.resolve(weather());
  await h.advance(0);
  assert.ok(!h.texts("front").includes("NO WEATHER"));
  assert.equal(h.scenes.at(-1)!.scene, "house");
  assert.deepEqual(h.writes, []);
});
