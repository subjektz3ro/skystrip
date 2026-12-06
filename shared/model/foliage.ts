// SPDX-License-Identifier: GPL-2.0-or-later
// A generic deciduous season reconstructed from daily temperature history.
import { DAY } from "../util/time.ts";

// 0-2 index the scene catalog's tree art; 3-5 are the in-between stages
// drawn as overlays on bare branches.
export const BARE = 0;
export const LEAF = 1;
export const AUTUMN_LEAF = 2;
export const BUDS = 3;
export const YOUNG_LEAF = 4;
export const THIN_LEAF = 5;
export type Foliage = 0 | 1 | 2 | 3 | 4 | 5;
export const TROPIC = 23.44;

/** Month in northern seasonal order, shifted six months in the south. */
export function seasonalMonth(month: number, latitude: number): number {
  return latitude < 0 ? ((month + 5) % 12) + 1 : month;
}

/** December starts winter (0); spring, summer and autumn are 1, 2 and 3. */
export function calendarQuarter(month: number): number {
  return Math.floor((month % 12) / 3);
}

/** Calendar/climate fallback for demos and a first launch without history. */
export function seasonQuarter(month: number, latitude: number, mean: number | undefined): number {
  if (Math.abs(latitude) < TROPIC) return 2;
  const quarter = calendarQuarter(month);
  if (mean === undefined || !Number.isFinite(mean)) return quarter;
  if (quarter === 0) return mean < 10 ? 0 : mean < 18 ? 3 : 2;
  return quarter === 3 && mean >= 18 ? 2 : quarter;
}

export function initialFoliage(local: Date, latitude: number, mean?: number): Foliage {
  const month = seasonalMonth(local.getUTCMonth() + 1, latitude);
  const quarter = seasonQuarter(month, latitude, mean);
  if (quarter === 1) return month === 3 ? BUDS : month === 4 ? YOUNG_LEAF : LEAF;
  return quarter === 0 ? BARE : quarter === 3 ? AUTUMN_LEAF : LEAF;
}

/**
 * The lakefront's lake freezes over after a hard week: every one of the last
 * seven complete days averaged below 0 °C, and the week -5 °C or colder.
 */
export const ICE_DAYS = 7;
export const ICE_MEAN_C = -5;

export function lakeIce(means: number[]): boolean {
  const week = means.slice(-ICE_DAYS);
  return (
    week.length === ICE_DAYS &&
    week.every((mean) => mean < 0) &&
    week.reduce((sum, mean) => sum + mean, 0) <= ICE_MEAN_C * ICE_DAYS
  );
}

/**
 * Replay complete days from a summer through the present. Cooling accumulates
 * during local autumn/winter; warmth cannot reverse lost leaves. Regrowth is
 * allowed only in local spring/summer and needs sustained accumulated warmth.
 * These degree-day thresholds describe the artwork, not a botanical forecast.
 */
export function foliageHistory(firstDay: number, means: number[], latitude: number): Foliage {
  if (Math.abs(latitude) < TROPIC) return LEAF;
  // A full growing season in the window must earn leaves. Starting dormant
  // also handles polar summers too cold to regrow, without inventing a crown.
  let stage: Foliage = BARE;
  let cool = 0;
  let cold = 0;
  let warmth = 0;
  for (let i = 0; i < means.length; i++) {
    const month = seasonalMonth(new Date((firstDay + i) * DAY).getUTCMonth() + 1, latitude);
    const mean = means[i];
    if (month >= 3 && month <= 8) {
      cool = cold = 0;
      if (stage === LEAF) continue;
      warmth += Math.max(0, mean - 5);
      if (warmth >= 120) stage = LEAF;
      else if (warmth >= 60) stage = YOUNG_LEAF;
      else if (warmth >= 20) stage = BUDS;
    } else {
      warmth = 0;
      if (stage === BARE) continue;
      cool += Math.max(0, 18 - mean);
      if (stage === AUTUMN_LEAF || stage === THIN_LEAF) {
        cold += Math.max(0, 10 - mean);
        if (cold >= 60) {
          stage = stage === AUTUMN_LEAF ? THIN_LEAF : BARE;
          cold = 0;
        }
      } else if (cool >= 55) {
        stage = AUTUMN_LEAF;
      }
    }
  }
  return stage;
}
