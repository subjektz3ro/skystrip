// SPDX-License-Identifier: GPL-2.0-or-later
// Weather fixtures: the saved place most tests start from, clear forecast
// hours, and provider replies shaped as Open-Meteo and the National Weather
// Service send them.
import { HOUR } from "../../shared/util/time.ts";
import type { Hour } from "../../shared/model/weather.ts";
import type { Place } from "../../shared/model/place.ts";
import { sceneWeather } from "./scene.ts";

/** The saved place most tests start from: found by its US ZIP, so both services cover it. */
export const PLACE: Place = { zip: "60666", name: "Airport fixture", lat: 41.9742, lon: -87.9073, country: "US" };

/** Consecutive clear, mild forecast hours starting at `first`; `change` adjusts hour `i`. */
export function clearHours(first: number, count = 25, change: (i: number) => Partial<Hour> = () => ({})): Hour[] {
  return Array.from({ length: count }, (_, i) => ({
    start: first + i * HOUR,
    end: first + (i + 1) * HOUR,
    tempC: 10,
    windKmh: 10,
    rainChance: 0,
    description: "Clear",
    scene: sceneWeather(),
    ...change(i),
  }));
}

/**
 * An Open-Meteo reply as of `now`: a windy, clear reading taken fifteen
 * minutes ago with snow on the ground, and four hourly rows that turn to rain.
 * The first row is the hour in progress, half an hour old.
 */
export function modelReply(now: number) {
  return {
    utc_offset_seconds: -21600,
    current: {
      time: now / 1000 - 900,
      interval: 900,
      temperature_2m: 8,
      apparent_temperature: 3,
      is_day: 1,
      weather_code: 0,
      cloud_cover: 12,
      relative_humidity_2m: 70,
      wind_speed_10m: 25,
      wind_direction_10m: 270,
      visibility: 16000,
      snow_depth: 0.15,
      precipitation: 0,
      rain: 0,
      showers: 0,
    },
    hourly: {
      time: [0, 1, 2, 3].map((i) => now / 1000 - 1800 + i * 3600),
      temperature_2m: [8, 7, 6, 5],
      apparent_temperature: [3, 1, -1, -3],
      precipitation_probability: [0, 10, 70, 90],
      weather_code: [0, 2, 61, 61],
      wind_speed_10m: [25, 28, 33, 35],
      wind_direction_10m: [270, 270, 180, 90],
      cloud_cover: [12, 40, 90, 100],
      relative_humidity_2m: [70, 75, 80, 90],
      visibility: [16000, 16000, 8000, 2000],
      snow_depth: [0.15, 0.14, 0.12, 0.1],
      precipitation: [0, 0, 0.2, 5],
    },
  };
}

/**
 * The properties of a station observation taken an hour before `now`: smoke on
 * a strong easterly.
 */
export function stationReport(now: number) {
  return {
    timestamp: new Date(now - HOUR).toISOString(),
    textDescription: "Smoke",
    presentWeather: [{ weather: "smoke" }],
    cloudLayers: [{ amount: "BKN" }],
    windSpeed: { value: 42 },
    windDirection: { value: 90 },
    temperature: { value: 11 },
    relativeHumidity: { value: 91 },
    visibility: { value: 2200 },
  };
}
