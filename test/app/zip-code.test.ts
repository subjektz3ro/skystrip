// SPDX-License-Identifier: GPL-2.0-or-later
// The US ZIP editor in Settings: five digits set with the wheel, looked up
// once the wheel has passed the last one, and confirmed like any other place.
import assert from "node:assert/strict";
import test from "node:test";
import type { TestContext } from "node:test";
import { PREFERENCES_KEY } from "../../shared/model/preferences.ts";
import { appHarness, deferred } from "../helpers/app.ts";
import type { AppHarness } from "../helpers/app.ts";
import { airportPostcodeReply, openLocationMethod } from "../helpers/onboarding.ts";
import { PLACE } from "../helpers/weather.ts";

/**
 * From the live scene, opens Settings, the location editor and the ZIP editor,
 * on the first digit.
 */
const openZip = (h: AppHarness) => openLocationMethod(h, "zip");

/** Presses the wheel past each of the five digits, the last press looking the ZIP up. */
async function lookUp(h: AppHarness) {
  for (let digit = 0; digit < 5; digit++) await h.press("ok");
}

/** The ZIP in the last request made. */
const requestedZip = (h: AppHarness) =>
  new URL(String(h.fetch.mock.calls.at(-1)!.arguments[0])).searchParams.get("postcode");

/**
 * The running app with the ZIP editor open on a place saved without a ZIP, and
 * a postal service that fails.
 */
async function blankZipWithServiceDown(t: TestContext) {
  const h = appHarness(t, { stored: [["location-v1", JSON.stringify({ ...PLACE, zip: "" })]] });
  h.fetch.mock.mockImplementation(async () => new Response("{}", { status: 503 }));
  await h.start();
  await openZip(h);
  return h;
}

/** Types ZIP 02138 into an editor that shows 00000, and looks it up. */
async function type02138(h: AppHarness) {
  for (const digit of [0, 2, 1, 3, 8]) {
    await h.turn(digit);
    await h.press("ok");
  }
}

/** The running app on the confirmation for the airport, its ZIP looked up from the editor. */
async function confirmingAirport(t: TestContext) {
  const h = appHarness(t);
  await h.start();
  await openZip(h);
  h.fetch.mock.mockImplementation(async () => airportPostcodeReply());
  await lookUp(h);
  return h;
}

test("the wheel looks the ZIP up once it has passed the last digit", async (t) => {
  const h = await confirmingAirport(t);
  assert.equal(requestedZip(h), "60666");
  assert.ok(h.texts().includes("IS THIS YOUR LOCATION?"));
});

test("turning a digit to zero keeps it, even in front", async (t) => {
  const h = appHarness(t);
  await h.start();
  await openZip(h);
  h.fetch.mock.mockImplementation(() => deferred<Response>().promise);
  await h.turn(4); // the first digit, 6, round to 0
  await lookUp(h);
  assert.equal(requestedZip(h), "00666");
});

test("a ZIP typed from blank keeps its leading zero", async (t) => {
  const h = await blankZipWithServiceDown(t);
  await type02138(h);
  assert.equal(requestedZip(h), "02138");
});

test("a ZIP of zeros is refused without a lookup", async (t) => {
  const h = await blankZipWithServiceDown(t);
  await lookUp(h);
  assert.ok(h.texts("back").includes("Enter a valid US ZIP"));
  assert.ok(h.texts("front").includes("TRY AGAIN"), "the front shows the refusal too");
  assert.equal(h.fetch.mock.callCount(), 0);
  await h.turn();
  assert.ok(h.texts("front").includes("US ZIP ONLY"), "editing the ZIP clears the refusal");
});

test("a ZIP lookup the service fails says so", async (t) => {
  const h = await blankZipWithServiceDown(t);
  await type02138(h);
  assert.ok(h.texts("back").includes("Search unavailable; try again"));
  assert.ok(h.texts("front").includes("TRY AGAIN"), "the front shows the failure too");
});

/** The running app after a ZIP lookup answered with a page that is not JSON. */
async function answeredWithoutJson(t: TestContext) {
  const h = appHarness(t);
  await h.start();
  await openZip(h);
  h.fetch.mock.mockImplementation(async () => new Response("<html>Bad gateway</html>"));
  await lookUp(h);
  return h;
}

