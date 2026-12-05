// SPDX-License-Identifier: GPL-2.0-or-later
// UTC offsets of IANA time zones, from bundled transition tables: every zone
// for the years the worldwide table spans, and the US daylight-saving rule for
// US zones outside it. JerryScript has no Intl. A zone or moment the tables do
// not cover gives null, and callers then show UTC.
import rules from "../data/us-timezones.json" with { type: "json" };
import world from "../data/global-timezones.json" with { type: "json" };
import { DAY, MINUTE } from "../util/time.ts";

/** US clocks change at 02:00 local time, in seconds after midnight. */
const US_CHANGE_SECONDS = 2 * 3600;

/** Each US zone's standard and daylight-saving offsets, in seconds. */
const US_ZONES: Record<string, number[]> = rules.zones;

// The worldwide table is decoded one zone at a time, and the last one is
// kept: the app asks about a single place over and over.
let cachedZone = "";
let cachedTransitions: number[] | null = null;

/**
 * The offset from the worldwide table, in seconds, or null for a zone it does
 * not list. A zone's entry is its initial offset in minutes followed by pairs
 * of a transition time, in minutes since the epoch, and the offset from then on.
 */
function globalOffset(zone: string, at: number): number | null {
  if (zone !== cachedZone) {
    cachedZone = zone;
    cachedTransitions = null;
    const name = "|" + zone + "|";
    for (const group of world.groups) {
      if (group[0].includes(name)) {
        cachedTransitions = group[1].split(",").map((value) => parseInt(value, 36));
        break;
      }
    }
  }
  const transitions = cachedTransitions;
  if (!transitions) return null;
  let offsetMinutes = transitions[0];
  for (let i = 1; i < transitions.length && transitions[i] * MINUTE <= at; i += 2) {
    offsetMinutes = transitions[i + 1];
  }
  return offsetMinutes * 60;
}

/**
 * The offset of local time from UTC in `zone` at `at`, in seconds; positive
 * east of Greenwich. `at` is milliseconds since the epoch. Null when the
 * zone's rules for that moment are not known.
 */
export function localOffset(zone: string | null, at: number): number | null {
  if (!zone || !Number.isFinite(at)) return null;
  if (at >= world.from && at < world.until) return globalOffset(zone, at);
  if (!Object.prototype.hasOwnProperty.call(US_ZONES, zone)) return null;
  const year = new Date(at).getUTCFullYear();
  if (year < rules.firstYear || year > rules.lastYear) return null;
  const [standard, summer] = US_ZONES[zone];
  if (standard === summer) return standard;
  // Daylight saving runs from the second Sunday of March to the first Sunday
  // of November: the first Sunday on or after 8 March and 1 November.
  const march = Date.UTC(year, 2, 8);
  const november = Date.UTC(year, 10, 1);
  const begin = march + ((7 - new Date(march).getUTCDay()) % 7) * DAY + (US_CHANGE_SECONDS - standard) * 1000;
  const end = november + ((7 - new Date(november).getUTCDay()) % 7) * DAY + (US_CHANGE_SECONDS - summer) * 1000;
  return at >= begin && at < end ? summer : standard;
}

/**
 * A place's offset from UTC at some moment, in seconds; `utc` when its local
 * time is not known, and UTC stands in.
 */
export interface LocalTime {
  offset: number;
  utc: boolean;
}

export const UNKNOWN_LOCAL_TIME: LocalTime = { offset: 0, utc: true };

/**
 * Local time in `zone` at `at`, as long as the zone's rules agree with the UTC
 * offset a weather provider reported for `observedAt`. The rules then resolve
 * any change of clocks between the two moments. A zone that is unknown, or
 * disagrees with the provider, gives UTC rather than a guess.
 */
export function verifiedLocalTime(
  zone: string | null,
  observedOffset: number,
  observedAt: number,
  at: number,
): LocalTime {
  const offset = localOffset(zone, at);
  return offset !== null && localOffset(zone, observedAt) === observedOffset
    ? { offset, utc: false }
    : UNKNOWN_LOCAL_TIME;
}
