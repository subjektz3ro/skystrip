// SPDX-License-Identifier: GPL-2.0-or-later
// Place search: by city name anywhere in the world, by postal code within a
// country, and the client that spaces searches out and remembers answers.
import assert from "node:assert/strict";
import test from "node:test";
import type { TestContext } from "node:test";
import {
  LocationClient,
  locateZip,
  parseLocations,
  parsePostalLocations,
  searchLocations,
} from "../../shared/location/search.ts";
import { storedPlace } from "../../shared/location/saved-place.ts";
import { deferred } from "../helpers/app.ts";
import { LONDON, SYDNEY } from "../helpers/onboarding.ts";
import cases from "../fixtures/postal.json" with { type: "json" };

/**
 * Recorded Photon replies, one per country and code; `matches` says whether the
 * code exists there.
 */
type PostalCase = (typeof cases)[number];

const postalCase = (country: string, query?: string): PostalCase =>
  cases.find((c) => c.country === country && (query === undefined || c.query === query))!;

/** Tallinn's 10314: one exact match. */
const tallinn = () => postalCase("EE", "10314");

/** A network that answers every request with `body` as JSON. */
function answering(t: TestContext, body: unknown) {
  return t.mock.method(globalThis, "fetch", async () => Response.json(body));
}

// City search: what is kept of a geocoding reply.

/** A geocoding reply with four usable matches, one without a latitude and one repeated. */
function worldwideMatches() {
  const munich = {
    ...LONDON,
    name: "München",
    admin1: "Bayern",
    country_code: "DE",
    latitude: 48.13,
    longitude: 11.57,
    timezone: "Europe/Berlin",
  };
  const tokyo = {
    ...LONDON,
    name: "東京",
    admin1: "",
    country_code: "JP",
    latitude: 35.67,
    longitude: 139.65,
    timezone: "Asia/Tokyo",
  };
  return parseLocations({ results: [LONDON, SYDNEY, munich, tokyo, { ...LONDON, latitude: null }, LONDON] }, "LON", "");
}

test("a city search keeps each distinct match and drops one without coordinates or already listed", () => {
  assert.equal(worldwideMatches().length, 4);
});

test("a city match is named by city, region and country, with accents folded", () => {
  assert.equal(worldwideMatches()[2].name, "Munchen, Bayern, DE");
});

test("a city whose name the bar cannot draw is named by its country and coordinates", () => {
  assert.match(worldwideMatches()[3].name, /JP 35.670/);
});

test("every city match can be saved and read back unchanged", () => {
  for (const place of worldwideMatches()) assert.deepEqual(storedPlace(place), place, place.name);
});

test("a city search within a country drops matches from other countries", () => {
  assert.equal(parseLocations({ results: [LONDON, SYDNEY] }, "LON", "GB").length, 1);
});

test("a US match found by ZIP keeps the ZIP, leading zero included", () => {
  assert.equal(parseLocations({ results: [{ ...LONDON, country_code: "US" }] }, "02138", "US")[0].zip, "02138");
});

// City search: the request.

test("a city search is one plain request naming the query and the country", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ results: [LONDON] })));
  const result = await searchLocations("LON", "GB");
  assert.equal(result[0].country, "GB");
  const url = String(fetch.mock.calls[0].arguments[0]);
  assert.match(url, /name=LON/);
  assert.match(url, /countryCode=GB/);
  assert.equal(fetch.mock.calls[0].arguments.length, 1, "no options: no headers and no device certificate");
});

test("a city search the service refuses is reported as unavailable", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response("{}", { status: 429 }));
  await assert.rejects(searchLocations("LON", "GB"), /unavailable/);
});

test("a city search with no results is reported as no matches", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response("{}"));
  await assert.rejects(searchLocations("LON", "GB"), /No matches/);
});

test("a one-letter query is refused", async () => {
  await assert.rejects(searchLocations("A", ""), /2\+/);
});

// Postal search: the request and its results.

test("a postal search in any country finds places in that country that can be saved", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response("{}"));
  for (const c of cases.filter((c) => c.matches)) {
    fetch.mock.mockImplementation(async () => Response.json(c.response));
    const places = await searchLocations(c.query, c.country);
    assert.ok(places.length, c.country + " " + c.query);
    for (const place of places) {
      assert.equal(place.country, c.country);
      assert.deepEqual(storedPlace(place), place);
    }
  }
});

