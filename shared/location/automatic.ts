// SPDX-License-Identifier: GPL-2.0-or-later
// Automatic location: the approximate place BUSY's weather service reports
// for the bar. It is offered as a starting point and confirmed like any other.
import { finite, record, text } from "../util/json.ts";
import { discardBody, smallJson } from "../util/stream.ts";
import { onGlobe } from "../model/place.ts";
import type { Place } from "../model/place.ts";
import { countryCode, MAX_NAME, readableName } from "./names.ts";
import { ShownError } from "../util/errors.ts";

// The service and device-certificate transport used by BUSY's own weather app.
// Called without coordinates, it answers for the bar's approximate location.
const LOCATION_SERVICE = "https://apps-api.busy.app/weather/v1/forecast";
/** Largest response the service is expected to send, in bytes. */
const MAX_RESPONSE_BYTES = 24576;

interface DiscoveredLocation {
  place: Place;
  /** True when the emulator answered with its canned sample. */
  simulated: boolean;
}

export function parseLocation(value: unknown): Place {
  const location = record(record(value).location);
  const lat = finite(location.latitude);
  const lon = finite(location.longitude);
  if (lat === null || lon === null || !onGlobe(lat, lon)) {
    throw new ShownError("Location unavailable");
  }
  // The place is saved under this name, so it has to be one a later launch
  // will read back: the coordinates stand in for a name the bar cannot draw,
  // or one longer than a saved place may have.
  const given = readableName(text(location.name));
  const name = given && given.length <= MAX_NAME ? given : `${lat.toFixed(1)}, ${lon.toFixed(1)}`;
  const place: Place = { zip: "", name, lat, lon };
  // The service names a place as "City, Region, CC"; keep the country when it
  // does, even if the coordinates had to stand in for the name. A two-part
  // name is left alone: its tail may be a state such as "IL".
  const parts = given.split(", ");
  const country = parts.length >= 3 ? countryCode(parts[parts.length - 1]) : undefined;
  if (country) place.country = country;
  return place;
}

export async function discoverLocation(): Promise<DiscoveredLocation> {
  // Only this request is signed with the device certificate.
  const options: RequestInit & { dispatcher: { connect: { useDeviceKey: boolean } } } = {
    dispatcher: { connect: { useDeviceKey: true } },
  };
  const response = await fetch(LOCATION_SERVICE, options);
  if (!response.ok) {
    await discardBody(response);
    throw new ShownError(response.status === 403 ? "BUSY weather access unavailable" : "BUSY weather unavailable");
  }
  const place = parseLocation(await smallJson(response, MAX_RESPONSE_BYTES));
  return { place, simulated: response.headers.get("x-emulator") === "canned" };
}
