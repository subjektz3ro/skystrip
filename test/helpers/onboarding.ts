// SPDX-License-Identifier: GPL-2.0-or-later
// Drives the location steps through the app harness: the first-run wizard
// (country, city search, confirmation and the preference steps before the
// final save) and the location editor in Settings.
import { countryIndex } from "../../shared/location/names.ts";
import { LETTERS, FIRST_LETTER, LOCATION_MENU } from "../../shared/app/location-entry.ts";
import { MAIN_SETTINGS, SETUP_FIELDS } from "../../shared/app/settings-menu.ts";
import { FIRST_COUNTRY } from "../../shared/app/location-flow.ts";
import type { AppHarness } from "./app.ts";

/** Detents from the top of Settings to the item that opens `action`. */
export const toSetting = (action: string) => MAIN_SETTINGS.findIndex((item) => item.action === action);

/** A way the location editor offers of finding a place. */
type LocationMethod = (typeof LOCATION_MENU)[number]["action"];

// Geocoding results as Open-Meteo returns them: public city centres, not anyone's home.
export const CHICAGO = {
  name: "Chicago",
  admin1: "Illinois",
  country_code: "US",
  latitude: 41.85,
  longitude: -87.65,
  timezone: "America/Chicago",
};
export const TALLINN = {
  name: "Tallinn fixture",
  country_code: "EE",
  latitude: 59.437,
  longitude: 24.7536,
  timezone: "Europe/Tallinn",
};
export const LONDON = {
  name: "London",
  admin1: "England",
  country_code: "GB",
  latitude: 51.508,
  longitude: -0.126,
  timezone: "Europe/London",
};
/** The postal service's reply for US ZIP 60666, at the airport. */
export const airportPostcodeReply = () =>
  Response.json({
    features: [
      {
        properties: {
          osm_key: "place",
          osm_value: "postcode",
          name: "60666",
          city: "Airport",
          state: "IL",
          countrycode: "US",
        },
        geometry: { type: "Point", coordinates: [-87.9073, 41.9742] },
      },
    ],
  });

export const SYDNEY = {
  name: "Sydney",
  admin1: "New South Wales",
  country_code: "AU",
  latitude: -33.868,
  longitude: 151.209,
  timezone: "Australia/Sydney",
};

/**
 * Types `query` into the search screen, one character at a time: the wheel
 * turns from the selected character to the next one, and a press enters it.
 * The screen must be showing an empty query, with the wheel on its first letter.
 */
export async function typeQuery(h: AppHarness, query: string) {
  let selected = FIRST_LETTER;
  for (const character of query) {
    const wanted = LETTERS.indexOf(character);
    await h.turn(wanted - selected);
    await h.press("ok");
    selected = wanted;
  }
}

/**
 * From the welcome screen, picks `country`, searches for `query` and chooses
 * the first match, leaving its confirmation up. The test must have given
 * `h.fetch` a reply to the search before calling this.
 */
export async function firstMatch(h: AppHarness, country = "EE", query = "TAL") {
  await h.press("ok"); // welcome -> country, which opens on the first real country
  await h.turn(countryIndex(country) - FIRST_COUNTRY);
  await h.press("ok"); // country -> search
  await typeQuery(h, query);
  await h.press("start"); // run the search
  await h.press("ok"); // choose the first match
}

/**
 * As `firstMatch`, and accepts the match, leaving the wizard on its first
 * preference step.
 */
export async function firstLocation(h: AppHarness, country = "EE", query = "TAL") {
  await firstMatch(h, country, query);
  await h.press("ok"); // confirm it
}

/**
 * Accepts each suggested preference in turn, leaving the wizard on its review
 * step. Nothing is saved yet.
 */
export async function reviewSetup(h: AppHarness) {
  for (let step = 0; step < SETUP_FIELDS.length; step++) await h.press("ok");
}

/**
 * From the live scene, opens Settings and the location editor, and in it the
 * way of finding a place that `method` names. Automatic location starts
 * looking at once; choosing a country leaves the country screen up.
 */
export async function openLocationMethod(h: AppHarness, method: LocationMethod) {
  await h.press("ok");
  await h.turn(toSetting("location"));
  await h.press("ok");
  await h.turn(LOCATION_MENU.findIndex((entry) => entry.action === method));
  await h.press("ok");
}

/**
 * From the live scene, opens Settings, the location editor and the search
 * screen, choosing country `code` on the way if given.
 */
export async function openLocationSearch(h: AppHarness, code = "") {
  if (!code) {
    await openLocationMethod(h, "search");
    return;
  }
  await openLocationMethod(h, "country");
  await h.turn(countryIndex(code));
  await h.press("ok");
}
