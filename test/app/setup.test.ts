// SPDX-License-Identifier: GPL-2.0-or-later
// First-run setup through the whole app: the welcome card, the country, the
// place, the clock, units and text colour, and the review that saves them.
// Nothing is saved until the review is confirmed.
import assert from "node:assert/strict";
import test from "node:test";
import type { TestContext } from "node:test";
import { appHarness } from "../helpers/app.ts";
import type { AppHarness } from "../helpers/app.ts";
import { LEASE_MS } from "../../shared/display/channel.ts";
import { HOUR } from "../../shared/util/time.ts";
import {
  airportPostcodeReply,
  CHICAGO,
  firstLocation,
  firstMatch,
  LONDON,
  reviewSetup,
  TALLINN,
} from "../helpers/onboarding.ts";

/** A first launch, with nothing saved. */
async function firstLaunch(t: TestContext) {
  const h = appHarness(t, { setup: true });
  await h.start();
  return h;
}

/**
 * A first launch that has found Tallinn and stands on the wizard's first
 * preference step, the clock format.
 */
async function foundTallinn(t: TestContext) {
  const h = await firstLaunch(t);
  h.fetch.mock.mockImplementation(async () => new Response(JSON.stringify({ results: [TALLINN] })));
  await firstLocation(h);
  return h;
}

/** From the clock format step: 12-hour, Fahrenheit and orange text, standing on the review. */
async function chooseAndReview(h: AppHarness) {
  await h.turn(); // 12 hour
  await h.press("ok");
  await h.turn(); // Fahrenheit
  await h.press("ok");
  await h.press("ok"); // orange, as recommended
}

// The welcome card.

test("first launch asks for a press of the wheel to set up", async (t) => {
  const h = await firstLaunch(t);
  assert.deepEqual(h.texts("front"), ["PRESS WHEEL", "TO SET UP"]);
});

test("on the welcome card, nothing but a press of the wheel does anything", async (t) => {
  const h = await firstLaunch(t);
  for (const action of ["press", "long", "repeat", "release"]) await h.press("ok", action);
  await h.press("start");
  await h.turn(9);
  await h.advance(LEASE_MS + 1000);
  assert.deepEqual(h.texts("front"), ["PRESS WHEEL", "TO SET UP"]);
});

test("before setup the app makes no request", async (t) => {
  const h = await firstLaunch(t);
  await h.advance(LEASE_MS + 1000);
  assert.equal(h.fetch.mock.callCount(), 0);
  assert.equal(h.fetchWeather.mock.callCount(), 0);
});

test("before setup the app writes nothing", async (t) => {
  const h = await firstLaunch(t);
  await h.advance(LEASE_MS + 1000);
  assert.deepEqual(h.writes, []);
});

test("Back on the welcome card quits, leaving nothing running", async (t) => {
  const h = await firstLaunch(t);
  await h.press("back");
  await h.advance(0);
  assert.equal(h.unbound(), 1);
  const draws = h.draws.length;
  await h.advance(HOUR);
  assert.equal(h.draws.length, draws);
});

// The country.

test("first-run setup suggests the United States as the country", async (t) => {
  const h = await firstLaunch(t);
  await h.press("ok");
  assert.deepEqual(h.texts("front"), ["YOUR COUNTRY", "United States"]);
});

test("the first-run country list wraps round, never offering Worldwide", async (t) => {
  const h = await firstLaunch(t);
  await h.press("ok");
  await h.turn();
  assert.ok(h.texts("front").includes("Afghanistan"), "the United States, then the rest in order");
  await h.turn(-2);
  assert.ok(h.texts("front").includes("Aland Islands"), "back past the first country to the last");
  await h.turn();
  assert.ok(h.texts("front").includes("United States"), "on past the last to the first");
});

test("Back from the country returns to the welcome card", async (t) => {
  const h = await firstLaunch(t);
  await h.press("ok");
  await h.press("back");
  assert.ok(h.texts("front").includes("PRESS WHEEL"));
  await h.press("ok");
  assert.ok(h.texts("front").includes("YOUR COUNTRY"), "and the wheel opens it again");
});

