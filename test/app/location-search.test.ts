// SPDX-License-Identifier: GPL-2.0-or-later
// Finding a place by city or postal code, through the whole app: typing a
// query, choosing from the matches, and confirming the place, in first-run
// setup and from Settings.
import assert from "node:assert/strict";
import test from "node:test";
import type { TestContext } from "node:test";
import { countryIndex } from "../../shared/location/names.ts";
import { FIRST_LETTER, LETTERS } from "../../shared/app/location-entry.ts";
import { DEFAULT_PREFERENCES } from "../../shared/model/preferences.ts";
import { appHarness, deferred } from "../helpers/app.ts";
import type { AppHarness } from "../helpers/app.ts";
import {
  firstLocation,
  LONDON,
  openLocationSearch,
  reviewSetup,
  SYDNEY,
  TALLINN,
  toSetting,
  typeQuery,
} from "../helpers/onboarding.ts";
import cases from "../fixtures/postal.json" with { type: "json" };
import { searchProblemText } from "../../shared/location/search.ts";

/** The postal service's reply for an Estonian postcode in central Tallinn. */
const ee = cases.find((c) => c.country === "EE" && c.query === "10314")!;

/** A US place the city search finds by the same name as Tallinn. */
const STATEN_ISLAND = {
  ...TALLINN,
  name: "Staten Island fixture",
  country_code: "US",
  latitude: 40.58,
  longitude: -74.16,
  timezone: "America/New_York",
};

/** A network that answers every search with these geocoding matches. */
function answering(h: AppHarness, ...results: object[]) {
  h.fetch.mock.mockImplementation(async () => new Response(JSON.stringify({ results })));
}

/** The running app with Settings' worldwide search open, nothing typed. */
async function launchSearch(t: TestContext) {
  const h = appHarness(t);
  await h.start();
  await openLocationSearch(h);
  return h;
}

/**
 * The running app on the confirmation for Sydney, chosen from a worldwide
 * search that also found London.
 */
async function confirmingSydney(t: TestContext) {
  const h = appHarness(t, { stored: [["display-v1", JSON.stringify({ ...DEFAULT_PREFERENCES, ink: "pink" })]] });
  await h.start();
  await openLocationSearch(h);
  await typeQuery(h, "SYD");
  answering(h, LONDON, SYDNEY);
  await h.press("start");
  await h.turn();
  await h.press("ok");
  return h;
}

// Typing a query.

test("the location editor opens on the worldwide search", async (t) => {
  const h = appHarness(t);
  await h.start();
  await h.press("ok");
  await h.turn(toSetting("location"));
  await h.press("ok");
  assert.ok(h.texts("front").includes("WORLD SEARCH"));
});

test("the search screen shows the characters either side of the one chosen", async (t) => {
  const h = await launchSearch(t);
  assert.deepEqual(
    [...h.visible.values()].filter((e) => e.id.startsWith("character-") && e.type === "text").map((e) => e.text),
    ["8", "9", "A", "B", "C"],
  );
});

test("the characters wrap from the digits round to the space", async (t) => {
  const h = await launchSearch(t);
  await h.turn(-FIRST_LETTER);
  assert.ok(h.onBar("character-2")[0]?.text === "0", "the first character");
  await h.turn(-1);
  assert.ok(
    h.texts().some((text) => text.includes("[SPACE]")),
    "the last",
  );
});

test("a space can be typed", async (t) => {
  const h = await launchSearch(t);
  await h.turn(LETTERS.indexOf(" ") - FIRST_LETTER);
  await h.press("ok");
  assert.ok(h.texts("front").includes(" "));
});

test("Start with fewer than two characters typed says so on the front display", async (t) => {
  const h = await launchSearch(t);
  await h.press("start");
  assert.ok(h.texts("front").includes("2+ LETTERS"));
});

test("a search that finds nothing says so on the front display", async (t) => {
  const h = await launchSearch(t);
  await typeQuery(h, "AB");
  h.fetch.mock.mockImplementation(async () => new Response("{}"));
  await h.press("start");
  assert.ok(h.texts("front").includes("NO MATCHES"));
});

test("Back deletes the typed characters one at a time, then leaves the search", async (t) => {
  const h = await launchSearch(t);
  await typeQuery(h, "AB");
  await h.press("back");
  assert.ok(h.texts("front").includes("A"));
  await h.press("back");
  await h.press("back");
  assert.deepEqual(h.texts("front"), ["LOCATION 1/4", "WORLD SEARCH"]);
});

test("choosing and typing characters asks nothing of the network", async (t) => {
  const h = await launchSearch(t);
  for (let i = 0; i < 30; i++) await h.turn();
  await h.press("ok");
  await h.turn(-15);
  await h.press("ok");
  assert.equal(h.fetch.mock.callCount(), 0);
});

test("searching for a place writes nothing until one is confirmed", async (t) => {
  const h = await confirmingSydney(t);
  assert.ok(h.texts().includes("IS THIS YOUR LOCATION?"));
  assert.deepEqual(h.writes, []);
});

