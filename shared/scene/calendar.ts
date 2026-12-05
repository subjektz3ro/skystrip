// SPDX-License-Identifier: GPL-2.0-or-later
// The calendar's part in a scene: the season the artwork shows, the holiday
// decorations, and the nights with fireworks.
import holidayWindows from "../data/holiday-windows.json" with { type: "json" };
import { DEFAULT_SCENE_SETTINGS } from "../model/preferences.ts";
import type { SceneInput } from "../model/scene.ts";
import { HOUR } from "../util/time.ts";
import { NATIONAL_DAYS } from "./national-days.ts";

export type Holiday = "christmas" | "halloween";

// New Year as month * 100 + day: fireworks run from the evening before into the first hour.
const NEW_YEARS_EVE = 1231;
const NEW_YEARS_DAY = 101;
/** Fireworks start at this hour of the evening; the plan also waits for the sun to set. */
const FIREWORKS_FROM_HOUR = 20;

export { seasonalMonth, calendarQuarter, seasonQuarter } from "../model/foliage.ts";

export const Q_WINTER = 0;
export const Q_SUMMER = 2;
export const Q_AUTUMN = 3;

/** The local date as month * 100 + day, the form the holiday and national-day tables use. */
function calendarDay(local: Date): number {
  return (local.getUTCMonth() + 1) * 100 + local.getUTCDate();
}

export function holidayOn(local: Date, input: SceneInput): Holiday | null {
  const today = calendarDay(local);
  const settings = input.settings || DEFAULT_SCENE_SETTINGS;
  const chosen = { christmas: settings.christmasWindow, halloween: settings.halloweenWindow };
  for (const holiday of ["christmas", "halloween"] as const) {
    // Each window is [startMonth, startDay, endMonth, endDay]; one that
    // crosses New Year is stored as two windows.
    const windows = (holidayWindows[holiday] as Record<string, number[][]>)[chosen[holiday]] || [];
    if (windows.some((w) => today >= w[0] * 100 + w[1] && today <= w[2] * 100 + w[3])) return holiday;
  }
  return null;
}

/** A holiday's position in the tables that hold one variant for each. */
export function holidayIndex(holiday: Holiday): number {
  return holiday === "christmas" ? 0 : 1;
}

/**
 * Whether tonight is a fireworks night here: New Year's Eve anywhere, or the
 * country's national day.
 */
export function fireworksNight(local: Date, country: string | undefined): boolean {
  const day = calendarDay(local);
  const hour = local.getUTCHours();
  if ((day === NEW_YEARS_EVE && hour >= FIREWORKS_FROM_HOUR) || (day === NEW_YEARS_DAY && hour < 1)) return true;
  return !!country && NATIONAL_DAYS[country] === day && hour >= FIREWORKS_FROM_HOUR;
}

/**
 * Original House window modes: warm base art (0), TV (1), bedtime lamp (2).
 * A 10–20 minute warm-glow break moves within each evening hour. Hashing the
 * local hour keeps it stable across redraws, forecasts and app restarts.
 */
export function houseWindow(local: Date): number {
  const hour = local.getUTCHours();
  if (hour >= 1 && hour < 5) return 2;
  if (hour >= 1 && hour < 19) return 0;
  const seed = (Math.floor(local.getTime() / HOUR) * 1664525 + 1013904223) >>> 0;
  const start = 10 + (seed % 26);
  const minute = local.getUTCMinutes();
  return minute >= start && minute < start + 10 + ((seed >>> 8) % 11) ? 0 : 1;
}
