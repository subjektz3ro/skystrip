// SPDX-License-Identifier: GPL-2.0-or-later
// Durations in milliseconds, and the one reader for the timestamps providers send.

export const MINUTE = 60 * 1000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
/** Furthest a local time is from UTC, in seconds: 14 hours (Kiribati). */
export const MAX_UTC_OFFSET_SECONDS = 14 * 3600;

/** The local calendar day of `at`, `offsetSeconds` from UTC, as a count of days since the epoch. */
export function localDay(at: number, offsetSeconds: number): number {
  return Math.floor((at + offsetSeconds * 1000) / DAY);
}

/** True when the calendar and clock fields name a real moment. */
export function realDateTime(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  second: number,
): boolean {
  if (month < 1 || month > 12 || day < 1 || hour > 23 || minute > 59 || second > 59) return false;
  return day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** The longest timestamp read; anything longer is not one. */
export const MAX_TIMESTAMP_CHARS = 64;

const ISO_INSTANT = /^(\d{4})-(\d\d)-(\d\d)[Tt ](\d\d):(\d\d)(?::(\d\d)(\.\d+)?)?([Zz]|[+-]\d\d:\d\d)$/;

/**
 * An ISO 8601 date and time with an explicit offset, as milliseconds since
 * the epoch, or NaN unless it names a real date, time and offset. Read field
 * by field rather than with `Date.parse`, whose accepted forms vary between
 * runtimes.
 */
export function isoInstant(value: string): number {
  const match = value.length <= MAX_TIMESTAMP_CHARS ? ISO_INSTANT.exec(value) : null;
  if (!match) return NaN;
  const [year, month, day, hour, minute, second] = match.slice(1, 7).map((part) => Number(part || 0));
  if (year < 1 || !realDateTime(year, month, day, hour, minute, second)) return NaN;
  const zone = match[8];
  let offset = 0;
  if (zone.length > 1) {
    const hours = Number(zone.slice(1, 3));
    const minutes = Number(zone.slice(4));
    if (hours > 23 || minutes > 59) return NaN;
    offset = (hours * 60 + minutes) * MINUTE * (zone[0] === "-" ? -1 : 1);
  }
  // setUTCFullYear, unlike Date.UTC, does not read years below 100 as 19xx.
  const instant = new Date(0);
  instant.setUTCFullYear(year, month - 1, day);
  instant.setUTCHours(hour, minute, second, 0);
  return instant.getTime() + Number(match[7] || 0) * 1000 - offset;
}
