// SPDX-License-Identifier: GPL-2.0-or-later
// Validate a bounded history before it can change the seasonal artwork.
import { foliageHistory, lakeIce } from "../model/foliage.ts";
import type { Foliage } from "../model/foliage.ts";
import { record, within } from "../util/json.ts";
import { DAY, MAX_UTC_OFFSET_SECONDS } from "../util/time.ts";

/** Includes a complete growing season in either hemisphere, even in leap years. */
export const FOLIAGE_DAYS = 400;

/** What a validated history says about the scenery: the tree stage, and lake ice. */
export interface Seasons {
  stage: Foliage;
  frozen: boolean;
}

/** All requested days must be present, ordered and plausible; partial history is not adopted. */
export function parseFoliage(value: unknown, today: number, latitude: number): Seasons {
  const data = record(value);
  const offset = within(data.utc_offset_seconds, -MAX_UTC_OFFSET_SECONDS, MAX_UTC_OFFSET_SECONDS);
  const daily = record(data.daily);
  const times = daily.time;
  const means = daily.temperature_2m_mean;
  if (
    offset === null ||
    !Array.isArray(times) ||
    !Array.isArray(means) ||
    times.length !== FOLIAGE_DAYS ||
    means.length !== FOLIAGE_DAYS ||
    means.some(
      (mean, i) =>
        within(mean, -90, 60) === null ||
        typeof times[i] !== "number" ||
        (times[i] + offset) * 1000 !== (today - FOLIAGE_DAYS + i) * DAY,
    )
  ) {
    throw new Error("Seasonal history unavailable");
  }
  const days = means as number[];
  return { stage: foliageHistory(today - FOLIAGE_DAYS, days, latitude), frozen: lakeIce(days) };
}
