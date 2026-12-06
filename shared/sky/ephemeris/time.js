// @ts-check
// SPDX-License-Identifier: GPL-2.0-or-later
// Julian day numbers and the geometry of a lunar eclipse, after Meeus,
// "Astronomical Algorithms". Hand-written; the generated ephemeris calls both.

const SECONDS_PER_DAY = 86400;

/** The Moon's radius, in Earth equatorial radii. */
export const MOON_RADIUS = 0.2725;

// Radii of Earth's shadow where the Moon crosses it, in Earth equatorial
// radii, before each eclipse's own correction `u` (Meeus, chapter 54).
const UMBRA_RADIUS = 0.7403;
const PENUMBRA_RADIUS = 1.2848;

/**
 * Calendar fields, with months counted from 1.
 *
 * @typedef {object} CalendarFields
 * @property {number} year
 * @property {number} month
 * @property {number} day
 * @property {number} hour
 * @property {number} minute
 * @property {number} second
 */

/**
 * The Julian day of a Gregorian calendar date (Meeus, chapter 7).
 *
 * @param {CalendarFields} at
 * @param {boolean} [includeTime] Adds the time of day as a fraction; otherwise
 *   the result is for 00:00.
 * @returns {number}
 */
export function julianDay(at, includeTime = false) {
  let year = at.year;
  let month = at.month;
  const fraction = includeTime ? (at.hour * 3600 + at.minute * 60 + at.second) / SECONDS_PER_DAY : 0;
  // January and February count as months 13 and 14 of the year before.
  if (month <= 2) {
    year--;
    month += 12;
  }
  const century = Math.trunc(year / 100);
  const gregorianCorrection = 2 - century + Math.trunc(century / 4);
  return (
    Math.trunc(365.25 * (year + 4716)) +
    Math.trunc(30.6001 * (month + 1)) +
    at.day +
    fraction +
    gregorianCorrection -
    1524.5
  );
}

/**
 * The circumstances of one lunar eclipse. Distances are in Earth equatorial
 * radii, measured in the plane through the Moon.
 *
 * @typedef {object} LunarEclipse
 * @property {number} greatest Time of greatest eclipse, in milliseconds since
 *   the epoch.
 * @property {number} gamma Least distance from the Moon's centre to the
 *   shadow's axis; negative when the Moon passes south of it.
 * @property {number} u Correction to the shadow's radii for this eclipse.
 * @property {number} hourly_motion The Moon's speed across the shadow, per
 *   hour.
 * @property {number} umbral_radius
 * @property {number} penumbral_radius
 * @property {number} penumbral_magnitude The fraction of the Moon's diameter
 *   inside the penumbra at greatest eclipse.
 */

/**
 * The eclipse with these circumstances, with the shadow's radii and the
 * penumbral magnitude worked out.
 *
 * @param {number} greatest
 * @param {number} gamma
 * @param {number} u
 * @param {number} hourly_motion
 * @returns {LunarEclipse}
 */
export function lunarCircumstance(greatest, gamma, u, hourly_motion) {
  const umbral_radius = UMBRA_RADIUS - u;
  const penumbral_radius = PENUMBRA_RADIUS + u;
  return {
    greatest,
    gamma,
    u,
    hourly_motion,
    umbral_radius,
    penumbral_radius,
    penumbral_magnitude: (penumbral_radius + MOON_RADIUS - Math.abs(gamma)) / (2 * MOON_RADIUS),
  };
}