test("a ZIP lookup that fails unexpectedly says the location is unavailable, not the error's text", async (t) => {
  const h = await answeredWithoutJson(t);
  assert.ok(h.texts("back").includes("Location unavailable; try again"));
  assert.ok(h.texts("front").includes("TRY AGAIN"));
  assert.ok(!h.texts().some((text) => text.includes("JSON")), h.texts().join(" | "));
});

test("a ZIP lookup that fails unexpectedly is reported", async (t) => {
  const h = await answeredWithoutJson(t);
  assert.ok(
    h.errors.some((error) => String(error).includes("JSON")),
    String(h.errors),
  );
});

test("a failed ZIP lookup is not tried again by itself", async (t) => {
  const h = await blankZipWithServiceDown(t);
  await type02138(h);
  const requests = h.fetch.mock.callCount();
  await h.advance(90_000);
  assert.equal(h.fetch.mock.callCount(), requests);
});

/**
 * The running app after a failed ZIP lookup was tried again with the wheel, a
 * minute and a half later, and failed again; and how many requests came before.
 */
async function triedAgainAndFailed(t: TestContext) {
  const h = await blankZipWithServiceDown(t);
  await type02138(h);
  const requests = h.fetch.mock.callCount();
  await h.advance(90_000);
  h.fetch.mock.mockImplementation(async () => new Response("{}", { status: 404 }));
  await h.press("ok");
  return { h, requests };
}

test("pressing the wheel after a failed ZIP lookup tries it again", async (t) => {
  const { h, requests } = await triedAgainAndFailed(t);
  assert.equal(h.fetch.mock.callCount(), requests + 1);
});

test("a ZIP lookup tried again that fails again says so, and saves nothing", async (t) => {
  const { h } = await triedAgainAndFailed(t);
  assert.ok(h.texts("back").includes("Search unavailable; try again"));
  assert.ok(h.texts("front").includes("TRY AGAIN"));
  assert.deepEqual(h.writes, []);
});

test("a ZIP lookup cancelled with Back ignores its late reply", async (t) => {
  const h = appHarness(t);
  await h.start();
  await openZip(h);
  const reply = deferred<Response>();
  h.fetch.mock.mockImplementation(() => reply.promise);
  await lookUp(h);
  await h.press("back"); // cancels the lookup
  reply.resolve(airportPostcodeReply());
  await h.advance(1);
  await h.turn(); // any input redraws whatever screen the app is now on
  assert.ok(!h.texts().includes("IS THIS YOUR LOCATION?"));
  assert.deepEqual(h.writes, []);
  assert.equal(h.saved.get("location-v1"), JSON.stringify(PLACE));
});

/** The running app on the confirmation for the airport, whose save has just failed. */
async function airportNotSaved(t: TestContext) {
  const h = await confirmingAirport(t);
  h.failSave();
  await h.press("ok");
  return h;
}

test("a place that could not be saved stays up to be confirmed again", async (t) => {
  const h = await airportNotSaved(t);
  assert.ok(h.texts().includes("IS THIS YOUR LOCATION?"), "a failed save must not dismiss the confirmation");
});

test("a place that could not be saved says so", async (t) => {
  const h = await airportNotSaved(t);
  assert.ok(h.texts("back").includes("Location could not be saved"));
  assert.ok(h.texts("front").includes("NOT SAVED"), "the front shows the failure too");
});

test("a place that could not be saved is saved, once, when confirmed again", async (t) => {
  const h = await airportNotSaved(t);
  h.failSave(false);
  await h.press("ok");
  assert.equal(h.writes.filter((key) => key === "location-v1").length, 1);
});

test("a place that could not be saved leaves the saved place and its weather as they were", async (t) => {
  const h = await confirmingAirport(t);
  const saved = h.saved.get("location-v1");
  h.failSave();
  await h.press("ok");
  assert.equal(h.saved.get("location-v1"), saved);
  assert.equal(h.fetchWeather.mock.callCount(), 1, "no weather is fetched for the new place");
});

test("backing out of the ZIP editor leaves everything saved as it was", async (t) => {
  const h = appHarness(t);
  await h.start();
  await openZip(h);
  assert.ok(h.texts().includes("SET YOUR US ZIP CODE"));
  for (let screen = 0; screen < 3; screen++) await h.press("back"); // the editor, the location menu, Settings
  assert.deepEqual(h.writes, []);
  assert.equal(h.saved.get("location-v1"), JSON.stringify(PLACE));
  assert.equal(h.saved.has(PREFERENCES_KEY), false);
});
