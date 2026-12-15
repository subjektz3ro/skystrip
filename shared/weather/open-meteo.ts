// SPDX-License-Identifier: GPL-2.0-or-later
// Open-Meteo's forecast response as current conditions and hourly rows.
// Every field is range-checked; a row missing something the artwork needs
// keeps its temperature and the weather code's own words but gets no scene.
import { timezoneName } from "../location/names.ts";
import { record, within } from "../util/json.ts";
import { FUTURE_HOURS, fresh } from "../model/weather.ts";
import { HOUR, MAX_UTC_OFFSET_SECONDS } from "../util/time.ts";
import type { Hour, Observation } from "../model/weather.ts";
import type { SceneWeather } from "../model/scene.ts";
import { PLAUSIBLE } from "./plausible.ts";
import { describeCode, phenomena } from "./wmo.ts";
import { skyWords } from "./words.ts";

export interface ModelSnapshot {
  /** When the current conditions were observed. */
  at: number;
  /** When `offset` was received: it describes the response, not the observation. */
  offsetAt: number;
  /** The place's UTC offset in seconds. */
  offset: number;
  timezone?: string | null;
  current: Observation | null;
  scene: SceneWeather | null;
  hours: Hour[];
}

/** Later than any real reading: about the year 5000, in seconds since the epoch. */
const LATEST_SECONDS = 1e11;
/** The current conditions cover the last minute to the last hour. */
const INTERVAL_SECONDS = [60, 3600] as const;
/** Chance of precipitation, in percent, from which a forecast hour is drawn wet. */
const WET_CHANCE = 40;
/** Precipitation of unknown type is drawn as snow at this temperature or colder. */
const SNOW_UP_TO_C = 0.5;
/** Rain below this rate is ignored as trace moisture, in millimetres. */
const TRACE_MM = 0.05;
// Millimetres (per hour) dividing drizzle, rain and downpour.
const LIGHT_RAIN_MM = 1;
const HEAVY_RAIN_MM = 4;

type Read = (name: string) => unknown;

/** Seconds since the epoch as milliseconds, or NaN. */
function unixTime(value: unknown): number {
  const seconds = within(value, 0, LATEST_SECONDS);
  return seconds === null ? NaN : seconds * 1000;
}

/** The scene fields that do not depend on precipitation, or null if any is missing. */
function atmosphere(read: Read, temp: number): SceneWeather | null {
  const cloud = within(read("cloud_cover"), ...PLAUSIBLE.percent);
  const humidity = within(read("relative_humidity_2m"), ...PLAUSIBLE.percent);
  const visibility = within(read("visibility"), ...PLAUSIBLE.visibilityM);
  const snowDepth = within(read("snow_depth"), ...PLAUSIBLE.snowDepthM);
  const windDirection = within(read("wind_direction_10m"), ...PLAUSIBLE.degrees);
  const wind = within(read("wind_speed_10m"), ...PLAUSIBLE.windKmh);
  if (cloud === null || humidity === null || visibility === null) return null;
  if (snowDepth === null || windDirection === null || wind === null) return null;
  return {
    cloud_frac: cloud / 100,
    rain: false,
    rain_tier: 0,
    snow: false,
    thunder: false,
    severe: false,
    wind_kmh: wind,
    wind_dir: windDirection,
    temp_c: temp,
    humidity,
    visibility_m: visibility,
    snow_depth_m: snowDepth,
    fog: false,
    obscuration: "",
  };
}

/** The live scene: the weather code, backed by what is actually being measured. */
function currentScene(read: Read, temp: number, code: number): SceneWeather | null {
  const scene = atmosphere(read, temp);
  const precipitation = within(read("precipitation"), ...PLAUSIBLE.precipitationMm);
  const rain = within(read("rain"), ...PLAUSIBLE.precipitationMm);
  const showers = within(read("showers"), ...PLAUSIBLE.precipitationMm);
  const interval = within(read("interval"), ...INTERVAL_SECONDS);
  if (!scene || precipitation === null || rain === null || showers === null || interval === null) return null;
  const coded = phenomena(code);
  // Total precipitation includes the water in falling snow, so on its own it
  // shows rain only when the code is not snow. A separate rain or shower
  // amount alongside a snow code is a real mix.
  scene.rain = coded.rain || rain > 0 || showers > 0 || (!coded.snow && precipitation > TRACE_MM);
  scene.snow = coded.snow;
  scene.thunder = coded.thunder;
  scene.fog = coded.fog;
  // Amounts cover the reporting interval; tiers are in millimetres per hour,
  // with each bound belonging to the lighter tier.
  const rate = (Math.max(precipitation, rain + showers) * 3600) / interval;
  scene.rain_tier = rate <= LIGHT_RAIN_MM ? 0 : rate <= HEAVY_RAIN_MM ? 1 : 2;
  return scene;
}

