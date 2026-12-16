// SPDX-License-Identifier: GPL-2.0-or-later
// The forecast preview: each detent of the wheel reads out the next hour at
// once, and the scene behind the readout, paused meanwhile, follows when the
// wheel rests. Pressing the wheel, Back or 45 seconds untouched return to
// live weather.
import assert from "node:assert/strict";
import test from "node:test";
import type { TestContext } from "node:test";
import { SCRUB_IDLE_MS, SCRUB_REST_MS } from "../../shared/app/scene-flow.ts";
import { LEASE_MS } from "../../shared/display/channel.ts";
import { HOUR, MINUTE } from "../../shared/util/time.ts";
import type { LiveWeather } from "../../shared/weather/client.ts";
import { appHarness, deferred, snowAhead, weather } from "../helpers/app.ts";
import type { AppHarness } from "../helpers/app.ts";

/** The readout's "NO FORECAST" stays up this long. */
const NO_FORECAST_MS = 1800;
/** The first forecast hour, 1PM in Chicago, and the first hour after the launch at 12:15. */
const FIRST_HOUR = Date.UTC(2026, 10, 29, 19);

/** The running app with snow in the forecast. */
async function launch(t: TestContext) {
  const h = appHarness(t);
  h.fetchWeather.mock.mockImplementation(async () => snowAhead());
  await h.start();
  return h;
}

/** Turns the wheel `delta` detents and lets it rest, so that the scene follows. */
async function scrubTo(h: AppHarness, delta: number) {
  await h.turn(delta);
  await h.advance(SCRUB_REST_MS);
}

test("each detent reads out its hour on the front display at once", async (t) => {
  const h = await launch(t);
  await h.turn();
  assert.ok(h.texts().includes("1PM"));
  await h.advance(200);
  await h.turn();
  assert.ok(h.texts().includes("2PM"));
});

test("the scene is paused while the readout covers the front display", async (t) => {
  const h = await launch(t);
  await h.turn();
  assert.equal(h.paused(), true);
});

test("the scene plays again once the readout has gone", async (t) => {
  const h = await launch(t);
  await scrubTo(h, 1);
  assert.equal(h.paused(), false);
});

test("the scene changes once the wheel has rested, to the last hour it reached", async (t) => {
  const h = await launch(t);
  assert.equal(h.scenes.length, 1);
  await h.turn();
  await h.advance(200);
  await h.turn();
  await h.advance(SCRUB_REST_MS - 1);
  assert.equal(h.scenes.length, 1, "the wheel has not rested yet");
  await h.advance(1);
  assert.equal(h.scenes.length, 2, "one scene for the two detents");
  assert.equal(h.scenes.at(-1)!.environment.timestamp, FIRST_HOUR + HOUR);
});

test("a forecast hour's scene shows that hour's weather and sky", async (t) => {
  const h = await launch(t);
  await scrubTo(h, 2);
  const future = h.scenes.at(-1)!;
  assert.equal(future.preview, true, "marked as a preview");
  assert.equal(future.weather.snow, true, "the snow forecast for 2PM");
  assert.equal(future.weather.temp_c, -2, "the temperature forecast for 2PM");
  assert.ok(future.environment.solarElevation > 0, "the sun is still up at 2PM");
  assert.equal(future.environment.utcOffsetSeconds, -21600, "in Chicago's time");
});

test("the forecast preview writes nothing to storage", async (t) => {
  const h = await launch(t);
  await scrubTo(h, 2);
  await h.press("ok");
  assert.deepEqual(h.writes, []);
});

test("the forecast preview starts no download", async (t) => {
  const h = await launch(t);
  for (let hour = 0; hour < 24; hour++) await scrubTo(h, 1);
  assert.equal(h.fetchWeather.mock.callCount(), 1);
});

test("pressing the wheel on a forecast hour returns to live weather", async (t) => {
  const h = await launch(t);
  await scrubTo(h, 2);
  await h.press("ok");
  assert.equal(h.scenes.at(-1)!.preview, false);
  assert.equal(h.scenes.at(-1)!.weather.temp_c, 10, "the temperature now");
  assert.deepEqual(h.errors, []);
});

test("Back on a forecast hour returns to live weather instead of quitting", async (t) => {
  const h = await launch(t);
  await scrubTo(h, 1);
  await h.press("back");
  assert.equal(h.scenes.at(-1)!.preview, false);
  assert.equal(h.unbound(), 0);
  assert.deepEqual(h.errors, []);
});

test("an untouched forecast hour returns to live weather after 45 seconds", async (t) => {
  const h = await launch(t);
  await scrubTo(h, 24);
  await h.advance(SCRUB_IDLE_MS);
  assert.equal(h.scenes.at(-1)!.preview, false);
});

