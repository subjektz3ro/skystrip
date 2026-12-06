// SPDX-License-Identifier: GPL-2.0-or-later
// The place kept in the bar's storage.
import { finite, record, text } from "../util/json.ts";
import { onGlobe, validZip } from "../model/place.ts";
import type { Place } from "../model/place.ts";
import { countryCode, MAX_NAME, readableName, timezoneName } from "./names.ts";

/** A saved place, or null when any required field is missing or implausible. */
export function storedPlace(value: unknown): Place | null {
  const saved = record(value);
  const lat = finite(saved.lat);
  const lon = finite(saved.lon);
  const zip = text(saved.zip);
  if (saved.zip !== "" && !validZip(zip)) return null;
  if (typeof saved.name !== "string" || !saved.name || saved.name.length > MAX_NAME) return null;
  if (lat === null || lon === null || !onGlobe(lat, lon)) return null;
  const name = readableName(saved.name);
  if (!name) return null;
  const place: Place = { zip, name, lat, lon };
  const country = countryCode(saved.country);
  const timezone = timezoneName(saved.timezone);
  if (country) place.country = country;
  if (timezone) place.timezone = timezone;
  return place;
}
