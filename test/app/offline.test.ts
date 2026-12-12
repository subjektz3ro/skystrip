// SPDX-License-Identifier: GPL-2.0-or-later
// When the weather can't be fetched, the scene names the cause: the bar is off
// Wi-Fi, its Wi-Fi has no internet, or the weather service failed. Off Wi-Fi,
// the app asks the bar each minute instead of polling, and fetches the weather
// as soon as the bar is back.
import assert from "node:assert/strict";
import test from "node:test";
import type { TestContext } from "node:test";
import { MINUTE } from "../../shared/util/time.ts";
import { appHarness, weather } from "../helpers/app.ts";
import type { AppHarness } from "../helpers/app.ts";
import { openLocationMethod, openLocationSearch, typeQuery } from "../helpers/onboarding.ts";

/** How the weather client reports a name lookup the firmware could not make. */
const LOOKUP_FAILED = "Open-Meteo: DNS error";

/** Makes every weather poll fail with `message`. */
function failWeather(h: AppHarness, message: string): void {
  h.fetchWeather.mock.mockImplementation(async () => {
    throw new Error(message);
  });
}

/** Lets weather polls succeed again, in fair weather at the time of each. */
function restoreWeather(h: AppHarness): void {
  h.fetchWeather.mock.mockImplementation(async () => weather());
}

/** The running app after its first weather poll failed with `message`, the bar answering `wifi`. */
async function failedFirstPoll(t: TestContext, message: string, wifi: boolean | "fail") {
  const h = appHarness(t);
  failWeather(h, message);
  h.setWifi(wifi);
  await h.start();
  await h.advance(1000);
  return h;
}

test("off Wi-Fi, a failed weather poll shows NO WI-FI and how to reconnect", async (t) => {
  const h = await failedFirstPoll(t, LOOKUP_FAILED, false);
  assert.ok(h.texts("front").includes("NO WI-FI"), h.texts("front").join(" | "));
  assert.ok(h.texts("front").includes("Start: retry"));
  assert.ok(h.texts("back").includes("Bar is not on Wi-Fi"), h.texts("back").join(" | "));
  assert.ok(h.texts("back").includes("Reconnect it in the bar's settings"));
});

test("on Wi-Fi, a failed name lookup shows NO INTERNET", async (t) => {
  const h = await failedFirstPoll(t, LOOKUP_FAILED, true);
  assert.ok(h.texts("front").includes("NO INTERNET"), h.texts("front").join(" | "));
  assert.ok(h.texts("back").includes("Bar can't reach the internet"));
});

test("on Wi-Fi, a refused weather request names the service", async (t) => {
  const h = await failedFirstPoll(t, "Open-Meteo unavailable (503)", true);
  assert.ok(h.texts("front").includes("NO WEATHER"), h.texts("front").join(" | "));
  assert.ok(h.texts("back").includes("Weather service unavailable"), h.texts("back").join(" | "));
});

test("when the bar can't say, a failed lookup reads as no internet and polling goes on", async (t) => {
  const h = await failedFirstPoll(t, LOOKUP_FAILED, "fail");
  assert.ok(h.texts("front").includes("NO INTERNET"), h.texts("front").join(" | "));
  assert.ok(h.errors.some((error) => String(error).includes("Wi-Fi status unavailable (503)")));
  const polls = h.fetchWeather.mock.callCount();
  await h.advance(MINUTE);
  assert.equal(h.fetchWeather.mock.callCount(), polls + 1, "polled again after the usual minute");
});

test("while an older scene shows, the age line names the missing Wi-Fi", async (t) => {
  const h = appHarness(t);
  await h.start();
  await h.advance(1000);
  failWeather(h, LOOKUP_FAILED);
  h.setWifi(false);
  await h.advance(15 * MINUTE);
  assert.ok(h.texts("back").includes("No Wi-Fi: weather 15m old"), h.texts("back").join(" | "));
  assert.ok(!h.texts("front").includes("NO WI-FI"), "the scene stays while its reading is fresh");
});

test("off Wi-Fi, SkyStrip asks the bar each minute instead of polling, and fetches as soon as it is back", async (t) => {
  const h = await failedFirstPoll(t, LOOKUP_FAILED, false);
  const polls = h.fetchWeather.mock.callCount();
  const asks = h.wifiChecks();
  await h.advance(5 * MINUTE);
  assert.equal(h.fetchWeather.mock.callCount(), polls, "no weather poll while the bar is off Wi-Fi");
  assert.ok(h.wifiChecks() - asks >= 4, `asked ${h.wifiChecks() - asks} times`);
  h.setWifi(true);
  restoreWeather(h);
  await h.advance(MINUTE + 1000);
  assert.equal(h.fetchWeather.mock.callCount(), polls + 1);
  assert.ok(!h.texts("front").includes("NO WI-FI"), h.texts("front").join(" | "));
});