test("a postal code that does not exist in the country is reported as no matches", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response("{}"));
  const missing = cases.filter((c) => !c.matches);
  assert.ok(missing.length);
  for (const c of missing) {
    fetch.mock.mockImplementation(async () => Response.json(c.response));
    await assert.rejects(searchLocations(c.query, c.country), /No matches/, c.country + " " + c.query);
  }
});

test("every postal search asks the structured endpoint for the exact code and country, eight results at most", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response("{}"));
  for (const c of cases) {
    fetch.mock.mockImplementation(async () => Response.json(c.response));
    await searchLocations(c.query, c.country).catch(() => {}); // found or not, the request is the same
    const url = new URL(String(fetch.mock.calls.at(-1)!.arguments[0]));
    assert.equal(url.origin, "https://photon.komoot.io");
    assert.equal(url.pathname, "/structured");
    assert.equal(url.searchParams.get("postcode"), c.query);
    assert.equal(url.searchParams.get("countrycode"), c.country);
    assert.equal(url.searchParams.get("limit"), "8");
  }
  assert.equal(fetch.mock.callCount(), cases.length, "one request each");
});

/** The options of every postal search's request, one for each recorded case. */
async function postalRequestOptions(t: TestContext) {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response("{}"));
  const options: (RequestInit & { dispatcher?: unknown })[] = [];
  for (const c of cases) {
    fetch.mock.mockImplementation(async () => Response.json(c.response));
    await searchLocations(c.query, c.country).catch(() => {});
    options.push(fetch.mock.calls.at(-1)!.arguments[1] as unknown as RequestInit & { dispatcher?: unknown });
  }
  return options;
}

test("a postal search names the app", async (t) => {
  for (const init of await postalRequestOptions(t)) {
    assert.match((init.headers as Record<string, string>)["User-Agent"], /^WeatherStrip\//);
  }
});

test("a postal search is not signed with the device certificate", async (t) => {
  for (const init of await postalRequestOptions(t)) assert.equal(init.dispatcher, undefined);
});

test("a postal search the service refuses is reported as unavailable, after one request", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response("{}", { status: 503 }));
  await assert.rejects(searchLocations("10314", "EE"), /unavailable/);
  assert.equal(fetch.mock.callCount(), 1);
});

test("a reply larger than sixteen kilobytes is refused", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(" ".repeat(16385)));
  await assert.rejects(searchLocations("10314", "EE"), /too large/);
  assert.equal(fetch.mock.callCount(), 1);
});

test("a postal code without a country is refused before any request", async (t) => {
  const fetch = answering(t, tallinn().response);
  await assert.rejects(searchLocations("10314", ""), /country/);
  assert.equal(fetch.mock.callCount(), 0);
});

// Postal search: what is kept of a reply.

test("a postal match is named by its city and country", () => {
  assert.equal(parsePostalLocations(tallinn().response, "10314", "EE")[0].name, "Tallinn, EE");
});

test("a postal match carries no time zone", () => {
  const [place] = parsePostalLocations(tallinn().response, "10314", "EE");
  assert.equal(place.timezone, undefined, "Weather determines the timezone at these coordinates");
});

test("a postal reply for a shorter, longer or neighbouring code is not a match", () => {
  for (const query of ["1031", "10315", "010314"]) {
    assert.deepEqual(parsePostalLocations(tallinn().response, query, "EE"), [], query);
  }
});

test("a postal reply from another country, or for no country, is not a match", () => {
  assert.deepEqual(parsePostalLocations(tallinn().response, "10314", "US"), [], "another country");
  assert.deepEqual(parsePostalLocations(tallinn().response, "10314", ""), [], "no country");
});

test("a malformed postal reply gives no matches", () => {
  const raw = tallinn().response.features[0];
  const malformed: [string, unknown][] = [
    ["null", null],
    ["no features", {}],
    ["features not a list", { features: {} }],
    ["a missing latitude", { features: [{ ...raw, geometry: { type: "Point", coordinates: [24.7, null] } }] }],
    ["an infinite longitude", { features: [{ ...raw, geometry: { type: "Point", coordinates: [Infinity, 59.4] } }] }],
    ["not a point", { features: [{ ...raw, geometry: { type: "LineString", coordinates: [24.7, 59.4] } }] }],
  ];
  for (const [name, value] of malformed) assert.deepEqual(parsePostalLocations(value, "10314", "EE"), [], name);
});

