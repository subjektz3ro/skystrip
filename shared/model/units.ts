// SPDX-License-Identifier: GPL-2.0-or-later
// Temperatures, wind speeds and times of day as they are shown, in the chosen
// units and clock format.
import { roundHalfEven } from "../util/math.ts";
import type { ClockFormat, Units } from "./scene.ts";

const KMH_PER_MPH = 1.609344;

/** A wind speed in the units that go with the temperature choice. */
export function windSpeed(kmh: number, units: Units): string {
  return units === "c" ? `${Math.round(kmh)} km/h` : `${Math.round(kmh / KMH_PER_MPH)} mph`;
}

/** A temperature as the whole degrees shown everywhere, in the chosen units ("c" or "f"). */
export function displayDegrees(celsius: number, units: Units): number {
  return roundHalfEven(units === "c" ? celsius : (celsius * 9) / 5 + 32);
}

export function temperature(celsius: number, units: Units): string {
  return displayDegrees(celsius, units) + units.toUpperCase();
}

/** How a time of day is written. */
export interface TimeStyle {
  /** The 12-hour clock unless "24". */
  clock?: ClockFormat;
  /** Leaves ":00" off a 12-hour time on the hour: "3PM". */
  dropZeroMinutes?: boolean;
  /** What goes between a 12-hour time and AM or PM; without it, neither is written. */
  meridiem?: "" | " ";
}

/**
 * The time of day at `at`, `offset` seconds from UTC: "15:05" or "07:05" in
 * the 24-hour format, and "3:05", "3:05PM" or "3:05 PM" in the 12-hour one.
 */
export function timeOfDay(at: number, offset: number, style: TimeStyle = {}): string {
  const local = new Date(at + offset * 1000);
  const hour = local.getUTCHours();
  const minutes = String(local.getUTCMinutes()).padStart(2, "0");
  if (style.clock === "24") return `${String(hour).padStart(2, "0")}:${minutes}`;
  const shownMinutes = style.dropZeroMinutes && minutes === "00" ? "" : ":" + minutes;
  const meridiem = style.meridiem === undefined ? "" : style.meridiem + (hour < 12 ? "AM" : "PM");
  return `${hour % 12 || 12}${shownMinutes}${meridiem}`;
}

/** The local date at `at`, `offset` seconds from UTC, as month/day: "3/9". */
export function monthDay(at: number, offset: number): string {
  const local = new Date(at + offset * 1000);
  return `${local.getUTCMonth() + 1}/${local.getUTCDate()}`;
}
