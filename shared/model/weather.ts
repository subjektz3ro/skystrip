// SPDX-License-Identifier: GPL-2.0-or-later
// Weather records, and how long each stays trustworthy.
import { HOUR, MINUTE } from "../util/time.ts";
import type { SceneWeather } from "./scene.ts";

/** Report symbols, ordered from fair sky to the most notable precipitation. */
export const WEATHER_ICONS = ["clear", "partly", "cloud", "fog", "precip", "rain", "snow", "mix", "storm"] as const;
export type WeatherIcon = (typeof WEATHER_ICONS)[number] | "unknown";

export interface Observation {
  at: number;
  tempC: number;
  feelsC: number | null;
  /**
   * The forecast model's own word for the weather. The live scene also draws on
   * the nearest station, so its rear line is worded from the merged reading
   * (`weather/words.ts`), not from this.
   */
  description: string;
}

export interface Hour {
  start: number;
  end: number;
  tempC: number;
  feelsC?: number | null;
  windKmh: number | null;
  rainChance: number | null;
  /** The hour in words, as its scene shows it. */
  description: string;
  /** Null when the provider row lacks a field the artwork needs. */
  scene?: SceneWeather | null;
}

export const FUTURE_HOURS = 24;
const OBS_MAX_AGE_MS = 2 * HOUR;
export const FORECAST_MAX_AGE_MS = 2 * HOUR;
/** Provider clocks may run slightly ahead of the bar's. */
const CLOCK_SKEW_MS = 5 * MINUTE;

/** True while a reading taken at `at` may still be shown. */
export function fresh(at: number, now: number): boolean {
  return Number.isFinite(at) && at <= now + CLOCK_SKEW_MS && now - at <= OBS_MAX_AGE_MS;
}

/** True while a forecast fetched at `fetchedAt` may still be shown. */
export function freshForecast(fetchedAt: number, now: number): boolean {
  return Number.isFinite(fetchedAt) && fetchedAt <= now && now - fetchedAt <= FORECAST_MAX_AGE_MS;
}

export function freshObservation(obs: Observation | null, now: number): obs is Observation {
  return obs !== null && fresh(obs.at, now);
}
