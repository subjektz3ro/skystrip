// SPDX-License-Identifier: GPL-2.0-or-later
// Place search by city name or postal code. Only an explicit search uses the
// network: there is no autocomplete, no automatic retry and no flash write.
import { MINUTE } from "../util/time.ts";
import { finite, record } from "../util/json.ts";
import { onGlobe, validZip } from "../model/place.ts";
import type { Place } from "../model/place.ts";
import { USER_AGENT } from "../util/identity.ts";
import { discardBody, smallJson } from "../util/stream.ts";
import { MAX_NAME, countryCode, timezoneName, readableName } from "./names.ts";
import { ShownError } from "../util/errors.ts";

/** The longest search the letter wheel takes, in characters. */
export const MAX_QUERY = 24;
/** The shortest search that is sent. */
export const MIN_QUERY = 2;
/** A search keeps the first this-many matches the service returns. */
const MAX_RESULTS = 8;

type SearchProblem =
  "query-short" | "query-long" | "needs-country" | "no-matches" | "unavailable" | "rate-limited" | "busy";

const PROBLEM_TEXT: Record<SearchProblem, string> = {
  "query-short": "Enter 2+ letters or postcode",
  "query-long": "Use a shorter search",
  "needs-country": "Postal codes need a country",
  "no-matches": "No matches; try a nearby city",
  unavailable: "Search unavailable; try again",
  "rate-limited": "Search unavailable; try again",
  busy: "Search already running",
};

/** What the display says about a search problem. */
export function searchProblemText(problem: SearchProblem): string {
  return PROBLEM_TEXT[problem];
}

/** A search failure the UI can react to without reading its message. */
export class SearchError extends ShownError {
  problem: SearchProblem;
  constructor(problem: SearchProblem, message = PROBLEM_TEXT[problem]) {
    super(message);
    this.problem = problem;
  }
}

/** Postal codes contain a digit almost everywhere; city names do not. */
export function postalQuery(query: string): boolean {
  return /[0-9]/.test(query);
}

function coordinates(lat: unknown, lon: unknown): { lat: number; lon: number } | null {
  const latitude = finite(lat);
  const longitude = finite(lon);
  if (latitude === null || longitude === null || !onGlobe(latitude, longitude)) return null;
  return { lat: latitude, lon: longitude };
}

/**
 * Whether a place at `point` is already among `places`: providers repeat a
 * place under other names.
 */
function listed(places: Place[], point: { lat: number; lon: number }): boolean {
  return places.some((place) => place.lat === point.lat && place.lon === point.lon);
}

function zipFor(query: string, country: string): string {
  return country === "US" && validZip(query) ? query : "";
}

/** City matches from Open-Meteo geocoding, limited to `filter` when it names a country. */
export function parseLocations(value: unknown, query: string, filter: string): Place[] {
  const rows = record(value).results;
  const result: Place[] = [];
  if (!Array.isArray(rows)) return result;
  for (const item of rows.slice(0, MAX_RESULTS)) {
    const row = record(item);
    const point = coordinates(row.latitude, row.longitude);
    const country = countryCode(row.country_code);
    const timezone = timezoneName(row.timezone);
    if (!point || !country || (filter && country !== filter) || !timezone) continue;
    const city = typeof row.name === "string" ? readableName(row.name) : "";
    const region = typeof row.admin1 === "string" ? readableName(row.admin1) : "";
    const name =
      city && /[A-Za-z0-9]/.test(city)
        ? [city, region && region !== city ? region : "", country].filter(Boolean).join(", ")
        : `${country} ${point.lat.toFixed(3)}, ${point.lon.toFixed(3)}`;
    if (name.length > MAX_NAME || listed(result, point)) continue;
    result.push({ zip: zipFor(query, country), name, ...point, country, timezone });
  }
  return result;
}

function postcode(value: string): string {
  return value.toUpperCase().replace(/[ -]/g, "");
}

/**
 * Postal matches from Photon. Photon answers fuzzily, so only results with
 * exactly the requested code and country are kept; spaces and hyphens are
 * formatting, leading zeros are significant.
 */
