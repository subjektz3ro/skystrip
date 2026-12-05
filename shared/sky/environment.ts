// SPDX-License-Identifier: GPL-2.0-or-later
// Sun and moon position, lunar phase and eclipses for a place and time, from
// the Astral/NOAA and Meeus equations in ./ephemeris.
import { onGlobe } from "../model/place.ts";
import { MOON_PHASE_SCALE } from "../model/scene.ts";
import type { SkyEnvironment } from "../model/scene.ts";
import { DAY, HOUR, MAX_UTC_OFFSET_SECONDS, MINUTE } from "../util/time.ts";
import { DateParts, math, mod, round } from "./python.js";
import { julianDay, MOON_RADIUS } from "./ephemeris/time.js";
import {
  sun_declination,
  eq_of_time,
  refraction_at_zenith,
  _phase_asfloat,
  moon_position,
  _eclipse_at_lunation,
  _overlap_area,
} from "./ephemeris/generated.js";
const { radians, degrees } = math;

/**
 * A body's place on the sky as the ephemeris gives it: angles in radians,
 * distance in Earth radii.
 */
interface BodyPosition {
  right_ascension: number;
  declination: number;
  distance: number;
}

const MINUTES_PER_DAY = DAY / MINUTE;
/** The Julian day of the J2000 epoch, noon on 1 January 2000. */
const J2000 = 2451545;
const DAYS_PER_JULIAN_CENTURY = 36525;
/** The sun's elevation is computed no nearer a pole than this, in degrees, as Astral does. */
const MAX_SOLAR_LATITUDE = 89.8;
/** Atmospheric refraction at the horizon, in degrees: 34 arcminutes. */
const HORIZON_REFRACTION = 34 / 60;
/** Lunations in a year, for Meeus's lunation number. */
const LUNATIONS_PER_YEAR = 12.3685;
/** Lunations examined either side of the current one when looking for an eclipse. */
const LUNATION_SPAN = 2;
/** Below this a divisor counts as zero. */
const EPSILON = 1e-12;

/**
 * The sun's apparent elevation above the horizon, in degrees, with
 * atmospheric refraction. `timestamp` is in milliseconds since the epoch;
 * `latitude` and `longitude` are in degrees, north and east positive.
 */
export function solarElevation(timestamp: number, latitude: number, longitude: number): number {
  const utc = new DateParts(timestamp);
  const century = (julianDay(utc, true) - J2000) / DAYS_PER_JULIAN_CENTURY;
  const declination = sun_declination(century);
  const eqtime = eq_of_time(century);
  latitude = Math.max(-MAX_SOLAR_LATITUDE, Math.min(MAX_SOLAR_LATITUDE, latitude));
  // True solar time in minutes; the sun moves a degree of longitude every four.
  const solar = mod(utc.hour * 60 + utc.minute + utc.second / 60 + eqtime + 4 * longitude, MINUTES_PER_DAY);
  const hourangle = solar / 4 - 180;
  const cosine =
    Math.cos(radians(latitude)) * Math.cos(radians(declination)) * Math.cos(radians(hourangle)) +
    Math.sin(radians(latitude)) * Math.sin(radians(declination));
  const zenith = degrees(Math.acos(Math.max(-1, Math.min(1, cosine))));
  return 90 - (zenith - refraction_at_zenith(zenith));
}

/**
 * The moon's phase on Astral's scale: 0 new, 7 first quarter, 14 full, 21
 * last quarter, up to but not including 28. The phase is that of the local
 * date at `offsetSeconds` from UTC.
 */
export function lunarPhase(timestamp: number, offsetSeconds = 0): number {
  const phase = _phase_asfloat(new DateParts(timestamp, offsetSeconds));
  return phase >= MOON_PHASE_SCALE ? phase - MOON_PHASE_SCALE : phase;
}

/**
 * Where the moon is in the sky. `elevation` is that of the moon's centre, in
 * degrees; it is up when above `horizon`, the elevation at which its upper
 * limb appears. `arc` is its progress from rising (0) to setting (1), and 0.5
 * where it never rises.
 */
