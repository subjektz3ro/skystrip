// SPDX-License-Identifier: GPL-2.0-or-later
// What the live scene is asked to show, through the whole app: the weather,
// the season it implies, the sky and its local time as the clock moves on
// between weather polls, a rainbow after rain, and the place's country.
import assert from "node:assert/strict";
import test from "node:test";
import type { TestContext } from "node:test";
import { SCRUB_REST_MS } from "../../shared/app/scene-flow.ts";
import { AUTUMN } from "../../shared/scene/conditions.ts";
import { planScene } from "../../shared/scene/plan.ts";
import { MINUTE } from "../../shared/util/time.ts";
import { appHarness, weather } from "../helpers/app.ts";
import type { AppHarness } from "../helpers/app.ts";
import { openLocationSearch, TALLINN, typeQuery } from "../helpers/onboarding.ts";
import { sceneWeather } from "../helpers/scene.ts";

/** The app polls for weather every fifteen minutes. */
const POLL = 15 * MINUTE;

test("the season follows the coming day's mean temperature, not the temperature of the moment", async (t) => {
  // A warm late-November afternoon ahead of a cold day: 20 C now, the forecast hours averaging 4 C.
  const h = appHarness(t);
  h.setConditions({ temp_c: 20 });
  await h.start();
  assert.equal(h.scenes.at(-1)!.dayMeanC, 4);
  assert.equal(planScene(h.scenes.at(-1)!).season, AUTUMN, "20 C alone would keep the trees in summer leaf");
});

test("while a menu covers the scene, the scene is not updated", async (t) => {
  const h = appHarness(t);
  await h.start();
  await h.press("ok");
  const scenes = h.scenes.length;
  await h.press("ok");
  await h.advance(5 * MINUTE);
  assert.equal(h.scenes.length, scenes, "the sun and moon would otherwise move every minute");
});

test("closing a menu brings the sky up to the current time", async (t) => {
  const h = appHarness(t);
  await h.start();
  await h.press("ok");
  await h.press("ok");
  await h.advance(5 * MINUTE);
  await h.press("back");
  await h.press("back");
  assert.ok(h.scenes.at(-1)!.environment.timestamp >= Date.now() - 1000);
});

test("the live scene follows the moon rising between weather polls", async (t) => {
  // Independent Astral rise: 2026-11-26 20:04 UTC at the test meridian.
  const place = { zip: "", name: "Public test meridian", lat: 0, lon: 0 };
  const h = appHarness(t, { now: Date.UTC(2026, 10, 26, 20), stored: [["location-v1", JSON.stringify(place)]] });
  // A still, clear night on UTC, with no forecast.
  h.fetchWeather.mock.mockImplementation(async () => {
    const live = weather(Date.now(), 0, { cloud_frac: 0, wind_kmh: 0, wind_dir: 0, temp_c: 15 });
    Object.assign(live.model, {
      timezone: undefined,
      hours: [],
      current: { ...live.model.current, tempC: 15, feelsC: 15 },
    });
    return live;
  });
  h.metadata.mock.mockImplementation(() => ({ coverage: true, timezone: "UTC" }));
  h.fetch.mock.mockImplementation(async (url) => {
    assert.match(String(url), /^https:\/\/api.weather.gov\/alerts\/active/);
    return new Response('{"features":[]}');
  });
  await h.start();
  await h.advance(6 * MINUTE);
  assert.equal(h.fetchWeather.mock.callCount(), 1);
  assert.ok(h.scenes.length >= 6);
  assert.ok(!planScene(h.scenes[0]).layers.some((layer) => layer.id === "layer-moon"));
  assert.ok(planScene(h.scenes.at(-1)!).layers.some((layer) => layer.id === "layer-moon"));
});

// When the clocks change, Chicago moves between -6 (CST) and -5 (CDT) hours.
const CLOCK_CHANGES = [
  ["forward", Date.UTC(2026, 2, 8, 7, 59), -21600, -18000],
  ["back", Date.UTC(2026, 10, 1, 6, 59), -18000, -21600],
] as const;

for (const [direction, before, oldOffset, newOffset] of CLOCK_CHANGES) {
  test(`the live scene takes the new local time when the clocks go ${direction}, without a new download`, async (t) => {
    const h = appHarness(t, { now: before });
    h.fetchWeather.mock.mockImplementation(async () => weather(before, oldOffset));
    await h.start();
    await h.advance(MINUTE + 1);
    assert.equal(h.fetchWeather.mock.callCount(), 1);
    assert.equal(h.scenes.at(-1)!.environment.utcOffsetSeconds, newOffset);
  });
}

test("where the bundled zone tables do not know the place, the live clock keeps the provider's own offset", async (t) => {
  const h = appHarness(t);
  // Chicago's standard time, from a provider that names no zone; nor does anyone else.
  h.fetchWeather.mock.mockImplementation(async () => {
    const live = weather(Date.now(), -21600);
    live.model.timezone = undefined;
    return live;
  });
  h.metadata.mock.mockImplementation(() => ({ coverage: false, timezone: null }));
  await h.start();
  assert.equal(h.scenes.at(-1)!.environment.utcOffsetSeconds, -21600);
});

