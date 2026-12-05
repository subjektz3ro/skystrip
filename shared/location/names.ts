// SPDX-License-Identifier: GPL-2.0-or-later
// Country codes, time-zone names and place names as the bar can show them:
// the firmware draws ASCII only, so accents are folded to plain letters.
import countries from "../data/countries.json" with { type: "json" };
import { ascii, foldAccents } from "../util/text.ts";

/**
 * A country as [ISO 3166-1 alpha-2 code, name]. The first, with an empty
 * code, stands for worldwide.
 */
type Country = readonly [code: string, name: string];
export const COUNTRIES = countries as unknown as readonly Country[];

/** The code of the country at `index` in `COUNTRIES`, or "" for worldwide. */
export function countryCodeAt(index: number): string {
  return COUNTRIES[index][0];
}

/** The name of the country at `index` in `COUNTRIES`. */
export function countryNameAt(index: number): string {
  return COUNTRIES[index][1];
}

/** Where the country with this code is in `COUNTRIES`, or -1. */
export function countryIndex(code: string): number {
  return COUNTRIES.findIndex(([entry]) => entry === code);
}

export const MAX_NAME = 100;

export function countryCode(value: unknown): string | undefined {
  const known = typeof value === "string" && /^[A-Z]{2}$/.test(value) && countryIndex(value) >= 0;
  return known ? (value as string) : undefined;
}

export function timezoneName(value: unknown): string | undefined {
  return typeof value === "string" && /^[A-Za-z0-9_+/-]{1,64}$/.test(value) ? value : undefined;
}

/** A place name the firmware's ASCII-only text can draw. */
export function readableName(value: string): string {
  return ascii(foldAccents(value));
}
