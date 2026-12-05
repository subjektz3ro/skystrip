// SPDX-License-Identifier: GPL-2.0-or-later
// Reset setup, from Settings: a question that a completed press of the wheel
// or of Start answers, erasing the saved profile and starting setup again.
import assert from "node:assert/strict";
import test from "node:test";
import type { TestContext } from "node:test";
import { DOUBLE_PRESS_MS } from "../../shared/app/scene-flow.ts";
import { MAIN_SETTINGS } from "../../shared/app/settings-menu.ts";
import { LEASE_MS } from "../../shared/display/channel.ts";
import type { LiveWeather } from "../../shared/weather/client.ts";
import { appHarness, deferred, weather } from "../helpers/app.ts";
import type { AppHarness } from "../helpers/app.ts";
import { firstLocation, TALLINN } from "../helpers/onboarding.ts";

/** A saved profile: the Skyline, in Fahrenheit with red text and no holiday decorations. */
const STORED: [string, string][] = [
  ["scene-v1", "skyline"],
  ["display-v1", JSON.stringify({ units: "f", ink: "red", clock: "12", christmas: "off", halloween: "off" })],
];
/** Where Reset sits in the Settings menu. */
const RESET = MAIN_SETTINGS.findIndex((item) => item.action === "reset");

/** From the live scene, opens Settings and the reset question. */
async function openReset(h: AppHarness) {
  await h.press("ok");
  await h.turn(RESET);
  await h.press("ok");
}

/**
 * The running app on the reset question, with the units changed to Celsius in
 * Settings but not saved.
 */
async function askedWithUnsavedChange(t: TestContext) {
  const h = appHarness(t, { stored: STORED });
  await h.start();
  await h.press("ok");
  await h.press("ok");
  await h.turn(); // Celsius
  await h.press("ok");
  await h.turn(RESET);
  await h.press("ok");
  return h;
}

/** The running app just reset with Start, while its weather download was still on its way. */
async function resetWithWeatherPending(t: TestContext) {
  const h = appHarness(t, { stored: STORED });
  const pending = deferred<LiveWeather>();
  h.fetchWeather.mock.mockImplementation(() => pending.promise);
  await h.start();
  await openReset(h);
  await h.press("start");
  return { h, pending };
}

// The question.

test("the reset question waits for a completed press, ignoring holds, repeats and the wheel", async (t) => {
  const h = await askedWithUnsavedChange(t);
  const before = [...h.saved];
  assert.deepEqual(h.texts("front"), ["RESET SETUP?", "Press: reset"]);
  for (const key of ["ok", "start"]) {
    for (const action of ["press", "long", "repeat", "release"]) await h.press(key, action);
  }
  await h.turn(15);
  await h.turn(-15);
  await h.advance(LEASE_MS + 1000);
  assert.deepEqual(h.texts("front"), ["RESET SETUP?", "Press: reset"]);
  assert.deepEqual([...h.saved], before);
  assert.deepEqual(h.writes, []);
});

test("Back from the reset question returns to Settings with its unsaved changes kept", async (t) => {
  const h = await askedWithUnsavedChange(t);
  await h.press("back");
  await h.turn(1); // round from Reset, the last item, to the units
  assert.ok(h.texts("front").includes("Celsius"));
});

test("closing Settings after the reset question erases nothing", async (t) => {
  const h = await askedWithUnsavedChange(t);
  const before = [...h.saved];
  await h.press("back");
  await h.press("back");
  await h.advance(LEASE_MS + 1000);
  assert.deepEqual([...h.saved], before);
  assert.ok(!h.texts("front").includes("RESET SETUP?"));
});

// Resetting.

test("Start on the reset question erases the whole profile with one write", async (t) => {
  const { h } = await resetWithWeatherPending(t);
  assert.deepEqual(h.writes, ["clear"]);
  assert.equal(h.saved.size, 0);
});

test("pressing the wheel on the reset question resets too", async (t) => {
  const h = appHarness(t, { stored: STORED });
  await h.start();
  await openReset(h);
  await h.press("ok");
  assert.deepEqual(h.writes, ["clear"]);
  assert.ok(h.texts("front").includes("YOUR COUNTRY"));
});

test("after a reset, setup starts again at the country", async (t) => {
  const { h } = await resetWithWeatherPending(t);
  assert.deepEqual(h.texts("front"), ["YOUR COUNTRY", "United States"]);
});

test("weather requested before a reset is ignored when it arrives", async (t) => {
  const { h, pending } = await resetWithWeatherPending(t);
  await h.press("start");
  await h.advance(DOUBLE_PRESS_MS);
  pending.resolve(weather());
  await h.advance(LEASE_MS + 1000);
  assert.deepEqual(h.texts("front"), ["YOUR COUNTRY", "United States"]);
  assert.equal(h.scenes.length, 0);
  assert.equal(h.fetchWeather.mock.callCount(), 1);
  assert.deepEqual(h.writes, ["clear"]);
});