export function lunarPosition(timestamp: number, latitude: number, longitude: number): SkyEnvironment["lunar"] {
  const daysSinceJ2000 = julianDay(new DateParts(timestamp), true) - J2000;
  const position: BodyPosition = moon_position(daysSinceJ2000);
  const centuries = daysSinceJ2000 / DAYS_PER_JULIAN_CENTURY;
  // Greenwich mean sidereal time, in degrees (Meeus, chapter 12).
  const gmst = mod(
    280.46061837 + 360.98564736629 * daysSinceJ2000 + 0.000387933 * centuries ** 2 + centuries ** 3 / 38710000,
    360,
  );
  const hourangle = radians(gmst + longitude) - position.right_ascension;
  const sinHourAngle = Math.sin(hourangle);
  const cosHourAngle = Math.cos(hourangle);
  const sinDeclination = Math.sin(position.declination);
  const cosDeclination = Math.cos(position.declination);
  const sinLatitude = Math.sin(radians(latitude));
  const cosLatitude = Math.cos(radians(latitude));
  const x = -cosHourAngle * cosDeclination * sinLatitude + sinDeclination * cosLatitude;
  const y = -sinHourAngle * cosDeclination;
  const elevation = degrees(
    Math.atan2(cosHourAngle * cosDeclination * cosLatitude + sinDeclination * sinLatitude, Math.sqrt(x * x + y * y)),
  );
  // USNO's upper-limb horizon: lunar parallax minus semidiameter and
  // standard 34-arcminute refraction. Astral's distance is in Earth radii.
  const horizon =
    degrees(Math.asin(1 / position.distance) - Math.asin(MOON_RADIUS / position.distance)) - HORIZON_REFRACTION;
  const denominator = cosLatitude * cosDeclination;
  // The cosine of the hour angle at which the moon crosses the horizon. At a
  // pole there is no crossing: the moon stays up or stays down.
  const crossing =
    Math.abs(denominator) < EPSILON
      ? elevation >= horizon
        ? -1
        : 1
      : (Math.sin(radians(horizon)) - sinLatitude * sinDeclination) / denominator;
  const halfArc = Math.acos(Math.min(1, Math.max(-1, crossing)));
  const angle = mod(hourangle + Math.PI, Math.PI * 2) - Math.PI;
  const arc = halfArc > EPSILON ? Math.min(1, Math.max(0, (angle + halfArc) / (2 * halfArc))) : 0.5;
  return { elevation, horizon, arc };
}

// The eclipses near the day last asked about. Finding them is costly and the
// answer changes slowly, so it is worked out once per UTC day.
type Eclipse = NonNullable<ReturnType<typeof _eclipse_at_lunation>>;
let cachedEclipseDay = NaN;
let cachedEclipses: Eclipse[] = [];

/**
 * The lunar eclipse in progress, or null. Lengths are in units of the moon's
 * radius, in the plane through the moon: `umbra_dx` and `umbra_dy` are the
 * offsets between the moon's centre and the umbra's, along and across the
 * moon's path; `umbra_r` is the umbra's radius; `obscuration` is the fraction
 * of the disc inside it.
 */
export function eclipseState(timestamp: number): SkyEnvironment["eclipse"] {
  const day = Math.floor(timestamp / DAY);
  if (day !== cachedEclipseDay) {
    const date = new Date(timestamp);
    const year = date.getUTCFullYear();
    const dayOfYear = Math.floor((timestamp - Date.UTC(year, 0, 1)) / DAY);
    // Meeus's lunation number for the nearest full moon: a whole number plus a half.
    const lunation = round((year + dayOfYear / 365.25 - 2000) * LUNATIONS_PER_YEAR - 0.5) + 0.5;
    cachedEclipses = [];
    for (let step = -LUNATION_SPAN; step <= LUNATION_SPAN; step++) {
      const eclipse = _eclipse_at_lunation(lunation + step);
      if (eclipse) cachedEclipses.push(eclipse);
    }
    cachedEclipseDay = day;
  }
  for (const eclipse of cachedEclipses) {
    const radius = eclipse.penumbral_radius + MOON_RADIUS;
    const chord = radius * radius - eclipse.gamma * eclipse.gamma;
    if (chord <= 0) continue;
    // Time from first or last contact with the penumbra to greatest eclipse.
    const half = (Math.sqrt(chord) / eclipse.hourly_motion) * HOUR;
    if (timestamp < eclipse.greatest - half || timestamp > eclipse.greatest + half) continue;
    const along = eclipse.hourly_motion * ((timestamp - eclipse.greatest) / HOUR);
    const separation = Math.hypot(along, eclipse.gamma);
    const inUmbra = separation < eclipse.umbral_radius + MOON_RADIUS;
    return {
      in_umbra: inUmbra,
      umbra_dx: along / MOON_RADIUS,
      umbra_dy: eclipse.gamma / MOON_RADIUS,
      umbra_r: eclipse.umbral_radius / MOON_RADIUS,
      obscuration: _overlap_area(MOON_RADIUS, eclipse.umbral_radius, separation) / (Math.PI * MOON_RADIUS ** 2),
    };
  }
  return null;
}

/**
 * Everything the scene needs to know about the sky at one place and time. An
 * eclipse is reported only while the moon is up. Throws when an argument is
 * not finite or is out of range.
 */
export function environmentAt(
  timestamp: number,
  latitude: number,
  longitude: number,
  utcOffsetSeconds: number,
): SkyEnvironment {
  if (
    ![timestamp, latitude, longitude, utcOffsetSeconds].every(Number.isFinite) ||
    !onGlobe(latitude, longitude) ||
    Math.abs(utcOffsetSeconds) > MAX_UTC_OFFSET_SECONDS
  ) {
    throw new Error("Invalid sky location or time");
  }
  const lunar = lunarPosition(timestamp, latitude, longitude);
  let eclipse = eclipseState(timestamp);
  if (eclipse && lunar.elevation <= lunar.horizon) eclipse = null;
  return {
    timestamp,
    utcOffsetSeconds,
    solarElevation: solarElevation(timestamp, latitude, longitude),
    moonPhase: lunarPhase(timestamp, utcOffsetSeconds),
    lunar,
    eclipse,
  };
}
