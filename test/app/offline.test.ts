// SPDX-License-Identifier: GPL-2.0-or-later
// When the weather can't be fetched, the scene names the cause: the bar is off
// Wi-Fi, still joining it, on a Wi-Fi without internet, or the weather service
// failed. Off Wi-Fi, the app asks the bar each minute instead of polling, and
// every few seconds while the bar is joining; it fetches the weather as soon as
// the bar is on.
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
async function failedFirstPoll(t: TestContext, message: string, wifi: boolean | "joining" | "fail") {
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

test("off Wi-Fi, WeatherStrip asks the bar each minute instead of polling, and fetches as soon as it is back", async (t) => {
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

// A bar that has just started is still joining Wi-Fi when the first poll goes
// out, and one that lost its router for a few seconds is rejoining.

test("while the bar is joining Wi-Fi, the scene says so and gives no reconnect advice", async (t) => {
  const h = await failedFirstPoll(t, LOOKUP_FAILED, "joining");
  assert.ok(h.texts("front").includes("JOINING WI-FI"), h.texts("front").join(" | "));
  assert.ok(!h.texts("front").includes("NO WI-FI"));
  assert.ok(h.texts("back").includes("Bar is joining Wi-Fi"), h.texts("back").join(" | "));
  assert.ok(!h.texts("back").includes("Reconnect it in the bar's settings"));
  assert.ok(
    h.texts("back").some((text) => text.endsWith("Retries by itself.")),
    h.texts("back").join(" | "),
  );
});

test("a joining bar is asked again within seconds, and the weather is fetched as soon as it is on", async (t) => {
  const h = await failedFirstPoll(t, LOOKUP_FAILED, "joining");
  const polls = h.fetchWeather.mock.callCount();
  const asks = h.wifiChecks();
  await h.advance(6000);
  assert.ok(h.wifiChecks() > asks, "asked again within six seconds");
  assert.equal(h.fetchWeather.mock.callCount(), polls, "no weather poll before the bar is on Wi-Fi");
  h.setWifi(true);
  restoreWeather(h);
  await h.advance(7000);
  assert.equal(h.fetchWeather.mock.callCount(), polls + 1);
  assert.ok(!h.texts("front").includes("JOINING WI-FI"), h.texts("front").join(" | "));
});

test("a bar that is still joining after a minute is asked once a minute", async (t) => {
  const h = await failedFirstPoll(t, LOOKUP_FAILED, "joining");
  await h.advance(MINUTE + 10_000);
  const asks = h.wifiChecks();
  await h.advance(5 * MINUTE);
  const asked = h.wifiChecks() - asks;
  assert.ok(asked >= 4 && asked <= 6, `asked ${asked} times in five minutes`);
});

test("a bar that gives up joining reads as off Wi-Fi", async (t) => {
  const h = await failedFirstPoll(t, LOOKUP_FAILED, "joining");
  h.setWifi(false);
  await h.advance(7000);
  assert.ok(h.texts("front").includes("NO WI-FI"), h.texts("front").join(" | "));
  assert.ok(h.texts("back").includes("Reconnect it in the bar's settings"), h.texts("back").join(" | "));
});

test("a bar that drops off Wi-Fi and starts rejoining is asked again within seconds", async (t) => {
  const h = await failedFirstPoll(t, LOOKUP_FAILED, false);
  await h.advance(2 * MINUTE);
  h.setWifi("joining");
  await h.advance(MINUTE + 1000);
  assert.ok(h.texts("front").includes("JOINING WI-FI"), h.texts("front").join(" | "));
  const asks = h.wifiChecks();
  await h.advance(6000);
  assert.ok(h.wifiChecks() > asks, "asked again within six seconds of starting to rejoin");
});

test("while an older scene shows, the age line says the bar is joining", async (t) => {
  const h = appHarness(t);
  await h.start();
  await h.advance(1000);
  failWeather(h, LOOKUP_FAILED);
  h.setWifi("joining");
  await h.advance(15 * MINUTE);
  assert.ok(h.texts("back").includes("Joining Wi-Fi: weather 15m old"), h.texts("back").join(" | "));
});

// Firmware 1.5.1 can run out of sockets while it stays on Wi-Fi, after which
// no name lookup succeeds until the bar restarts.

test("when no internet lasts, the rear says a restart may fix it", async (t) => {
  const h = await failedFirstPoll(t, LOOKUP_FAILED, true);
  assert.ok(
    h.texts("back").some((text) => text.endsWith("Retries by itself.")),
    h.texts("back").join(" | "),
  );
  assert.ok(!h.texts("back").includes("Restarting the bar may fix it"));
  await h.advance(16 * MINUTE);
  assert.ok(h.texts("front").includes("NO INTERNET"), h.texts("front").join(" | "));
  assert.ok(h.texts("back").includes("Restarting the bar may fix it"), h.texts("back").join(" | "));
});

test("the restart advice goes when the weather is back, and returns when a new failure lasts", async (t) => {
  const h = await failedFirstPoll(t, LOOKUP_FAILED, true);
  await h.advance(16 * MINUTE);
  restoreWeather(h);
  await h.advance(16 * MINUTE);
  assert.ok(!h.texts("front").includes("NO INTERNET"), h.texts("front").join(" | "));
  failWeather(h, LOOKUP_FAILED);
  await h.advance(3 * 60 * MINUTE);
  assert.ok(h.texts("front").includes("NO INTERNET"), h.texts("front").join(" | "));
  assert.ok(h.texts("back").includes("Restarting the bar may fix it"), h.texts("back").join(" | "));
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
async function lookupsFail(t: TestContext, wifi: boolean | "joining") {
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

test("a ZIP lookup while the bar is joining Wi-Fi says so", async (t) => {
  const h = await lookupsFail(t, "joining");
  await openLocationMethod(h, "zip");
  for (let digit = 0; digit < 5; digit++) await h.press("ok");
  assert.ok(h.texts("front").includes("JOINING WI-FI"), h.texts("front").join(" | "));
  assert.ok(h.texts("back").includes("Bar is joining Wi-Fi"), h.texts("back").join(" | "));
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
