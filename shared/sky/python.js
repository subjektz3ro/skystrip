// @ts-check
// SPDX-License-Identifier: GPL-2.0-or-later
// Python arithmetic semantics for the generated ephemeris in ./ephemeris.
// The generator emits calls to these helpers so its output keeps the original
// evaluation order of the Astral and Meeus equations it is derived from.

/** @type {(left: number, right: number) => number} */
export const add = (left, right) => left + right;

/** @type {(left: number, right: number) => number} */
export const mul = (left, right) => left * right;

/** Python's `int()` of a float: truncation toward zero. */
export const int = Math.trunc;

export const abs = Math.abs;

/**
 * Python's `%`: the result takes the sign of the divisor.
 *
 * @param {number} dividend
 * @param {number} divisor
 * @returns {number}
 */
export function mod(dividend, divisor) {
  const value = dividend % divisor;
  return value && value < 0 !== divisor < 0 ? value + divisor : value;
}

/** Python's `round`: halves go to the nearest even integer. */
export { roundHalfEven as round } from "../util/math.ts";

/** The members of Python's `math` module that the ephemeris uses. Angles are in radians. */
export const math = {
  pi: Math.PI,
  sin: Math.sin,
  cos: Math.cos,
  sqrt: Math.sqrt,
  asin: Math.asin,
  acos: Math.acos,
  atan2: Math.atan2,
  tan: Math.tan,
  /** @type {(degrees: number) => number} */
  radians: (degrees) => degrees * (Math.PI / 180),
  /** @type {(radians: number) => number} */
  degrees: (radians) => radians * (180 / Math.PI),
};

/** Calendar fields of an instant, in UTC or at a fixed offset in seconds. */
export class DateParts {
  /**
   * @param {number} ms The instant, in milliseconds since the epoch.
   * @param {number} [offset] Seconds east of UTC whose local calendar is wanted.
   */
  constructor(ms, offset = 0) {
    this.ms = ms;
    const date = new Date(ms + offset * 1000);
    this.year = date.getUTCFullYear();
    /** Counted from 1. */
    this.month = date.getUTCMonth() + 1;
    this.day = date.getUTCDate();
    this.hour = date.getUTCHours();
    this.minute = date.getUTCMinutes();
    this.second = date.getUTCSeconds();
  }
}
