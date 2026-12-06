// SPDX-License-Identifier: GPL-2.0-or-later
// How thick the fog or haze over a scene is.
import type { Conditions } from "./conditions.ts";

/** Visibility, in metres, below which the air is drawn as haze or fog. */
const HAZY_BELOW_M = 5000;

/** Relative humidity, in percent, from which air mists over at a low sun. */
const MIST_FROM_HUMIDITY = 88;
/** Humid air mists over while the sun is lower than this, in degrees. */
const MIST_SUN_BELOW = 12;

/** The value `share` (0 to 1) of the way through a [low, high] range. */
function between(range: number[], share: number): number {
  return range[0] + (range[1] - range[0]) * share;
}

/**
 * Fog density (0 to 1) of haze, as [thinnest, thickest]: at the edge of haze,
 * and with nothing visible.
 */
const HAZE_DENSITY = [0.3, 0.65];
/** Fog density (0 to 1) of mist, as [thinnest, thickest]. */
const MIST_DENSITY = [0.25, 0.55];
/** Mist is at its thickest this many points of humidity above where it starts. */
const MIST_HUMIDITY_SPAN = 10;
/** Reported fog is at least this dense, whatever the numbers say. */
const REPORTED_FOG_DENSITY = 0.4;

/** Fog density from visibility, or from humid air at low sun; 0 for none. */
export function fogDensity(c: Conditions): number {
  const { visibility_m: visibility, humidity, fog } = c.weather;
  let density = 0;
  // Haze thickens as visibility falls to nothing.
  if (visibility < HAZY_BELOW_M) {
    density = between(HAZE_DENSITY, 1 - visibility / HAZY_BELOW_M);
  }
  // Morning and evening mist thickens with humidity.
  else if (humidity >= MIST_FROM_HUMIDITY && c.solarElevation < MIST_SUN_BELOW) {
    density = between(MIST_DENSITY, Math.min(1, (humidity - MIST_FROM_HUMIDITY) / MIST_HUMIDITY_SPAN));
  }
  // Reported fog is at least moderately thick, whatever the numbers say.
  return fog ? Math.max(density, REPORTED_FOG_DENSITY) : density;
}