// A rainbow after rain.

/** The running app over rain at the saved place, with every later poll dry. */
async function rainThenDry(t: TestContext) {
  const h = appHarness(t);
  h.setConditions({ rain: true, cloud_frac: 0.9 });
  await h.start();
  h.setConditions({ cloud_frac: 0.4 });
  return h;
}

/** Lets the next weather poll arrive and the scene follow it. */
async function nextPoll(h: AppHarness) {
  await h.advance(POLL);
  await h.advance(1000);
}

test("no rainbow shows while it is raining", async (t) => {
  const h = await rainThenDry(t);
  assert.equal(h.scenes.at(-1)!.weather.rain, true);
  assert.equal(h.scenes.at(-1)!.afterRain, false);
});

test("a rainbow follows rain that has just stopped", async (t) => {
  const h = await rainThenDry(t);
  await nextPoll(h);
  assert.equal(h.scenes.at(-1)!.weather.rain, false);
  assert.equal(h.scenes.at(-1)!.afterRain, true);
});

test("a forecast preview never shows a rainbow", async (t) => {
  const h = await rainThenDry(t);
  await nextPoll(h);
  await h.turn(1);
  await h.advance(1000);
  assert.equal(h.scenes.at(-1)!.preview, true);
  assert.equal(h.scenes.at(-1)!.afterRain, false);
});

test("rain seen only in a forecast hour earns no rainbow back on the live scene", async (t) => {
  const h = appHarness(t);
  // A dry day whose every forecast hour is rainy.
  h.fetchWeather.mock.mockImplementation(async () => {
    const live = weather();
    const rainy = sceneWeather({ rain: true, rain_tier: 1, cloud_frac: 1 });
    live.model.hours = live.model.hours.map((hour) => ({ ...hour, description: "Rain", scene: rainy }));
    return live;
  });
  await h.start();
  await h.turn();
  await h.advance(SCRUB_REST_MS);
  assert.equal(h.scenes.at(-1)!.weather.rain, true, "the forecast hour on show is rainy");
  await h.press("ok");
  assert.equal(h.scenes.at(-1)!.preview, false, "back on the live scene");
  assert.equal(h.scenes.at(-1)!.afterRain, false);
});

test("the rainbow has gone twenty minutes after the last rain", async (t) => {
  const h = await rainThenDry(t);
  await nextPoll(h);
  // The last rain was seen just before this poll.
  await h.advance(21 * MINUTE);
  assert.equal(h.scenes.at(-1)!.afterRain, false);
});

test("rain at the old place earns no rainbow at a new one", async (t) => {
  const h = await rainThenDry(t);
  await openLocationSearch(h);
  await typeQuery(h, "TAL");
  h.fetch.mock.mockImplementation(async () => new Response(JSON.stringify({ results: [TALLINN] })));
  await h.press("start"); // search
  await h.press("ok"); // choose the match
  await h.press("ok"); // save it
  await h.press("back"); // leave Settings for the live scene
  assert.equal(h.scenes.at(-1)!.latitude, TALLINN.latitude);
  assert.equal(h.scenes.at(-1)!.afterRain, false);
});

test("a rainbow does not follow rain that turned to snow", async (t) => {
  const h = appHarness(t);
  h.setConditions({ rain: true });
  await h.start();
  h.setConditions({ snow: true });
  await nextPoll(h);
  assert.equal(h.scenes.at(-1)!.weather.snow, true);
  assert.equal(h.scenes.at(-1)!.afterRain, false);
});

// The place's country, for its national day.

/** The country the app passes to the scene for a stored place (by default the US fixture). */
async function countryFor(t: TestContext, place?: object): Promise<string | undefined> {
  const h = appHarness(t, place ? { stored: [["location-v1", JSON.stringify(place)]] } : {});
  await h.start();
  return h.scenes.at(-1)!.country;
}

test("the scene is told a place's recorded country", async (t) => {
  const tallinn = { zip: "", name: "Tallinn, EE", lat: 59.44, lon: 24.75, country: "EE", timezone: "Europe/Tallinn" };
  assert.equal(await countryFor(t, tallinn), "EE");
});

test("a place found by ZIP is told its recorded country, the US", async (t) => {
  assert.equal(await countryFor(t), "US");
});

test("a ZIP alone does not make a place's country the US", async (t) => {
  assert.equal(await countryFor(t, { zip: "60666", name: "Somewhere", lat: 48.2, lon: 16.4 }), undefined);
});

test("a place with no recorded country has none", async (t) => {
  assert.equal(await countryFor(t, { zip: "", name: "Somewhere", lat: 48.2, lon: 16.4 }), undefined);
});

test("the live scene's rear hint names the report", async (t) => {
  const h = appHarness(t);
  await h.start();
  assert.ok(h.texts("back").includes("Press: settings. 2x Start: report"));
});
