// SPDX-License-Identifier: GPL-2.0-or-later
// Reduces the weather, the sun and the season to the steps the packaged
// artwork is indexed by. The calendar's rules are in calendar.ts, the moon in
// moon.ts and fog in fog.ts.
import { mod } from "../util/math.ts";
import { nearest } from "./catalog.ts";
import spec from "../data/catalog-spec.json" with { type: "json" };
import type { Foliage } from "../model/foliage.ts";
import { CLOUD_COVER } from "../model/scene.ts";
import type { SceneInput, SceneWeather } from "../model/scene.ts";
import { DAY, HOUR, MINUTE } from "../util/time.ts";
import {
  calendarQuarter,
  fireworksNight,
  holidayOn,
  houseWindow,
  Q_AUTUMN,
  Q_SUMMER,
  Q_WINTER,
  seasonalMonth,
  seasonQuarter,
} from "./calendar.ts";
import type { Holiday } from "./calendar.ts";

/**
 * Wind speeds, in km/h, at which the artwork changes: foliage stirs, then
 * sways and wisps appear; a campfire leans; rain slants and snow travels
 * sideways; and everything is at its strongest.
 */
export const WIND = { stir: 5, breeze: 8, steady: 12, strong: 25, gale: 50 };

// The sun's height, in degrees, at which the scene's light changes.
/**
 * The end of civil twilight. Details lit by the sky go dark at it; the
 * night-only details (fireflies, aircraft, the dusk birds' absence) wait for
 * the sky to be below it.
 */
export const DARK_BELOW = -6;

/** Below this the night sky takes over: stars, and a moon that glows. */
export const NIGHT_SKY_BELOW = -4;

/** Dusk has ended once the sun is below this. */
export const DUSK_ENDS = -8;

/** Below this the sun is low on the horizon. */
export const LOW_SUN_BELOW = 3;

// The drawn arcs, as fractions of a day. The sun crosses between about 05:30
// and 19:30. The night sky turns from about 19:10 to 04:50, measured from noon
// so that midnight is not a seam.
const SUN_ARC = { from: 0.23, length: 0.58 };
const NIGHT_ARC = { fromNoon: 0.3, length: 0.4 };
/** Cloud cover at or above this hides the sun's disc. */
const SUN_HIDDEN = 0.9;
/** Heat shimmers from this temperature, in °C, ... */
const HEAT_FROM_C = 30;
/** ... under a sun higher than this, in degrees, ... */
const HEAT_SUN_ABOVE = 20;
/** ... in wind below this, in km/h. */
const HEAT_WIND_BELOW = 25;
// The three looks the foliage artwork has; spring is drawn as summer.
export const WINTER = 0;
const SUMMER = 1;
export const AUTUMN = 2;

export type Season = typeof WINTER | typeof SUMMER | typeof AUTUMN;

/** Northern mid-latitude art is used when the latitude is unknown. */
export const DEFAULT_LATITUDE = 40;
/**
 * Cloud cover at or above this hides the moon and the night sky; the sun shows
 * through a little more.
 */
export const OVERCAST = CLOUD_COVER.overcast;

type Side = -1 | 0 | 1;

/**
 * The wind's push across the panel, from -1 (fully leftward) to 1 (fully
 * rightward). Screen-right is east, and `wind_dir` is where the wind comes
 * from. Null when no direction was reported.
 */
function windPush(weather: SceneWeather): number | null {
  const direction = weather.wind_dir;
  if (direction === null || !Number.isFinite(direction)) return null;
  return Math.sin(((direction + 180) * Math.PI) / 180);
}

/** A wind within about 20 degrees of north or south leans foliage neither way. */
const LEAN_FROM = 0.35;

/** Which way the wind leans foliage; 0 when calm, unknown or along the panel. */
export function windSide(weather: SceneWeather): Side {
  const push = windPush(weather) ?? 0;
  return push < -LEAN_FROM ? -1 : push > LEAN_FROM ? 1 : 0;
}