test("a relaunch after a reset opens on the welcome card, asking for nothing", async (t) => {
  const { h } = await resetWithWeatherPending(t);
  await h.press("back"); // the country -> the welcome card
  await h.press("back"); // quit
  await h.advance(0);
  await h.start();
  assert.deepEqual(h.texts("front"), ["PRESS WHEEL", "TO SET UP"]);
  assert.equal(h.fetchWeather.mock.callCount(), 1, "only the request made before the reset");
  assert.equal(h.fetch.mock.callCount(), 0);
});

test("a reset cancels a scene change still waiting on the double-press window", async (t) => {
  const h = appHarness(t, { stored: STORED });
  await h.start();
  await h.press("start");
  await openReset(h);
  await h.press("start");
  await h.advance(DOUBLE_PRESS_MS);
  assert.deepEqual(h.writes, ["clear"]);
});

/** The running app after a reset and a fresh setup in Tallinn, accepting every suggestion. */
async function setUpAfresh(t: TestContext) {
  const h = appHarness(t, { stored: STORED });
  await h.start();
  await openReset(h);
  await h.press("start");
  h.fetch.mock.mockImplementation(async () => new Response(JSON.stringify({ results: [TALLINN] })));
  await h.press("back");
  await firstLocation(h);
  return h;
}

test("setup after a reset suggests fresh choices, not the erased ones", async (t) => {
  const h = await setUpAfresh(t);
  assert.ok(h.texts("front").includes("24 hour"));
  await h.press("ok");
  assert.ok(h.texts("front").includes("Celsius"));
  await h.press("ok");
  assert.ok(h.texts("front").includes("Orange (rec)"));
  await h.press("ok");
  assert.deepEqual(h.writes, ["clear"], "nothing saved before the review is confirmed");
});

test("setup after a reset saves a fresh profile", async (t) => {
  const h = await setUpAfresh(t);
  for (let step = 0; step < 3; step++) await h.press("ok");
  await h.press("start");
  await h.press("back"); // no tutorial
  assert.deepEqual(h.writes, ["clear", "display-v1", "location-v1"]);
  assert.equal(JSON.parse(h.saved.get("location-v1")!).country, "EE");
  assert.deepEqual(JSON.parse(h.saved.get("display-v1")!), {
    units: "c",
    ink: "orange",
    clock: "24",
    christmas: "dec24-26",
    halloween: "oct28-nov2",
  });
  assert.equal(h.scenes.at(-1)!.scene, "house");
  assert.deepEqual(h.scenes.at(-1)!.settings!.clockInk, [255, 130, 0]);
});

test("the fresh profile is read back after a relaunch", async (t) => {
  const h = await setUpAfresh(t);
  for (let step = 0; step < 3; step++) await h.press("ok");
  await h.press("start");
  await h.press("back"); // no tutorial
  await h.press("back"); // quit
  await h.advance(0);
  await h.start();
  assert.ok(!h.texts("front").includes("PRESS WHEEL"));
  assert.equal(h.scenes.at(-1)!.scene, "house");
  assert.equal(h.scenes.at(-1)!.settings!.units, "c");
});

// A reset that cannot be written.

/** The running app after a reset whose write failed. */
async function failedReset(t: TestContext) {
  const h = appHarness(t, { stored: STORED });
  await h.start();
  await openReset(h);
  h.failSave();
  await h.press("start");
  return h;
}

test("a reset that could not be written says so on the front display", async (t) => {
  const h = await failedReset(t);
  assert.deepEqual(h.texts("front"), ["RESET FAILED", "Press: reset"]);
});

test("a reset that could not be written is reported as an error", async (t) => {
  const h = await failedReset(t);
  assert.equal(h.errors.length, 1);
});

test("a reset that could not be written leaves the running profile as it was", async (t) => {
  const h = await failedReset(t);
  await h.advance(LEASE_MS + 1000);
  assert.deepEqual(h.writes, []);
  await h.press("back");
  await h.press("back");
  assert.equal(h.scenes.at(-1)!.scene, "skyline");
  assert.deepEqual(h.scenes.at(-1)!.settings!.clockInk, [255, 40, 28]);
});

test("a reset that could not be written can be tried again", async (t) => {
  const h = await failedReset(t);
  await h.press("back");
  await h.press("back");
  await openReset(h);
  h.failSave(false);
  await h.press("start");
  assert.deepEqual(h.writes, ["clear"]);
  assert.ok(h.texts("front").includes("YOUR COUNTRY"));
});