test("the wheel steps through the next twenty-four hours, one per detent", async (t) => {
  const h = await launch(t);
  for (let hour = 0; hour < 24; hour++) {
    await scrubTo(h, 1);
    assert.equal(h.scenes.at(-1)!.environment.timestamp, FIRST_HOUR + hour * HOUR, `detent ${hour + 1}`);
  }
});

test("twenty-four detents at once reach the last forecast hour", async (t) => {
  const h = await launch(t);
  await scrubTo(h, 24);
  assert.equal(h.scenes.at(-1)!.environment.timestamp, Date.UTC(2026, 10, 30, 18));
});

test("the wheel stops at the last forecast hour", async (t) => {
  const h = await launch(t);
  await scrubTo(h, 24);
  await scrubTo(h, 1);
  assert.equal(h.scenes.at(-1)!.environment.timestamp, FIRST_HOUR + 23 * HOUR);
});

test("turning back from the last hour comes to live weather after the first", async (t) => {
  const h = await launch(t);
  await scrubTo(h, 24);
  for (let hour = 23; hour >= 0; hour--) {
    await scrubTo(h, -1);
    assert.equal(h.scenes.at(-1)!.preview, hour > 0, hour > 0 ? `hour ${hour}` : "live");
  }
});

test("back from the forecast, the live scene keeps the saved text colour", async (t) => {
  const h = appHarness(t, {
    stored: [["display-v1", JSON.stringify({ units: "c", ink: "red", christmas: "off", halloween: "off" })]],
  });
  await h.start();
  await scrubTo(h, 3);
  await scrubTo(h, -3);
  assert.equal(h.scenes.at(-1)!.preview, false);
  assert.deepEqual(h.scenes.at(-1)!.settings!.clockInk, [255, 40, 28]);
});

test("turning back to live just before the wheel rests cancels the hour's scene", async (t) => {
  const h = appHarness(t);
  await h.start();
  const scenes = h.scenes.length;
  await h.turn();
  await h.advance(SCRUB_REST_MS - 1);
  await h.turn(-1);
  await h.advance(1);
  assert.equal(h.scenes.length, scenes, "no scene for the hour the wheel left");
  await h.advance(SCRUB_REST_MS - 1);
  assert.equal(h.scenes.at(-1)!.preview, false);
});

/**
 * The running app after a burst of detents back and forth, ending a detent
 * ahead, and a press of the wheel, all while the display answered nothing.
 */
async function burstOnSlowDisplay(t: TestContext) {
  const h = appHarness(t);
  await h.start();
  const answer = deferred<void>();
  h.holdDraw(answer.promise);
  await h.turn();
  for (let i = 0; i < 25; i++) {
    await h.turn(1);
    await h.turn(-1);
  }
  await h.press("ok");
  h.holdDraw(null);
  answer.resolve();
  await h.advance(500);
  return h;
}

test("pressing the wheel after a burst of detents on a slow display returns to live weather", async (t) => {
  const h = await burstOnSlowDisplay(t);
  assert.equal(h.scenes.at(-1)!.preview, false);
  assert.deepEqual(h.writes, []);
});

test("no forecast line is left on the display once the preview has ended", async (t) => {
  const h = await burstOnSlowDisplay(t);
  await h.advance(LEASE_MS + 1000);
  assert.ok(!h.texts().some((text) => text.startsWith("FORECAST")));
});

test("while the first forecast is on its way, the wheel says it is loading", async (t) => {
  const h = appHarness(t);
  h.fetchWeather.mock.mockImplementation(() => deferred<LiveWeather>().promise);
  await h.start();
  await h.turn();
  assert.ok(h.texts("front").includes("LOADING"));
});

test("with no forecast, the wheel says so at once", async (t) => {
  const h = appHarness(t);
  h.fetchWeather.mock.mockImplementation(async () => {
    throw Error("offline");
  });
  await h.start();
  await h.turn();
  assert.ok(h.texts("front").includes("NO FORECAST"));
});

test("the NO FORECAST readout gives way to the weather's status", async (t) => {
  const h = appHarness(t);
  h.fetchWeather.mock.mockImplementation(async () => {
    throw Error("offline");
  });
  await h.start();
  await h.turn();
  await h.advance(NO_FORECAST_MS);
  assert.ok(h.texts("front").includes("NO WEATHER"));
});

// When the clocks change, Chicago moves between -6 (CST) and -5 (CDT) hours.
const CLOCK_CHANGES = [
  ["forward", Date.UTC(2026, 2, 8, 7, 59), -21600, -18000],
  ["back", Date.UTC(2026, 10, 1, 6, 59), -18000, -21600],
] as const;

for (const [direction, before, oldOffset, newOffset] of CLOCK_CHANGES) {
  test(`a forecast hour after the clocks go ${direction} is in the new local time`, async (t) => {
    const h = appHarness(t, { now: before });
    h.fetchWeather.mock.mockImplementation(async () => weather(before, oldOffset));
    await h.start();
    await h.advance(MINUTE + 1);
    await scrubTo(h, 1);
    assert.equal(h.scenes.at(-1)!.environment.utcOffsetSeconds, newOffset);
    assert.ok(!h.texts().some((text) => text.includes(" UTC")), "not labelled UTC");
  });
}

