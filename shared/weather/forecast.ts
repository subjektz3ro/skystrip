// SPDX-License-Identifier: GPL-2.0-or-later
// The forecast as the wheel steps through it: a run of consecutive hours with
// no gap, and how each hour is labelled. Nothing here fetches or draws, so a
// wheel detent costs no request.
import { monthDay, timeOfDay } from "../model/units.ts";
import type { ClockFormat, SceneWeather } from "../model/scene.ts";
import { FORECAST_MAX_AGE_MS, freshForecast, FUTURE_HOURS } from "../model/weather.ts";
import { HOUR } from "../util/time.ts";
import type { Hour } from "../model/weather.ts";

// The wheel asks for this list on every detent, and building it is slow on
// the bar. The answer only changes when the forecast is replaced, goes stale,
// or the clock passes an hour boundary, so the last one is kept until then.
interface CachedHours {
  hours: Hour[];
  count: number;
  fetchedAt: number;
  /** The answer holds for `from <= now < until`. */
  from: number;
  until: number;
  result: Hour[];
}
let cached: CachedHours | null = null;

/**
 * The contiguous future hours the wheel may step through, nearest first.
 * Empty when the forecast is older than two hours. Treat the result as
 * read-only: it may be returned again.
 */
export function availableHours(hours: Hour[], fetchedAt: number, now: number): Hour[] {
  const last = cached;
  const sameForecast = last?.hours === hours && last.count === hours.length && last.fetchedAt === fetchedAt;
  if (last && sameForecast && now >= last.from && now < last.until) return last.result;
  const result = contiguousHours(hours, fetchedAt, now);
  // The result holds until the forecast expires or `now` crosses a point where
  // an hour enters or leaves the "starts within the next hour" window.
  let until = now + 1;
  if (freshForecast(fetchedAt, now)) until = fetchedAt + FORECAST_MAX_AGE_MS + 1;
  else if (now - fetchedAt > FORECAST_MAX_AGE_MS) until = Infinity;
  for (const hour of hours) {
    if (hour.start > now && hour.start < until) until = hour.start;
    if (hour.start - HOUR > now && hour.start - HOUR < until) until = hour.start - HOUR;
  }
  cached = { hours, count: hours.length, fetchedAt, from: now, until, result };
  return result;
}

/** A forecast hour with everything the artwork needs. */
export type SceneHour = Hour & { scene: SceneWeather };

function hasScene(hour: Hour): hour is SceneHour {
  return !!hour.scene;
}

/**
 * Up to `limit` consecutive hours starting with the one that begins at
 * `first`. The run stops at the first hour that is missing, duplicated or has
 * no scene, or that `accept` turns down: a gap must not become made-up
 * sunshine, or an unnoticed jump of several hours for one wheel detent.
 */
export function hourRun(hours: Hour[], first: number, limit: number, accept?: (start: number) => boolean): SceneHour[] {
  const slots: Hour[] = [];
  const counts: number[] = [];
  for (const hour of hours) {
    // Provider hours may fall at :30 or :45 UTC in fractional-offset zones,
    // so slots are counted from `first` rather than from the top of an hour.
    const index = (hour.start - first) / HOUR;
    if (!Number.isInteger(index) || index < 0 || index >= limit) continue;
    slots[index] = hour;
    counts[index] = (counts[index] || 0) + 1;
  }
  const run: SceneHour[] = [];
  for (let i = 0; i < limit && (!accept || accept(first + i * HOUR)); i++) {
    const hour = slots[i];
    if (counts[i] !== 1 || !hasScene(hour)) break;
    run.push(hour);
  }
  return run;
}

function contiguousHours(hours: Hour[], fetchedAt: number, now: number): Hour[] {
  if (!freshForecast(fetchedAt, now)) return [];
  const upcoming = hours.filter((hour) => hour.start > now && hour.start <= now + HOUR).map((hour) => hour.start);
  return upcoming.length ? hourRun(hours, Math.min(...upcoming), FUTURE_HOURS) : [];
}

/**
 * The hour `delta` detents from the one starting at `at`, or from the present
 * when `at` is null. Null means the present: the wheel was turned back to it.
 */
export function moveHour(hours: Hour[], at: number | null, delta: number): Hour | null {
  const current = at === null ? 0 : hours.findIndex((hour) => hour.start === at) + 1;
  const next = Math.max(0, Math.min(hours.length, current + Math.trunc(delta)));
  return next ? hours[next - 1] : null;
}

/** How `hourLabel` writes an hour. */
export interface HourLabelOptions {
  clock?: ClockFormat;
  /** Puts the date in front: "11/1 2AM". */
  date?: boolean;
  /** Marks the time as UTC, for a place whose local time is not known. */
  utc?: boolean;
}

/**
 * An hour as the wheel's readout shows it: "3PM" or "3:30PM", or "15:00" in
 * the 24-hour format. A whole hour is read at a glance without its zeros.
 * `offset` is in seconds.
 */
export function hourLabel(at: number, offset: number, options: HourLabelOptions = {}): string {
  const time = timeOfDay(at, offset, { clock: options.clock, dropZeroMinutes: true, meridiem: "" });
  const day = options.date ? monthDay(at, offset) + " " : "";
  return day + time + (options.utc ? " UTC" : "");
}
