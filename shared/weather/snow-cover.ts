// SPDX-License-Identifier: GPL-2.0-or-later
// Lying snow stays while it freezes. The forecast model's snow depth is a
// modelled value, and a new model run can drop it to nothing from one hour to
// the next while the air stays below freezing: on December 15, 2026 it went
// from 3 cm to none at -1.9 degrees, with the snow still on the ground. So in
// frost the scene keeps the deepest snow the service has reported, and above
// freezing the snow goes no faster than a thaw can melt it. A deeper report is
// always taken at once, and the reported depth is the least that lies.
import { record, within } from "../util/json.ts";
import { HOUR } from "../util/time.ts";
import type { ModelSnapshot } from "./open-meteo.ts";
import { PLAUSIBLE } from "./plausible.ts";

/** Snow melts only while the air is warmer than this, in degrees Celsius. */
export const THAW_ABOVE_C = 0;
/**
 * The most a thaw melts, in metres of snow an hour for each degree above
 * freezing: 2 mm, so a centimetre takes five hours at 1 degree. Degree-day
 * melt factors of 2 to 6 mm of water a day for each degree, in fresh snow a
 * tenth as dense as water, come to 1 to 2.5 mm of snow an hour.
 */
export const MELT_M_PER_DEGREE_HOUR = 0.002;
/** The record is read while the air is this cold or colder; warmer, a thaw soon clears snow. */
export const RECORD_UP_TO_C = 3;
/** How far back the record of temperature and depth is read: seven days. */
export const RECORD_HOURS = 7 * 24;

/** Later than any real reading: about the year 5000, in seconds since the epoch. */
const LATEST_SECONDS = 1e11;

/**
 * The snow lying after `hours` at `tempC`, in metres, given what lay before
 * and the depth reported at the end. In frost the cover cannot shrink,
 * whatever is reported. Above freezing it shrinks no faster than it can melt.
 * It is never shallower than the report.
 */
export function lyingAfter(before: number, tempC: number, depthM: number, hours: number): number {
  const melted = tempC > THAW_ABOVE_C ? (tempC - THAW_ABOVE_C) * MELT_M_PER_DEGREE_HOUR * hours : 0;
  return Math.max(depthM, before - melted);
}

/**
 * The snow lying at `now`, in metres, from Open-Meteo's hourly record of
 * temperature and snow depth: the hours of the last seven days that have
 * begun, oldest first. Null when the record cannot be read.
 *
 * An hour with no usable temperature or depth is one the record cannot vouch
 * for. What was kept before it ends there, and its depth as reported, or none,
 * is taken instead.
 */
export function parseSnowRecord(value: unknown, now: number): number | null {
  const hourly = record(record(value).hourly);
  const { time, temperature_2m: temps, snow_depth: depths } = hourly;
  if (!Array.isArray(time) || !Array.isArray(temps) || !Array.isArray(depths)) return null;
  if (temps.length !== time.length || depths.length !== time.length) return null;
  let lying: number | null = null;
  let previous = -Infinity;
  for (let i = 0; i < time.length; i++) {
    const seconds = within(time[i], 0, LATEST_SECONDS);
    if (seconds === null || seconds <= previous) return null;
    previous = seconds;
    const start = seconds * 1000;
    if (start > now) break;
    if (start < now - RECORD_HOURS * HOUR) continue;
    const temp = within(temps[i], ...PLAUSIBLE.tempC);
    const depth = within(depths[i], ...PLAUSIBLE.snowDepthM);
    lying = temp === null || depth === null ? (depth ?? 0) : lyingAfter(lying ?? 0, temp, depth, 1);
  }
  return lying;
}

/** The snow lying at a place, saved so a restart draws it before the record is read. */
export interface SavedSnow {
  key: string;
  lying: number;
  at: number;
}

export interface SnowStore {
  load(): unknown;
  save(value: SavedSnow): void;
}

/** The saved snow for `key`, if it is plausible and from the last seven days. */
export function storedSnow(value: unknown, key: string, now: number): SavedSnow | null {
  const data = record(value);
  const lying = within(data.lying, ...PLAUSIBLE.snowDepthM);
  const at = within(data.at, now - RECORD_HOURS * HOUR, now);
  return data.key === key && lying !== null && at !== null ? { key, lying, at } : null;
}

/** The snow depths a snapshot's reading and hours hold, in metres; null where there is no scene. */
export interface ReportedSnow {
  current: number | null;
  hours: (number | null)[];
}

/** The depths the service reported for a snapshot, read before any lying snow is laid on it. */
export function reportedSnow(model: ModelSnapshot): ReportedSnow {
  return {
    current: model.scene ? model.scene.snow_depth_m : null,
    hours: model.hours.map((hour) => (hour.scene ? hour.scene.snow_depth_m : null)),
  };
}

/**
 * Lays the lying snow on a snapshot: on its reading, given what lay `before`
 * it, `hours` earlier, and from there on each forecast hour in turn.
 * `reported` is what the service gave for them, so laying it again from a
 * newer record starts afresh. Returns the snow lying after the reading, which
 * is what lies before the next.
 *
 * A reading with no scene has no depth or temperature to go by, and leaves
 * what lay before it. An hour with no scene still has its temperature.
 */
export function settle(model: ModelSnapshot, reported: ReportedSnow, before: number, hours: number): number {
  let lying = before;
  if (model.scene && reported.current !== null) {
    lying = lyingAfter(before, model.scene.temp_c, reported.current, hours);
    model.scene.snow_depth_m = lying;
  }
  let carried = lying;
  for (let i = 0; i < model.hours.length; i++) {
    const hour = model.hours[i];
    const depth = reported.hours[i];
    if (hour.scene && depth != null) {
      carried = lyingAfter(carried, hour.scene.temp_c, depth, 1);
      hour.scene.snow_depth_m = carried;
    } else {
      carried = lyingAfter(carried, hour.tempC, 0, 1);
    }
  }
  return lying;
}