// The readout over the scene, and the scene changing behind it. Only the real
// engine reports the new scene in place once the bar has accepted its draw.

/**
 * The running app with the real scene engine, its first scene on the bar.
 * From the `undrawable`th detent on, every forecast hour has a cloud cover that
 * is not a number, so its scene cannot be prepared and the engine reports a
 * failed update instead.
 */
async function launchDrawing(t: TestContext, undrawable = Infinity) {
  const h = appHarness(t, { realEngine: true });
  h.fetchWeather.mock.mockImplementation(async () => {
    const live = weather();
    // The first hour is the one in progress; the wheel's first detent is the next.
    live.model.hours = live.model.hours.map((hour, i) =>
      i < undrawable ? hour : { ...hour, scene: { ...hour.scene!, cloud_frac: NaN } },
    );
    return live;
  });
  await h.start();
  await h.advance(1000);
  return h;
}

/** Whether the readout covers the front display: `label` over the opaque cover. */
function readingOut(h: AppHarness, label: string): boolean {
  return h.texts("front").includes(label) && [...h.visible.keys()].some((id) => id.startsWith("front-bg-"));
}

/**
 * Turns to the first hour and lets the wheel rest while the bar leaves the
 * scene's draws unanswered.
 */
async function scrubWithSceneUnanswered(h: AppHarness) {
  const answer = deferred<void>();
  h.holdSceneDraw(answer.promise);
  await scrubTo(h, 1);
  return async () => {
    h.holdSceneDraw(null);
    answer.resolve();
    await h.advance(0);
  };
}

test("the readout stays over the front display while the scene behind it is unanswered", async (t) => {
  const h = await launchDrawing(t);
  const answer = await scrubWithSceneUnanswered(h);
  assert.ok(readingOut(h, "1PM"), "uncovering now would flash the old scene");
  await answer();
});

test("the readout goes when the visible scene update is accepted", async (t) => {
  const h = await launchDrawing(t);
  const answer = await scrubWithSceneUnanswered(h);
  await answer();
  assert.equal(readingOut(h, "1PM"), false);
});

test("a slow scene draw stays covered beyond the former timeout until its visible update is accepted", async (t) => {
  const h = await launchDrawing(t);
  const answer = await scrubWithSceneUnanswered(h);
  await h.advance(10_000);
  assert.ok(readingOut(h, "1PM"), "an unanswered draw may still be changing the native layers");
  await answer();
  assert.equal(readingOut(h, "1PM"), false);
});

test("a throw while the scene behind the readout is chosen is logged, and the readout still goes", async (t) => {
  const h = await launch(t);
  h.failNextScene();
  await scrubTo(h, 1);
  assert.deepEqual(h.errors, ["WeatherStrip: Scene could not be planned"]);
  assert.equal(readingOut(h, "1PM"), false, "a failed planning call cannot leave an orphaned cover");
});

test("the readout goes at once when the scene behind it cannot be prepared", async (t) => {
  const h = await launchDrawing(t, 1);
  await scrubTo(h, 1);
  assert.equal(readingOut(h, "1PM"), false, "rather than waiting out the limit for a scene that will not come");
});

test("the readout goes at once when the scene behind it cannot be prepared, the one before still unanswered", async (t) => {
  const h = await launchDrawing(t, 2);
  const answer = await scrubWithSceneUnanswered(h);
  assert.ok(readingOut(h, "1PM"), "the first hour's scene is still on its way");
  await scrubTo(h, 1);
  assert.equal(readingOut(h, "2PM"), false, "the second hour's will never come");
  await answer();
});

test("a frozen lake stays frozen in the forecast, as the leaf stage does", async (t) => {
  const h = appHarness(t);
  h.fetchWeather.mock.mockImplementation(async () => ({ ...snowAhead(), frozen: true }));
  await h.start();
  assert.equal(h.scenes.at(-1)!.frozen, true);
  await scrubTo(h, 12);
  assert.equal(h.scenes.at(-1)!.frozen, true, "a day cannot thaw a hard week's ice");
  await h.press("back");
  assert.equal(h.scenes.at(-1)!.frozen, true);
});

test("live and forecast scenes retain the reconstructed leaf stage without saving it", async (t) => {
  const h = appHarness(t);
  h.fetchWeather.mock.mockImplementation(async () => ({ ...snowAhead(), foliage: 0 as const }));
  await h.start();
  assert.equal(h.scenes.at(-1)!.foliage, 0);
  await scrubTo(h, 12);
  assert.equal(h.scenes.at(-1)!.foliage, 0);
  await h.press("back");
  assert.equal(h.scenes.at(-1)!.foliage, 0);
  assert.deepEqual(h.writes, []);
});