test("spaces, hyphens and letter case in a postal code are formatting", () => {
  assert.equal(parsePostalLocations(postalCase("GB").response, "sw1a1aa", "GB").length, 1, "SW1A 1AA");
  assert.equal(parsePostalLocations(postalCase("JP").response, "1000001", "JP").length, 1, "100-0001");
});

// ZIP lookup.

/** A Photon reply with one postcode match for the airport's ZIP at `coordinates`. */
function zipPayload(coordinates: unknown[] = [-87.9073, 41.9742]) {
  return {
    features: [
      {
        properties: {
          osm_key: "place",
          osm_value: "postcode",
          name: "60666",
          city: "Chicago O'Hare",
          countrycode: "US",
        },
        geometry: { type: "Point", coordinates },
      },
    ],
  };
}

test("a ZIP lookup is a postal search in the US", async (t) => {
  const fetch = answering(t, postalCase("US", "02108").response);
  await locateZip("02108");
  const url = new URL(String(fetch.mock.calls[0].arguments[0]));
  assert.equal(url.pathname, "/structured");
  assert.equal(url.searchParams.get("countrycode"), "US");
});

test("a ZIP lookup keeps a leading zero", async (t) => {
  answering(t, postalCase("US", "02108").response);
  assert.equal((await locateZip("02108")).zip, "02108");
});

/** The options of a ZIP lookup's request. */
async function zipRequestOptions(t: TestContext) {
  const fetch = answering(t, zipPayload());
  assert.equal((await locateZip("60666")).zip, "60666", "the lookup finds the airport");
  return fetch.mock.calls[0].arguments[1] as unknown as RequestInit & { dispatcher?: unknown };
}