/**
 * Whether the wind carries rain, snow, streaks and smoke toward the left.
 * These always travel one way or the other: a wind with no direction, or
 * none across the panel, heads right.
 */
export function blowsLeft(weather: SceneWeather): boolean {
  // The margin keeps a due-north or due-south wind, whose sine is a rounding error, heading right.
  return (windPush(weather) ?? 0) < -1e-9;
}

/**
 * Dark (at or below `DARK_BELOW`), twilight or day, for details lit by the
 * sky rather than drawn per sky layer.
 */
export function ambientLight(solarElevation: number): number {
  return solarElevation <= DARK_BELOW ? 0 : solarElevation < LOW_SUN_BELOW ? 1 : 2;
}

export function assertFinite(input: SceneInput): void {
  const { weather, environment } = input;
  const values = [
    environment.lunar?.elevation,
    environment.lunar?.horizon,
    environment.lunar?.arc,
    environment.timestamp,
    environment.utcOffsetSeconds,
    environment.solarElevation,
    environment.moonPhase,
    weather.cloud_frac,
    weather.wind_kmh,
    weather.temp_c,
    weather.humidity,
    weather.visibility_m,
    weather.snow_depth_m,
  ];
  if (!values.every(Number.isFinite)) throw new Error("Invalid scene data");
}

/** The conditions that pick artwork, reduced to the catalog's index steps. */
export interface Conditions {
  weather: SceneWeather;
  solarElevation: number;
  /** Local hour of day, 0-23. */
  hour: number;
  /** House window treatment: warm base, television or bedtime lamp. */
  window: number;
  /** Month as the seasons run locally: shifted six months south of the equator. */
  seasonalMonth: number;
  season: Season;
  /** Reconstructed leaf stage; absent in the fixed demonstration scenes. */
  growth?: Foliage;
  /** Winter, spring, summer, autumn as 0-3, for art that distinguishes all four. */
  quarter: number;
  holiday: Holiday | null;
  fireworks: boolean;
  /** Index into the catalog's cloud-cover steps. */
  cloud: number;
  light: number;
  /** The catalog elevation step the sun was rounded to, in degrees. */
  elevation: number;
  style: number;
  /** True for the styles drawn with a rain or storm palette. */
  wetPalette: boolean;
  /** Wind strength step for wisps and smoke, 0-3. */
  wisp: number;
  /** Foliage sway: 0 still, 1 light, 2 swaying, 3 leaning left, 4 leaning right. */
  foliage: number;
  /** Settled snow depth step, 0-3. */
  snow: number;
  /** A hard week has frozen the lakefront's lake. */
  frozen: boolean;
  dry: boolean;
  sunVisible: boolean;
  /** A hot, still afternoon under a high sun, no more than partly cloudy. */
  heat: boolean;
  /** Position of the sun or night sky along its arc, as a catalog step. */
  skyArc: number;
  /** Variant selector cycling through the catalog's seeds. */
  seed: number;
  rawSeed: number;
}

