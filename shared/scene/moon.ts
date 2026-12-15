// SPDX-License-Identifier: GPL-2.0-or-later
// The moon as a scene draws it: where it is, which face shows, and how much
// light it casts.
import spec from "../data/catalog-spec.json" with { type: "json" };
import { MOON_PHASE_SCALE } from "../model/scene.ts";
import type { SceneInput } from "../model/scene.ts";
import { mod } from "../util/math.ts";
import { DEFAULT_LATITUDE, NIGHT_SKY_BELOW, OVERCAST } from "./conditions.ts";

const SYNODIC_MONTH = 29.530588;

/** The rounder month the moon-phase artwork was drawn against. */
const ART_MONTH = 29.53;

export interface Moon {
  /** Above the local horizon and not hidden by cloud. */
  visible: boolean;
  /** Shown as a pale daytime disc without glow. */
  daytime: boolean;
  /** Position along its path across the sky, as a catalog step. */
  arc: number;
  /** Which face to draw. */
  phase: number;
  /** How much light it casts on the scene. */
  lightPhase: number;
  /** Lit enough to cast light at all: not new, and not in total eclipse. */
  casting: boolean;
}

/** The light phase of a new moon, which casts no light. */
export const NEW_MOON = 0;
// Eclipse faces follow the ordinary phases: shadow entering, total, leaving.
const ECLIPSE_ENTERING = 0;
const TOTAL_ECLIPSE = 1;
const ECLIPSE_LEAVING = 2;

/** The share of the moon's disc in shadow from which an eclipse shows. */
const ECLIPSE_SHOWS_ABOVE = 0.05;
/** The share of the disc in shadow from which an eclipse counts as total. */
const ECLIPSE_TOTAL_FROM = 0.9;

/**
 * For each of the sun's arc steps, the moon's arc steps at which the two discs
 * share a pixel. The sky art draws the sun along one arc (columns 4 to 43) and
 * the moon along another (columns 20 to 44), each as the same 37-pixel disc, so
 * on the strip they meet while they are far apart in the sky. From the art's
 * own disc positions.
 */
const MOON_ON_SUN: readonly (readonly number[])[] = [[], [], [0], [0, 1, 2], [1, 2, 3, 4], [3, 4, 5], [5, 6]];

/** Whether the moon's disc at arc step `moonArc` lies on the sun's at `sunArc`. */
export function moonOnSun(moonArc: number, sunArc: number): boolean {
  return MOON_ON_SUN[sunArc].includes(moonArc);
}

export function moonState(input: SceneInput): Moon {
  const { weather, environment } = input;
  const southern = (input.latitude ?? DEFAULT_LATITUDE) < 0;
  const lunar = environment.lunar;
  const visible = !weather.thunder && weather.cloud_frac < OVERCAST && lunar.elevation > lunar.horizon;
  // The artwork is indexed by fraction of the synodic month.
  const age = (environment.moonPhase / MOON_PHASE_SCALE) * SYNODIC_MONTH;
  const fraction = mod(age, ART_MONTH) / ART_MONTH;
  let phase = Math.round(fraction * spec.lunarPhases) % spec.lunarPhases;
  let lightPhase = Math.round(fraction * spec.moonPhases) % spec.moonPhases;
  // South of the equator the lit side is mirrored. This reuses the opposite
  // phase's art; it is not the exact tilt.
  if (southern) phase = (spec.lunarPhases - phase) % spec.lunarPhases;
  const eclipse = environment.eclipse;
  if (visible && eclipse?.in_umbra && eclipse.obscuration > ECLIPSE_SHOWS_ABOVE) {
    const entering = eclipse.umbra_dx <= 0;
    let variant =
      eclipse.obscuration >= ECLIPSE_TOTAL_FROM ? TOTAL_ECLIPSE : entering ? ECLIPSE_ENTERING : ECLIPSE_LEAVING;
    // South of the equator the shadow crosses the other way.
    if (southern) variant = ECLIPSE_LEAVING - variant;
    phase = spec.lunarPhases + variant;
    lightPhase = spec.moonPhases + variant;
  }
  return {
    visible,
    daytime: environment.solarElevation >= NIGHT_SKY_BELOW,
    arc: Math.round(Math.min(1, Math.max(0, lunar.arc)) * (spec.arcSteps - 1)),
    phase,
    lightPhase,
    casting: lightPhase !== NEW_MOON && lightPhase !== spec.moonPhases + TOTAL_ECLIPSE,
  };
}