/**
 * A forecast hour's scene. Likelihood decides whether precipitation is drawn
 * and the expected amount decides how hard. Nothing observed now, such as
 * smoke or a warning, is carried into a future hour.
 */
function hourScene(read: Read, temp: number, code: number, chance: number | null): SceneWeather | null {
  const scene = atmosphere(read, temp);
  const amount = within(read("precipitation"), ...PLAUSIBLE.precipitationMm);
  if (!scene || amount === null) return null;
  const coded = phenomena(code);
  const wet = coded.rain || coded.snow || coded.thunder || (chance !== null && chance >= WET_CHANCE);
  // A wet hour whose code names no precipitation type is decided by temperature.
  const untyped = !coded.rain && !coded.snow && !coded.thunder;
  scene.snow = wet && (coded.snow || (untyped && temp <= SNOW_UP_TO_C));
  scene.rain = wet && !scene.snow;
  scene.thunder = coded.thunder;
  scene.fog = coded.fog;
  // Here each bound belongs to the heavier tier, as in the forecast this follows.
  scene.rain_tier = amount < LIGHT_RAIN_MM ? 0 : amount < HEAVY_RAIN_MM ? 1 : 2;
  return scene;
}

function parseCurrent(current: Record<string, unknown>, now: number) {
  const read: Read = (name) => current[name];
  const at = unixTime(current.time);
  const temp = within(current.temperature_2m, ...PLAUSIBLE.tempC);
  const description = describeCode(current.weather_code);
  if (!fresh(at, now) || temp === null || description === null) {
    return { at, observation: null, scene: null };
  }
  const observation: Observation = {
    at,
    tempC: temp,
    feelsC: within(current.apparent_temperature, ...PLAUSIBLE.feelsC),
    description,
  };
  return { at, observation, scene: currentScene(read, temp, current.weather_code as number) };
}

/** Future hours, oldest first. An hour the provider lists twice is dropped entirely. */
function parseHours(hourly: Record<string, unknown>, now: number): Hour[] {
  const times = Array.isArray(hourly.time) ? hourly.time.slice(0, FUTURE_HOURS + 2) : [];
  const column = (name: string, index: number) => {
    const values = hourly[name];
    return Array.isArray(values) ? values[index] : undefined;
  };
  const hours: Hour[] = [];
  const seen = new Set<number>();
  const duplicated = new Set<number>();
  for (let i = 0; i < times.length; i++) {
    const read: Read = (name) => column(name, i);
    const start = unixTime(times[i]);
    if (!Number.isFinite(start) || start + HOUR <= now || start > now + FUTURE_HOURS * HOUR) continue;
    // Counted before the row is validated: one bad copy still marks the hour ambiguous.
    if (seen.has(start)) duplicated.add(start);
    seen.add(start);
    const temp = within(read("temperature_2m"), ...PLAUSIBLE.tempC);
    const code = read("weather_code");
    const description = describeCode(code);
    if (temp === null || description === null) continue;
    const chance = within(read("precipitation_probability"), ...PLAUSIBLE.percent);
    const scene = hourScene(read, temp, code as number, chance);
    const coded = phenomena(code as number);
    // Precipitation drawn on likelihood alone is worded as a possibility. Any
    // other hour is worded from its scene: the code's cloud bands are not the
    // scene's, which still shows the sun or moon where the code says overcast.
    const onChance = scene && (scene.rain || scene.snow) && !coded.rain && !coded.snow && !coded.thunder;
    const words = scene ? skyWords(scene, description) : description;
    hours.push({
      start,
      end: start + HOUR,
      tempC: temp,
      feelsC: within(read("apparent_temperature"), ...PLAUSIBLE.feelsC),
      windKmh: within(read("wind_speed_10m"), ...PLAUSIBLE.windKmh),
      rainChance: chance,
      description: onChance ? (scene.snow ? "Snow possible" : "Rain possible") : words,
      scene,
    });
  }
  return hours.filter((hour) => !duplicated.has(hour.start)).sort((a, b) => a.start - b.start);
}

/** Throws when the response has neither a usable current reading nor any forecast hour. */
export function parseModelWeather(value: unknown, now: number): ModelSnapshot {
  const data = record(value);
  const offset = within(data.utc_offset_seconds, -MAX_UTC_OFFSET_SECONDS, MAX_UTC_OFFSET_SECONDS);
  if (offset === null) throw new Error("Weather timezone unavailable");
  const current = parseCurrent(record(data.current), now);
  const hours = parseHours(record(data.hourly), now);
  if (!current.observation && !hours.length) throw new Error("No recent weather");
  const timezone = timezoneName(data.timezone) ?? null;
  return { at: current.at, offsetAt: now, offset, timezone, current: current.observation, scene: current.scene, hours };
}