test("pressing the wheel accepts the suggested country, without a request", async (t) => {
  const h = await firstLaunch(t);
  await h.press("ok");
  await h.press("ok");
  assert.ok(h.texts("front").includes("US CITY/POST"));
  assert.equal(h.fetch.mock.callCount(), 0);
  assert.deepEqual(h.writes, []);
});

// The search and its confirmation.

test("the search is headed as the second step of setup, in the chosen country", async (t) => {
  const h = await firstLaunch(t);
  await h.press("ok");
  await h.press("ok"); // the United States
  assert.ok(h.texts("back").includes("SETUP 2/5: US"));
});

test("a city found in setup is confirmed by its country", async (t) => {
  const h = await firstLaunch(t);
  h.fetch.mock.mockImplementation(async () => new Response(JSON.stringify({ results: [TALLINN] })));
  await firstMatch(h, "EE", "TAL");
  assert.deepEqual(h.texts("front"), ["EE LOCATION?", "Tallinn fixture, EE"]);
});

test("a postal code found in setup is confirmed by its code", async (t) => {
  const h = await firstLaunch(t);
  h.fetch.mock.mockImplementation(async () => airportPostcodeReply());
  await firstMatch(h, "US", "60666");
  assert.deepEqual(h.texts("front"), ["US 60666?", "Airport, IL, US"]);
});

// The preferences and the review.

test("the wizard asks for the clock format, then the temperature units, then the text colour", async (t) => {
  const h = await foundTallinn(t);
  assert.ok(h.texts("front").includes("CLOCK FORMAT"));
  await h.press("ok");
  assert.ok(h.texts("front").includes("TEMP UNITS"));
  await h.press("ok");
  assert.ok(h.texts("front").includes("TEXT COLOR"));
});

test("outside the US the wizard suggests the 24-hour clock and Celsius", async (t) => {
  const h = await foundTallinn(t);
  assert.ok(h.texts("front").includes("24 hour"));
  await h.press("ok");
  assert.ok(h.texts("front").includes("Celsius"));
});

test("in the US the wizard suggests the 12-hour clock and Fahrenheit", async (t) => {
  const h = await firstLaunch(t);
  h.fetch.mock.mockImplementation(async () => new Response(JSON.stringify({ results: [CHICAGO] })));
  await firstLocation(h, "US", "CHI");
  assert.ok(h.texts("front").includes("12 hour"), "a city the search places in the US");
  await h.press("ok");
  assert.ok(h.texts("front").includes("Fahrenheit"));
});

test("the wizard marks the recommended text colour", async (t) => {
  const h = await foundTallinn(t);
  await h.press("ok");
  await h.press("ok");
  assert.ok(h.texts("front").includes("Orange (rec)"));
});

test("Back in the wizard returns to the step before, as it was left", async (t) => {
  const h = await foundTallinn(t);
  await h.press("ok");
  await h.turn(); // Fahrenheit
  await h.press("ok");
  await h.turn();
  await h.turn(-1);
  await h.press("back");
  assert.ok(h.texts("front").includes("Fahrenheit"));
});

test("the wizard ends on a review that the wheel saves", async (t) => {
  const h = await foundTallinn(t);
  await chooseAndReview(h);
  assert.ok(h.texts("front").includes("PRESS TO SAVE"));
  assert.equal(h.onBar("hint-gesture")[0]?.section, "press", "the wheel press saves the setup");
});

test("nothing is saved or downloaded before the review is confirmed", async (t) => {
  const h = await foundTallinn(t);
  await chooseAndReview(h);
  await h.turn(12);
  await h.advance(LEASE_MS + 1000);
  assert.deepEqual(h.writes, []);
  assert.equal(h.fetchWeather.mock.callCount(), 0);
});

