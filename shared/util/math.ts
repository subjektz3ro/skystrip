// SPDX-License-Identifier: GPL-2.0-or-later
// Arithmetic the language lacks.

/** `value` modulo `n`, always in 0..n-1: JavaScript's `%` keeps the sign of a negative `value`. */
export function mod(value: number, n: number): number {
  return ((value % n) + n) % n;
}

/**
 * `value` rounded to the nearest integer, halves to the even neighbour, as
 * Python's `round` does: 0.5 and -0.5 both give 0.
 */
export function roundHalfEven(value: number): number {
  const floor = Math.floor(value);
  if (value - floor !== 0.5) return Math.round(value);
  return floor % 2 === 0 ? floor : floor + 1;
}
