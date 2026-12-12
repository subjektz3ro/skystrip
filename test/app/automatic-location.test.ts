// SPDX-License-Identifier: GPL-2.0-or-later
// Automatic location in Settings: BUSY's weather service names the bar's
// approximate place, which is confirmed like any other, and what the screen
// says when the service cannot answer.
import assert from "node:assert/strict";
import test from "node:test";
import type { TestContext } from "node:test";
import { appHarness, deferred } from "../helpers/app.ts";
import type { AppHarness } from "../helpers/app.ts";
import { openLocationMethod } from "../helpers/onboarding.ts";

/**
 * The location service's answer: a place on the equator named "Fixture town",
 * with the weather there now. `headers` are added to the reply's own.
 */
function serviceReply(headers: Record<string, string> = {}) {
  const body = {
    location: { latitude: 0, longitude: 0, utc_offset_seconds: 0, name: "Fixture town" },
    current: {
      time: new Date(Date.now()).toISOString().slice(0, 19) + "Z",
      temperature: 10,
      is_day: true,
      weather_code: 0,
    },
    hourly: [],
  };
  return Response.json(body, { headers });
}

/**
 * From the live scene, opens Settings and the location editor, and asks for the
 * place automatically.
 */
const findAutomatically = (h: AppHarness) => openLocationMethod(h, "auto");

/** The running app on the confirmation for the place the service named. */
async function confirmingFoundPlace(t: TestContext) {
  const h = appHarness(t);
  h.fetch.mock.mockImplementation(async () => serviceReply());
  await h.start();
  await findAutomatically(h);
  return h;
}

test("automatic location says it is finding the place while it asks", async (t) => {
  const h = appHarness(t);
  h.fetch.mock.mockImplementation(() => deferred<Response>().promise);
  await h.start();
  await findAutomatically(h);
  assert.ok(h.texts().includes("FINDING..."));
});

test("automatic location left with the wheel ignores its late answer", async (t) => {
  const h = appHarness(t);
  const answer = deferred<Response>();
  h.fetch.mock.mockImplementation(() => answer.promise);
  await h.start();
  await findAutomatically(h);
  await h.press("ok"); // back to the location menu, cancelling the request
  answer.resolve(serviceReply());
  await h.advance(1);
  await h.turn(); // any input redraws whatever screen the app is now on
  assert.ok(h.texts().includes("FIND YOUR LOCATION"));
  assert.deepEqual(h.writes, []);
});

test("the place found automatically is named on the front display, to be confirmed", async (t) => {
  const h = await confirmingFoundPlace(t);
  assert.ok(h.texts("front").includes("Fixture town"));
  assert.deepEqual(h.writes, []);
});

test("the place found automatically is saved once confirmed", async (t) => {
  const h = await confirmingFoundPlace(t);
  await h.press("ok");
  assert.equal(JSON.parse(h.saved.get("location-v1")!).name, "Fixture town");
});

test("the place found automatically is confirmed under the usual question", async (t) => {
  const h = await confirmingFoundPlace(t);
  assert.ok(h.texts("back").includes("IS THIS YOUR LOCATION?"));
});

test("the emulator's canned sample is confirmed under a heading that says so", async (t) => {
  const h = appHarness(t);
  h.fetch.mock.mockImplementation(async () => serviceReply({ "x-emulator": "canned" }));
  await h.start();
  await findAutomatically(h);
  assert.ok(h.texts("back").includes("EMULATOR SAMPLE"));
});

// When the service cannot answer.

/** The running app after automatic location found no network at all. */
async function failedUnexpectedly(t: TestContext) {
  const h = appHarness(t);
  h.fetch.mock.mockImplementation(async () => {
    throw new TypeError("fetch failed: getaddrinfo ENOTFOUND apps-api.busy.app");
  });
  await h.start();
  await findAutomatically(h);
  return h;
}

test("an automatic location that fails unexpectedly says the location is unavailable, not the error's text", async (t) => {
  const h = await failedUnexpectedly(t);
  assert.ok(h.texts().includes("Location unavailable; try again"));
  assert.ok(!h.texts().some((text) => text.includes("ENOTFOUND")), h.texts().join(" | "));
});

test("an automatic location that fails unexpectedly is reported", async (t) => {
  const h = await failedUnexpectedly(t);
  assert.ok(
    h.errors.some((error) => String(error).includes("ENOTFOUND")),
    String(h.errors),
  );
});

test("the location service's own explanation of a refusal is shown as it is", async (t) => {
  const h = appHarness(t);
  h.fetch.mock.mockImplementation(async () => new Response("{}", { status: 403 }));
  await h.start();
  await findAutomatically(h);
  assert.ok(h.texts().includes("BUSY weather access unavailable"));
});