test("confirming the review saves the preferences, then the place", async (t) => {
  const h = await foundTallinn(t);
  await chooseAndReview(h);
  await h.press("ok");
  assert.deepEqual(h.writes, ["display-v1", "location-v1"]);
});

test("the choices made in setup reach the scene", async (t) => {
  const h = await foundTallinn(t);
  await chooseAndReview(h);
  await h.press("ok");
  await h.press("back"); // no tutorial
  assert.equal(h.scenes.at(-1)!.settings!.units, "f");
  assert.equal(h.scenes.at(-1)!.settings!.clockFormat, "12");
  assert.deepEqual(h.scenes.at(-1)!.settings!.clockInk, [255, 130, 0]);
});

test("after setup, a relaunch goes straight to the scene", async (t) => {
  const h = await foundTallinn(t);
  await chooseAndReview(h);
  await h.press("ok");
  await h.press("back"); // no tutorial
  await h.press("back"); // quit
  await h.advance(0);
  await h.start();
  assert.ok(!h.texts("front").includes("PRESS WHEEL"));
  assert.equal(h.fetch.mock.callCount(), 1, "the one search, made during setup");
  assert.deepEqual(h.writes, ["display-v1", "location-v1"], "nothing written at launch");
});

test("accepting every suggestion for a place outside the US saves Celsius and the 24-hour clock", async (t) => {
  const h = await firstLaunch(t);
  h.fetch.mock.mockImplementation(async () => new Response(JSON.stringify({ results: [LONDON] })));
  await firstLocation(h, "GB", "LON");
  await reviewSetup(h);
  await h.press("start");
  await h.press("back"); // no tutorial
  assert.equal(h.scenes.at(-1)!.settings!.units, "c");
  assert.equal(h.scenes.at(-1)!.settings!.clockFormat, "24");
});

test("the clock format chosen in setup is read back after a relaunch", async (t) => {
  const h = await firstLaunch(t);
  h.fetch.mock.mockImplementation(async () => new Response(JSON.stringify({ results: [LONDON] })));
  await firstLocation(h, "GB", "LON");
  await reviewSetup(h);
  await h.press("start");
  await h.press("back"); // no tutorial
  await h.press("back"); // quit
  await h.advance(0);
  await h.start();
  assert.equal(h.scenes.at(-1)!.settings!.clockFormat, "24");
});

test("Back all the way from the wizard to the welcome card saves nothing", async (t) => {
  const h = await foundTallinn(t);
  await h.turn();
  // Clock -> confirmation -> results -> query; erase TAL, return to country and welcome.
  for (let i = 0; i < 8; i++) await h.press("back");
  assert.ok(h.texts("front").includes("PRESS WHEEL"));
  assert.deepEqual(h.writes, []);
  assert.equal(h.fetchWeather.mock.callCount(), 0);
});

// A save that fails: the preferences are written first, so either write can fail.

for (const key of ["display-v1", "location-v1"]) {
  /** A first launch whose final save failed at `key`. */
  const failedAt = async (t: TestContext) => {
    const h = await foundTallinn(t);
    await reviewSetup(h);
    h.failSave(true, key);
    await h.press("start");
    return h;
  };

  test(`a first-run save that fails at ${key} says so`, async (t) => {
    const h = await failedAt(t);
    assert.ok(h.texts("front").includes("NOT SAVED"));
  });

  test(`a first-run save that fails at ${key} leaves no place saved, and no weather asked for`, async (t) => {
    const h = await failedAt(t);
    assert.equal(h.saved.has("location-v1"), false);
    assert.equal(h.fetchWeather.mock.callCount(), 0);
  });

  test(`a first-run save that failed at ${key} can be tried again`, async (t) => {
    const h = await failedAt(t);
    h.failSave(false);
    await h.press("start");
    await h.press("back"); // no tutorial
    assert.equal(JSON.parse(h.saved.get("location-v1")!).country, "EE");
    assert.ok(h.scenes.length);
  });
}