// City searches.

test("a worldwide city search offers every match to choose from", async (t) => {
  const h = await launchSearch(t);
  await typeQuery(h, "SYD");
  answering(h, LONDON, SYDNEY);
  await h.press("start");
  assert.ok(h.texts().includes("CHOOSE YOUR LOCATION"));
  assert.ok(h.texts("front").includes("1/2 MATCH"));
});

test("a city search within a country asks the service for that country alone", async (t) => {
  const h = appHarness(t, { setup: true });
  await h.start();
  answering(h, STATEN_ISLAND, TALLINN);
  await firstLocation(h, "EE", "TAL");
  assert.match(String(h.fetch.mock.calls[0].arguments[0]), /countryCode=EE/);
});

test("a city search within a country offers no match from elsewhere", async (t) => {
  const h = appHarness(t, { setup: true });
  await h.start();
  answering(h, STATEN_ISLAND, TALLINN);
  await firstLocation(h, "EE", "TAL");
  assert.ok(!h.texts().some((text) => text.includes("Staten")));
  await reviewSetup(h);
  await h.press("start");
  assert.equal(JSON.parse(h.saved.get("location-v1")!).country, "EE", "the first match was Tallinn");
});

test("a city search's own explanation of a failure is shown as it is", async (t) => {
  const h = await launchSearch(t);
  await typeQuery(h, "AB");
  h.fetch.mock.mockImplementation(async () => new Response("{}"));
  await h.press("start");
  assert.ok(h.texts().includes("No matches; try a nearby city"));
});

/** The running app after a city search for "LON" found no network at all. */
async function searchFailedUnexpectedly(t: TestContext) {
  const h = await launchSearch(t);
  await typeQuery(h, "LON");
  h.fetch.mock.mockImplementation(async () => {
    throw new TypeError("fetch failed: socket hang up");
  });
  await h.press("start");
  return h;
}

test("a city search that fails unexpectedly says the search is unavailable, not the error's text", async (t) => {
  const h = await searchFailedUnexpectedly(t);
  assert.ok(h.texts().includes(searchProblemText("unavailable")), h.texts().join(" | "));
  assert.ok(!h.texts().some((text) => text.includes("socket hang up")), h.texts().join(" | "));
});

test("a city search that fails unexpectedly is reported", async (t) => {
  const h = await searchFailedUnexpectedly(t);
  assert.ok(
    h.errors.some((error) => String(error).includes("socket hang up")),
    String(h.errors),
  );
});

test("a city search cancelled with Back ignores its late reply", async (t) => {
  const h = appHarness(t);
  await h.start();
  await openLocationSearch(h, "GB");
  await typeQuery(h, "LON");
  const reply = deferred<Response>();
  h.fetch.mock.mockImplementation(() => reply.promise);
  await h.press("start");
  await h.press("back"); // cancels the search, keeping the query
  reply.resolve(new Response(JSON.stringify({ results: [LONDON] })));
  await h.advance(1);
  await h.turn(); // any input redraws whatever screen the app is now on
  assert.ok(h.texts("front").includes("LON"), "still on the search screen, with the query");
  assert.ok(!h.texts().includes("CHOOSE YOUR LOCATION"));
  assert.deepEqual(h.writes, []);
});

// Postal searches.

test("a postal code searched worldwide asks for its country first, without a request", async (t) => {
  const h = await launchSearch(t);
  await typeQuery(h, "10312");
  await h.press("start");
  assert.ok(h.texts("front").includes("POST COUNTRY"));
  assert.equal(h.fetch.mock.callCount(), 0);
});

test("Back from the postal code's country keeps the code typed", async (t) => {
  const h = await launchSearch(t);
  await typeQuery(h, "10312");
  await h.press("start");
  await h.press("back");
  assert.ok(h.texts("front").includes("10312"));
  assert.equal(h.fetch.mock.callCount(), 0);
});

/**
 * Searches worldwide for postal code 10312, naming Great Britain as its
 * country; the service answers with a US place.
 */
async function postalSearchInBritain(t: TestContext) {
  const h = await launchSearch(t);
  await typeQuery(h, "10312");
  await h.press("start");
  await h.turn(countryIndex("GB") - 1);
  answering(h, { ...TALLINN, country_code: "US" });
  await h.press("ok");
  return h;
}

test("a postal search goes to the country named for it", async (t) => {
  const h = await postalSearchInBritain(t);
  assert.match(String(h.fetch.mock.calls[0].arguments[0]), /countrycode=GB/);
});

test("a postal match from another country is not offered", async (t) => {
  const h = await postalSearchInBritain(t);
  assert.ok(h.texts("front").includes("NO MATCHES"));
  assert.deepEqual(h.writes, []);
});

/**
 * First-run setup that has found Tallinn's 10314 in Estonia, standing on the
 * first preference step.
 */
async function foundEstonianPostcode(t: TestContext) {
  const h = appHarness(t, { setup: true });
  await h.start();
  h.fetch.mock.mockImplementation(async () => Response.json(ee.response));
  await firstLocation(h, "EE", "10314");
  return h;
}