/** The running app at a place the warnings service covers, whose feed answers until `feed.down`. */
async function coveredPlace(t: TestContext) {
  const h = appHarness(t);
  h.metadata.mock.mockImplementation(() => ({ coverage: true, timezone: "America/Chicago" }));
  const feed = { down: false };
  h.fetch.mock.mockImplementation(async () => {
    if (feed.down) throw new Error("DNS error");
    return new Response(JSON.stringify({ features: [] }));
  });
  return { h, feed };
}

test("a failed warnings poll off Wi-Fi shows the problem before the next weather poll", async (t) => {
  const { h, feed } = await coveredPlace(t);
  await h.start();
  await h.advance(1000);
  feed.down = true;
  h.setWifi(false);
  await h.advance(3 * MINUTE + 1000);
  assert.ok(h.texts("back").includes("No Wi-Fi: weather 3m old"), h.texts("back").join(" | "));
  assert.equal(h.fetchWeather.mock.callCount(), 1, "the weather poll is not due yet");
});

test("a warnings poll that succeeds while a problem shows clears it and polls the weather at once", async (t) => {
  const { h } = await coveredPlace(t);
  failWeather(h, LOOKUP_FAILED);
  await h.start();
  // The first weather poll found no internet; the warnings poll on the first tick gets through.
  restoreWeather(h);
  await h.advance(2000);
  assert.equal(h.fetchWeather.mock.callCount(), 2, "polled again at once, not a minute later");
  assert.ok(!h.texts("front").includes("NO INTERNET"), h.texts("front").join(" | "));
});

test("quitting off Wi-Fi asks the bar nothing more", async (t) => {
  const h = await failedFirstPoll(t, LOOKUP_FAILED, false);
  await h.press("back");
  await h.advance(1000);
  const asks = h.wifiChecks();
  await h.advance(3 * MINUTE);
  assert.equal(h.wifiChecks(), asks);
  assert.equal(h.intervals(), 0);
});

// Location setup names the cause the same way.

/** The running app with every location lookup failing at DNS, the bar answering `wifi`. */
async function lookupsFail(t: TestContext, wifi: boolean) {
  const h = appHarness(t);
  await h.start();
  await h.advance(1000);
  h.fetch.mock.mockImplementation(async () => {
    throw new Error("DNS error");
  });
  h.setWifi(wifi);
  return h;
}

test("a ZIP lookup off Wi-Fi says the bar is not on Wi-Fi", async (t) => {
  const h = await lookupsFail(t, false);
  await openLocationMethod(h, "zip");
  // The wheel passes the saved place's five digits, and the last press looks the ZIP up.
  for (let digit = 0; digit < 5; digit++) await h.press("ok");
  assert.ok(h.texts("front").includes("NO WI-FI"), h.texts("front").join(" | "));
  assert.ok(h.texts("back").includes("Bar is not on Wi-Fi"), h.texts("back").join(" | "));
});

test("a city search without internet says so", async (t) => {
  const h = await lookupsFail(t, true);
  await openLocationSearch(h, "GB");
  await typeQuery(h, "LO");
  await h.press("start");
  assert.ok(h.texts("front").includes("NO INTERNET"), h.texts("front").join(" | "));
  assert.ok(h.texts("back").includes("Bar can't reach the internet"), h.texts("back").join(" | "));
});

test("an automatic location off Wi-Fi says so", async (t) => {
  const h = await lookupsFail(t, false);
  await openLocationMethod(h, "auto");
  assert.ok(h.texts("front").includes("NO WI-FI"), h.texts("front").join(" | "));
  assert.ok(!h.texts("front").includes("NO LOCATION"));
  assert.ok(h.texts("back").includes("Bar is not on Wi-Fi"), h.texts("back").join(" | "));
});

test("a mistyped ZIP is never blamed on the Wi-Fi, and the bar isn't asked", async (t) => {
  const h = await lookupsFail(t, false);
  await openLocationMethod(h, "zip");
  // Each digit of the saved 60666 is turned round to 0, and a ZIP of zeros is
  // refused without a lookup.
  for (const turns of [4, 0, 4, 4, 4]) {
    await h.turn(turns);
    await h.press("ok");
  }
  assert.ok(h.texts("back").includes("Enter a valid US ZIP"), h.texts("back").join(" | "));
  assert.equal(h.wifiChecks(), 0);
});