test("a ZIP lookup names the app", async (t) => {
  assert.match(((await zipRequestOptions(t)).headers as Record<string, string>)["User-Agent"], /^WeatherStrip\//);
});

test("a ZIP lookup is not signed with the device certificate", async (t) => {
  assert.equal((await zipRequestOptions(t)).dispatcher, undefined);
});

test("a ZIP match with malformed coordinates is not a match", async (t) => {
  const fetch = answering(t, { features: [] });
  for (const xy of [
    [null, 42],
    [-71, null],
    ["-71", "42"],
    [0, Infinity],
  ]) {
    fetch.mock.mockImplementation(async () => Response.json(zipPayload(xy)));
    await assert.rejects(locateZip("60666"), /No matches/, JSON.stringify(xy));
  }
});

test("five zeros are refused as a ZIP before any request", async (t) => {
  const fetch = answering(t, zipPayload());
  await assert.rejects(locateZip("00000"), /Enter a US ZIP/);
  assert.equal(fetch.mock.callCount(), 0);
});

// The search client.

/** Searches are at least this far apart, whatever the outcome of the last one. */
const SPACING_MS = 2000;

/** A client on a clock the test moves, and a network that answers with Tallinn's 10314. */
function clientHarness(t: TestContext) {
  let now = 10000;
  t.mock.method(Date, "now", () => now);
  return {
    client: new LocationClient(),
    fetch: answering(t, tallinn().response),
    wait(ms: number) {
      now += ms;
    },
  };
}

test("a repeated search is answered from the cache, with a copy the caller may change", async (t) => {
  const { client, fetch } = clientHarness(t);
  const first = await client.search("10314", "EE");
  first[0].name = "Changed by caller";
  assert.equal((await client.search("10314", "EE"))[0].name, "Tallinn, EE");
  assert.equal(fetch.mock.callCount(), 1);
});

test("a new search within two seconds of the last one is refused without a request", async (t) => {
  const { client, fetch } = clientHarness(t);
  await client.search("10314", "EE");
  await assert.rejects(client.search("10315", "EE"), /wait/);
  assert.equal(fetch.mock.callCount(), 1);
});

test("a failure over the query itself leaves the next search only the usual two seconds' wait", async (t) => {
  const { fetch, wait } = clientHarness(t);
  const failures: [string, (client: LocationClient) => Promise<unknown>][] = [
    [
      "no matches",
      (client) => {
        fetch.mock.mockImplementationOnce(async () => Response.json({ features: [] }));
        return client.search("10315", "EE");
      },
    ],
    ["a postal code without a country", (client) => client.search("10314", "")],
    ["a one-letter query", (client) => client.search("A", "EE")],
  ];
  for (const [failure, fail] of failures) {
    const client = new LocationClient();
    await assert.rejects(fail(client));
    wait(SPACING_MS);
    await assert.doesNotReject(client.search("10314", "EE"), /wait/, failure);
  }
});

test("after a failed request the client pauses for five seconds and does not retry by itself", async (t) => {
  const { client, fetch, wait } = clientHarness(t);
  fetch.mock.mockImplementation(async () => new Response("{}", { status: 503 }));
  await assert.rejects(client.search("10315", "EE"), /unavailable/);
  wait(4999);
  await assert.rejects(client.search("10316", "EE"), /wait/);
  assert.equal(fetch.mock.callCount(), 1);
  wait(1);
  await assert.rejects(client.search("10316", "EE"), /unavailable/);
  assert.equal(fetch.mock.callCount(), 2, "the pause is over");
});

test("after a rate-limit reply the client pauses for a minute and does not retry by itself", async (t) => {
  const { client, fetch, wait } = clientHarness(t);
  fetch.mock.mockImplementation(async () => new Response("{}", { status: 429 }));
  await assert.rejects(client.search("10315", "EE"), /unavailable/);
  wait(59000);
  await assert.rejects(client.search("10316", "EE"), /wait/);
  assert.equal(fetch.mock.callCount(), 1);
  wait(1001);
  await assert.rejects(client.search("10316", "EE"), /unavailable/);
  assert.equal(fetch.mock.callCount(), 2, "the pause is over");
});

/** A client with one search running, its reply held, and a second search asked for meanwhile. */
function secondSearchWhileRunning(t: TestContext) {
  const { client, fetch } = clientHarness(t);
  const pending = deferred<Response>();
  fetch.mock.mockImplementation(() => pending.promise);
  const first = client.search("10316", "EE");
  const second = client.search("10317", "EE");
  return { fetch, first, second, answer: () => pending.resolve(Response.json({ features: [] })) };
}

test("a second search while one is running is refused without a request", async (t) => {
  const { fetch, first, second, answer } = secondSearchWhileRunning(t);
  await assert.rejects(second, /already/);
  assert.equal(fetch.mock.callCount(), 1);
  answer();
  await first.catch(() => {});
});

test("the search already running still completes when a second is refused", async (t) => {
  const { first, second, answer } = secondSearchWhileRunning(t);
  await second.catch(() => {});
  answer();
  await assert.rejects(first, /No matches/);
});

test("a cached answer older than ten minutes is searched for again", async (t) => {
  const { client, fetch, wait } = clientHarness(t);
  await client.search("10314", "EE");
  wait(600001);
  await client.search("10314", "EE");
  assert.equal(fetch.mock.callCount(), 2, "Expired cache searches again only on request");
});

/** A client on the test's clock whose network finds London for every city search. */
function cityClient(t: TestContext) {
  const harness = clientHarness(t);
  harness.fetch.mock.mockImplementation(async () => Response.json({ results: [LONDON] }));
  return {
    ...harness,
    /** Searches for each query in turn, as far apart as the client allows. */
    async searchEach(...queries: string[]) {
      for (const query of queries) {
        await harness.client.search(query, "");
        harness.wait(SPACING_MS);
      }
    },
  };
}

test("the three latest answers are all kept in the cache", async (t) => {
  const { fetch, searchEach } = cityClient(t);
  await searchEach("LON", "PAR", "BER");
  await searchEach("LON", "PAR", "BER");
  assert.equal(fetch.mock.callCount(), 3, "the second round is answered from the cache");
});

test("a fourth answer pushes the oldest out of the cache", async (t) => {
  const { fetch, searchEach } = cityClient(t);
  await searchEach("LON", "PAR", "BER", "ROM");
  await searchEach("PAR", "BER", "ROM");
  assert.equal(fetch.mock.callCount(), 4, "the three latest are still cached");
  await searchEach("LON");
  assert.equal(fetch.mock.callCount(), 5, "the oldest was dropped");
});
