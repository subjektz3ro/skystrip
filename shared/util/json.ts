// SPDX-License-Identifier: GPL-2.0-or-later
// Narrowing helpers for untrusted JSON from providers and saved storage.

type JsonRecord = Record<string, unknown>;

/** The value as a plain object, or an empty object for anything else. */
export function record(value: unknown): JsonRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? (value as JsonRecord) : {};
}

/** A finite number, or null. Strings are never coerced. */
export function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** A finite number within [low, high], or null. */
export function within(value: unknown, low: number, high: number): number | null {
  const number = finite(value);
  return number !== null && number >= low && number <= high ? number : null;
}

export function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}