test("a postcode found in first-run setup leads on to the preferences, saving nothing yet", async (t) => {
  const h = await foundEstonianPostcode(t);
  assert.ok(h.texts("front").includes("CLOCK FORMAT"));
  assert.deepEqual(h.writes, []);
});

test("a place found by postcode is saved with the match's name, country and position", async (t) => {
  const h = await foundEstonianPostcode(t);
  await reviewSetup(h);
  await h.press("start");
  const place = JSON.parse(h.saved.get("location-v1")!);
  assert.equal(place.name, "Tallinn, EE");
  assert.equal(place.country, "EE");
  assert.equal(place.lat, ee.response.features[0].geometry.coordinates[1]);
});

test("a postcode is found with one request", async (t) => {
  const h = await foundEstonianPostcode(t);
  await reviewSetup(h);
  await h.press("start");
  assert.equal(h.fetch.mock.callCount(), 1);
});

test("a place found by postcode outside the US is given Celsius", async (t) => {
  const h = await foundEstonianPostcode(t);
  await reviewSetup(h);
  await h.press("start");
  assert.equal(JSON.parse(h.saved.get("display-v1")!).units, "c");
});

test("a postcode search cancelled in setup ignores its late reply", async (t) => {
  const h = appHarness(t, { setup: true });
  await h.start();
  await h.press("ok");
  await h.turn(countryIndex("EE") - 1);
  await h.press("ok");
  await typeQuery(h, "10314");
  const pending = deferred<Response>();
  h.fetch.mock.mockImplementation(() => pending.promise);
  await h.press("start");
  await h.press("back"); // cancels the search
  for (let i = 0; i < 7; i++) await h.press("back"); // back to the welcome card
  pending.resolve(Response.json(ee.response));
  await h.advance(1);
  await h.turn(); // any input redraws whatever screen the app is now on
  assert.ok(h.texts("front").includes("PRESS WHEEL"));
  assert.deepEqual(h.writes, []);
});

// Confirming the place.

test("a place outside US warning coverage says so before it is saved", async (t) => {
  const h = await confirmingSydney(t);
  assert.ok(h.texts().includes("Local warnings not available"));
});

test("the place being confirmed has no weather fetched for it yet", async (t) => {
  const h = await confirmingSydney(t);
  assert.equal(h.fetchWeather.mock.callCount(), 1, "only the saved place's");
});

test("Back from the confirmation returns to the matches", async (t) => {
  const h = await confirmingSydney(t);
  await h.press("back");
  assert.ok(h.texts().includes("CHOOSE YOUR LOCATION"));
});

test("replacing a saved place asks to save it", async (t) => {
  const h = await launchSearch(t);
  await typeQuery(h, "TAL");
  answering(h, TALLINN);
  await h.press("start");
  await h.press("ok");
  assert.deepEqual(h.texts("front"), ["SAVE LOCATION?", "Tallinn fixture, EE"]);
});

test("a place that could not be saved says so", async (t) => {
  const h = await confirmingSydney(t);
  h.failSave();
  await h.press("ok");
  assert.ok(h.texts("back").includes("Location could not be saved"));
  assert.ok(h.texts("front").includes("NOT SAVED"), "the front shows the failure too");
});

test("a place that could not be saved can be saved again from the same screen", async (t) => {
  const h = await confirmingSydney(t);
  h.failSave();
  await h.press("ok");
  h.failSave(false);
  await h.press("ok");
  assert.deepEqual(h.writes, ["location-v1"]);
});

test("a place saved from Settings is written alone, leaving the preferences as they were", async (t) => {
  const h = await confirmingSydney(t);
  await h.press("ok");
  assert.deepEqual(h.writes, ["location-v1"]);
  assert.equal(JSON.parse(h.saved.get("location-v1")!).country, "AU");
  assert.equal(JSON.parse(h.saved.get("display-v1")!).ink, "pink");
});

test("a place saved from Settings returns there, saying so", async (t) => {
  const h = await launchSearch(t);
  await typeQuery(h, "TAL");
  answering(h, TALLINN);
  await h.press("start");
  await h.press("ok");
  await h.press("ok");
  assert.deepEqual(h.texts("front"), ["LOCATION SAVED", "Tallinn fixture, EE"]);
  assert.deepEqual(h.hints(), ["hint-back-1"], "Back remains available");
});

test("closing Settings shows the scene at the new place", async (t) => {
  const h = await confirmingSydney(t);
  await h.press("ok");
  await h.press("back");
  assert.equal(h.scenes.at(-1)!.latitude, SYDNEY.latitude);
});

test("a place found by city search keeps its time zone for the next launch", async (t) => {
  const h = await confirmingSydney(t);
  await h.press("ok");
  await h.press("back");
  await h.press("back");
  await h.advance(0);
  await h.start();
  assert.equal(h.fetchWeather.mock.calls.at(-1)!.arguments[0]!.timezone, "Australia/Sydney");
});
