// SPDX-License-Identifier: GPL-2.0-or-later
// Shared identity and coverage for the US National Weather Service API.
// No BUSY device certificate is sent to it.
import { USER_AGENT } from "../util/identity.ts";

export const NWS = "https://api.weather.gov";
export const NWS_HEADERS = {
  "User-Agent": USER_AGENT,
  Accept: "application/geo+json",
};

const NWS_COUNTRIES = ["US", "PR", "VI", "GU", "MP", "AS"];

// Rough boxes around the United States and its territories, as [south, west,
// north, east]: the contiguous states, Alaska, Hawaii, Puerto Rico with the
// US Virgin Islands, Guam with the Northern Marianas, and American Samoa.
const US_BOXES = [
  [24, -125, 49.5, -66.5],
  [51, -180, 71.5, -129.5],
  [18.5, -161, 22.5, -154.5],
  [17.5, -68, 18.6, -64.3],
  [13, 144.5, 20.6, 146.1],
  [-14.6, -171.2, -11, -168],
];

/**
 * Whether the National Weather Service may be asked about a place. A recorded
 * country decides it. An automatic location may have none; it is asked about
 * only if it lies inside one of the boxes, and the service then says whether
 * it covers it.
 */
export function nwsCovers(place: { country?: string; lat: number; lon: number }): boolean {
  if (place.country) return NWS_COUNTRIES.includes(place.country);
  return US_BOXES.some(([south, west, north, east]) => {
    return place.lat >= south && place.lat <= north && place.lon >= west && place.lon <= east;
  });
}

export function pointKey(place: { lat: number; lon: number }): string {
  return `${place.lat.toFixed(4)},${place.lon.toFixed(4)}`;
}
