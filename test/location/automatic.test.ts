// SPDX-License-Identifier: GPL-2.0-or-later
// Automatic location: what is kept of the BUSY weather service's reply, and
// the one signed request that fetches it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { discoverLocation, parseLocation } from "../../shared/location/automatic.ts";
import { storedPlace } from "../../shared/location/saved-place.ts";

// A public airport fixture, not anyone's home.
const AIRPORT = { lat: 41.9742, lon: -87.9073 };

/** The service's reply for the airport, named "Chicago". */
function locationPayload(name = "Chicago") {
  return {
    location: { latitude: AIRPORT.lat, longitude: AIRPORT.lon, name, utc_offset_seconds: -6 * 3600 },
  };
}

test("automatic location keeps the service's name and coordinates", () => {
  assert.deepEqual(parseLocation(locationPayload()), { zip: "", name: "Chicago", lat: AIRPORT.lat, lon: AIRPORT.lon });
});

test("an automatic location without a name is named by its coordinates", () => {
  assert.equal(parseLocation(locationPayload("")).name, "42.0, -87.9");
});

test("an automatic location's accented letters are folded to ones the bar can draw", () => {
  assert.equal(parseLocation(locationPayload("Zürich, Zürich, CH")).name, "Zurich, Zurich, CH");
});

/** 92 characters as the service sends it, and 108 once each "ß" is written "ss". */
const LONGER_ONCE_FOLDED = "Großstraße".repeat(8) + ", Bayern, DE";

test("an automatic location whose name is too long to save is named by its coordinates", () => {
  assert.equal(parseLocation(locationPayload("x".repeat(100))).name, "x".repeat(100), "100 characters are kept");
  assert.equal(parseLocation(locationPayload("x".repeat(101))).name, "42.0, -87.9", "101 are not");
  assert.equal(parseLocation(locationPayload(LONGER_ONCE_FOLDED)).name, "42.0, -87.9", "the folded length counts");
});

test("an automatic location named by its coordinates still keeps the country the service named", () => {
  const place = parseLocation(locationPayload("x".repeat(90) + ", Illinois, US"));
  assert.deepEqual([place.name, place.country], ["42.0, -87.9", "US"]);
});

test("every place automatic location offers can be saved and read back unchanged", () => {
  const names = [
    "Chicago, Illinois, US",
    "",
    "Zürich, Zürich, CH",
    "x".repeat(100),
    "x".repeat(101),
    LONGER_ONCE_FOLDED,
  ];
  for (const name of names) {
    const place = parseLocation(locationPayload(name));
    assert.deepEqual(storedPlace(place), place, `a name of ${name.length} characters`);
  }
});

test("automatic location keeps the country only when the service's name ends with one after a region", () => {
  const cases: [string, string | undefined, string][] = [
    ["Chicago, Illinois, US", "US", "city, region, country"],
    ["Chicago, Illinois", undefined, "a region is not a country"],
    ["Somewhere, Region, ZZ", undefined, "nor is an unknown code"],
    ["Springfield, IL", undefined, "a state abbreviation is not mistaken for Israel"],
  ];
  for (const [name, country, why] of cases) {
    assert.equal(parseLocation(locationPayload(name)).country, country, why);
  }
});

test("automatic location rejects missing or impossible coordinates", () => {
  for (const location of [
    {},
    { latitude: 91, longitude: 0 },
    { latitude: 0, longitude: 181 },
    { latitude: "41", longitude: -87 },
  ]) {
    assert.throws(() => parseLocation({ location }), /Location unavailable/, JSON.stringify(location));
  }
});

test("automatic location rejects a reply that is not an object", () => {
  assert.throws(() => parseLocation(null), /Location unavailable/);
});

test("automatic location discovery is one request signed with the device certificate", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json(locationPayload()));
  await discoverLocation();
  assert.equal(fetch.mock.callCount(), 1);
  const [url, init] = fetch.mock.calls[0].arguments as unknown as [string, RequestInit];
  assert.equal(url, "https://apps-api.busy.app/weather/v1/forecast");
  assert.deepEqual(init, { dispatcher: { connect: { useDeviceKey: true } } });
});

test("a reply the emulator marks as canned is reported as simulated", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    Response.json(locationPayload(), { headers: { "x-emulator": "canned" } }),
  );
  assert.equal((await discoverLocation()).simulated, true);
});

test("a location request refused with 403 is reported as missing access", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response("{}", { status: 403 }));
  await assert.rejects(discoverLocation(), /access unavailable/);
});

test("a location request that fails otherwise is reported as the service being unavailable", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response("{}", { status: 503 }));
  await assert.rejects(discoverLocation(), /BUSY weather unavailable/);
});