export function conditions(input: SceneInput): Conditions {
  const { weather, environment } = input;
  const local = new Date(environment.timestamp + environment.utcOffsetSeconds * 1000);
  const latitude = input.latitude ?? DEFAULT_LATITUDE;
  const localMonth = seasonalMonth(local.getUTCMonth() + 1, latitude);
  const quarter =
    input.foliage === undefined
      ? seasonQuarter(localMonth, latitude, input.dayMeanC)
      : [0, 2, 3, 0, 1, 0][input.foliage];
  const cloudSteps = spec.clouds.length;
  const cloud = weather.cloud_frac >= OVERCAST ? cloudSteps - 1 : nearest(spec.clouds, weather.cloud_frac);
  const light = nearest(spec.elevations, environment.solarElevation);
  const elevation = spec.elevations[light];
  const sunVisible = !weather.thunder && spec.clouds[cloud] < SUN_HIDDEN && elevation > 0;
  const dry = !(weather.rain || weather.snow || weather.thunder);
  const highSun = sunVisible && spec.clouds[cloud] < CLOUD_COVER.mostly && elevation > HEAT_SUN_ABOVE;
  const nightSky = !weather.thunder && spec.clouds[cloud] < OVERCAST && elevation < NIGHT_SKY_BELOW;
  return {
    weather,
    solarElevation: environment.solarElevation,
    hour: local.getUTCHours(),
    window: houseWindow(local),
    seasonalMonth: localMonth,
    season: quarter === Q_WINTER ? WINTER : quarter === Q_AUTUMN ? AUTUMN : SUMMER,
    growth: input.foliage,
    quarter,
    holiday: holidayOn(local, input),
    fireworks: fireworksNight(local, input.country),
    cloud,
    light,
    elevation,
    ...skyStyle(weather, cloud),
    ...windSteps(weather),
    snow: spec.snowThresholds.filter((threshold) => weather.snow_depth_m >= threshold).length,
    frozen: !!input.frozen,
    dry,
    sunVisible,
    heat: dry && highSun && !weather.fog && weather.temp_c >= HEAT_FROM_C && weather.wind_kmh < HEAT_WIND_BELOW,
    skyArc: skyArcStep(local, sunVisible, nightSky),
    seed: mod(Math.floor(input.seed), spec.seeds.length),
    rawSeed: input.seed,
  };
}

/** The sky's style: dry, rain and snow at each cloud step, then four storm styles. */
function skyStyle(weather: SceneWeather, cloud: number): { style: number; wetPalette: boolean } {
  const cloudSteps = spec.clouds.length;
  const precipitation = weather.snow ? 2 : weather.rain ? 1 : 0;
  const style = weather.thunder
    ? cloudSteps * 3 + (weather.severe ? 2 : 0) + (weather.snow ? 1 : 0)
    : cloud + precipitation * cloudSteps;
  // The rain and storm styles are drawn with a wet palette.
  return { style, wetPalette: (style >= cloudSteps && style < cloudSteps * 2) || style >= cloudSteps * 3 };
}

/** The wind as wisp and foliage steps; a sway strong enough leans the way the wind blows. */
function windSteps(weather: SceneWeather): { wisp: number; foliage: number } {
  const wind = weather.wind_kmh;
  const wisp = wind < WIND.breeze ? 0 : wind < WIND.strong ? 1 : wind < WIND.gale ? 2 : 3;
  if (wind < WIND.stir) return { wisp, foliage: 0 };
  if (wind < WIND.breeze) return { wisp, foliage: 1 };
  const side = windSide(weather);
  return { wisp, foliage: side < 0 ? 3 : side > 0 ? 4 : 2 };
}

/**
 * How far along its drawn arc the sun, or the night sky, is, as a catalog
 * step from one end to the other; 0 when neither is showing.
 */
function skyArcStep(local: Date, sunVisible: boolean, nightSky: boolean): number {
  if (!sunVisible && !nightSky) return 0;
  const day = (local.getUTCHours() * HOUR + local.getUTCMinutes() * MINUTE) / DAY;
  const position = sunVisible
    ? (day - SUN_ARC.from) / SUN_ARC.length
    : (((day + 0.5) % 1) - NIGHT_ARC.fromNoon) / NIGHT_ARC.length;
  return Math.round(Math.min(1, Math.max(0, position)) * (spec.arcSteps - 1));
}

/** June to August, as the seasons run locally. */
export function isSummer(c: Conditions): boolean {
  return calendarQuarter(c.seasonalMonth) === Q_SUMMER;
}

/** December to February, as the seasons run locally. */
export function isWinter(c: Conditions): boolean {
  return calendarQuarter(c.seasonalMonth) === Q_WINTER;
}

/** `seed` reduced to 0..n-1, for details that show on some seeds; safe for negative seeds. */
export function onSeed(seed: number, n: number): number {
  return mod(Math.floor(seed), n);
}