export function parsePostalLocations(value: unknown, query: string, filter: string): Place[] {
  const features = record(value).features;
  const result: Place[] = [];
  if (!countryCode(filter) || !Array.isArray(features)) return result;
  for (const item of features.slice(0, MAX_RESULTS)) {
    const feature = record(item);
    const properties = record(feature.properties);
    const geometry = record(feature.geometry);
    const xy = geometry.coordinates;
    const isPostcode = properties.osm_key === "place" && properties.osm_value === "postcode";
    const code = isPostcode ? properties.name : properties.postcode;
    if (countryCode(properties.countrycode) !== filter) continue;
    if (typeof code !== "string" || postcode(code) !== postcode(query)) continue;
    if (geometry.type !== "Point" || !Array.isArray(xy) || xy.length !== 2) continue;
    const point = coordinates(xy[1], xy[0]);
    if (!point) continue;
    const names = [properties.city, properties.district, properties.county, properties.state].map((part) =>
      typeof part === "string" ? readableName(part) : "",
    );
    const city = names.find((part) => /[A-Za-z]/.test(part)) || query.toUpperCase();
    const state = names[3];
    const name = [city, state && state !== city ? state : "", filter].filter(Boolean).join(", ");
    if (name.length > MAX_NAME || listed(result, point)) continue;
    // No timezone: it comes from the coordinate-based weather response, never
    // from a country's capital or a neighbouring city.
    result.push({ zip: zipFor(query, filter), name, ...point, country: filter });
  }
  return result;
}

async function searchJson(url: string, init?: RequestInit): Promise<unknown> {
  // One argument when there are no options, so the request stays a plain GET.
  const response = init ? await fetch(url, init) : await fetch(url);
  if (!response.ok) {
    await discardBody(response);
    throw new SearchError(response.status === 429 ? "rate-limited" : "unavailable");
  }
  return smallJson(response);
}

/** One lookup; `country` is an ISO code, or empty to search worldwide. */
export async function searchLocations(query: string, country: string): Promise<Place[]> {
  const name = query.trim();
  if (name.length > MAX_QUERY) throw new SearchError("query-long");
  if (name.length < MIN_QUERY || !/^[A-Za-z0-9 -]+$/.test(name)) throw new SearchError("query-short");
  let results: Place[];
  if (postalQuery(name)) {
    if (!countryCode(country)) throw new SearchError("needs-country");
    const url =
      "https://photon.komoot.io/structured?postcode=" +
      encodeURIComponent(name) +
      `&countrycode=${country}&lang=en&limit=${MAX_RESULTS}`;
    const headers = { "User-Agent": USER_AGENT };
    results = parsePostalLocations(await searchJson(url, { headers }), name, country);
  } else {
    const url =
      "https://geocoding-api.open-meteo.com/v1/search?name=" +
      encodeURIComponent(name) +
      `&count=${MAX_RESULTS}&language=en&format=json` +
      (country ? "&countryCode=" + country : "");
    results = parseLocations(await searchJson(url), name, country);
  }
  if (!results.length) throw new SearchError("no-matches");
  return results;
}

// Fair use of the public search services: recent answers are reused, searches
// are spaced out, and a failure or a rate limit is followed by a pause.
const CACHE_ENTRIES = 3;
const CACHE_MS = 10 * MINUTE;
const SPACING_MS = 2000;
const FAILURE_PAUSE_MS = 5000;
const RATE_LIMIT_PAUSE_MS = MINUTE;

/** Failures that say nothing about the service's health. */
const USER_PROBLEMS: SearchProblem[] = ["no-matches", "needs-country", "query-short"];

/** Spaces searches out, backs off after failures and remembers recent answers. */
export class LocationClient {
  private busy = false;
  private nextAt = 0;
  private cache: { key: string; until: number; places: Place[] }[] = [];

  async search(query: string, country: string): Promise<Place[]> {
    const key = country + ":" + query.trim().toUpperCase();
    const now = Date.now();
    const cached = this.cache.find((row) => row.key === key && row.until > now);
    if (cached) return cached.places.map((place) => ({ ...place }));
    if (this.busy) throw new SearchError("busy");
    if (now < this.nextAt) {
      throw new SearchError("busy", `Search paused; wait ${Math.ceil((this.nextAt - now) / 1000)}s`);
    }
    this.busy = true;
    this.nextAt = now + SPACING_MS;
    try {
      const places = await searchLocations(query, country);
      const kept = this.cache.filter((row) => row.key !== key && row.until > Date.now());
      this.cache = kept.slice(1 - CACHE_ENTRIES);
      this.cache.push({ key, until: Date.now() + CACHE_MS, places: places.map((place) => ({ ...place })) });
      return places;
    } catch (error) {
      const problem = error instanceof SearchError ? error.problem : "unavailable";
      if (!USER_PROBLEMS.includes(problem)) {
        this.nextAt = Date.now() + (problem === "rate-limited" ? RATE_LIMIT_PAUSE_MS : FAILURE_PAUSE_MS);
      }
      throw error;
    } finally {
      this.busy = false;
    }
  }
}

interface ZipSearch {
  search: typeof searchLocations;
}

export async function locateZip(zip: string, client: ZipSearch = { search: searchLocations }): Promise<Place> {
  if (!validZip(zip)) throw new ShownError("Enter a US ZIP");
  const places = await client.search(zip, "US");
  return places[0];
}
