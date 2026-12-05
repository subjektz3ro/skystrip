// SPDX-License-Identifier: GPL-2.0-or-later
// The latest report from the nearest US weather station. A station sees what
// a forecast model cannot: smoke, haze, fog, and whether it is raining now.
import { record, within } from "../util/json.ts";
import { isoInstant } from "../util/time.ts";
import { fresh } from "../model/weather.ts";
import type { SceneWeather } from "../model/scene.ts";
import vocabulary from "../data/weather-vocabulary.json" with { type: "json" };
import { PLAUSIBLE } from "./plausible.ts";

export interface StationSnapshot {
  at: number;
  /** The scene fields this report can speak for. Settled snow is the model's alone. */
  updates: StationUpdates;
}

type StationUpdates = Partial<Omit<SceneWeather, "snow_depth_m">>;
type Obscuration = SceneWeather["obscuration"];

/** A report must carry all of these to be used at all. */
const REQUIRED = ["cloud_frac", "wind_kmh", "temp_c", "humidity", "visibility_m"] as const;
/** Measurements, as [station field, scene field, accepted range]. */
const MEASUREMENTS = [
  ["windSpeed", "wind_kmh", PLAUSIBLE.windKmh],
  ["windDirection", "wind_dir", PLAUSIBLE.degrees],
  ["temperature", "temp_c", PLAUSIBLE.tempC],
  ["relativeHumidity", "humidity", PLAUSIBLE.percent],
  ["visibility", "visibility_m", PLAUSIBLE.visibilityM],
] as const;
const OBSCURATION_WORDS: Record<string, string[]> = vocabulary.OBS_OBSCURATION_WORDS;
const CLOUD_AMOUNT: Record<string, number> = vocabulary.CLOUD_AMOUNT;
/** Words in the free-text description, for stations that send no coded weather. */
const DESCRIBED_OBSCURATION: [Obscuration, string][] = [
  ["ash", "volcanic ash"],
  ["smoke", "smoke"],
  ["haze", "haze"],
];
const DESCRIBED_SNOW = ["snow", "sleet", "ice pellets"];
const DESCRIBED_CLEAR = ["clear", "fair", "sunny"];

/** An ISO 8601 instant with an explicit offset, in milliseconds, or NaN. */
export function sourceTime(value: unknown): number {
  return typeof value === "string" ? isoInstant(value) : NaN;
}

/** Stations report some numbers as strings. */
function measurement(value: unknown, low: number, high: number): number | null {
  if (typeof value === "string" && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value.trim())) {
    return within(Number(value), low, high);
  }
  return within(value, low, high);
}

/** Rain, snow, thunder, fog and airborne obscuration from coded weather and the description. */
function reportedWeather(props: Record<string, unknown>, description: string): Partial<SceneWeather> {
  const raw = props.presentWeather;
  const entries = Array.isArray(raw)
    ? raw.map((entry) => record(entry)).filter((entry) => typeof entry.weather === "string" && entry.weather)
    : [];
  // An empty list is a statement that nothing is falling; a missing one is not.
  const coded = Array.isArray(raw) && (entries.length > 0 || raw.length === 0);
  if (!description && !coded) return {};
  const reported = new Set(entries.map((entry) => entry.weather));
  const has = (words: string[]) => words.some((word) => reported.has(word));
  const says = (word: string) => description.includes(word);

  const snowDescribed = DESCRIBED_SNOW.some(says);
  // Raw METAR thunderstorm groups start with "TS".
  const thunderGroup = coded && JSON.stringify(entries).toLowerCase().includes('"ts');
  let obscuration: Obscuration = "";
  for (const kind of vocabulary.OBS_OBSCURATION_ORDER) {
    if (has(OBSCURATION_WORDS[kind])) {
      obscuration = kind as Obscuration;
      break;
    }
  }
  if (!obscuration) {
    const described = DESCRIBED_OBSCURATION.find(([, word]) => says(word));
    if (described) obscuration = described[0];
  }
  return {
    rain: has(vocabulary.OBS_RAIN_WORDS) || says("rain") || says("drizzle") || (says("shower") && !snowDescribed),
    snow: has(vocabulary.OBS_SNOW_WORDS) || snowDescribed,
    thunder: has(vocabulary.OBS_THUNDER_WORDS) || says("thunder") || thunderGroup,
    fog: has(vocabulary.OBS_FOG_WORDS) || says("fog"),
    obscuration,
  };
}

/** Sky cover from the densest reported cloud layer, or undefined when unknown. */
function reportedCloud(layers: unknown, description: string): number | undefined {
  if (!Array.isArray(layers)) return undefined;
  const amounts: number[] = [];
  for (const layer of layers) {
    const amount = record(layer).amount;
    if (typeof amount === "string" && Object.prototype.hasOwnProperty.call(CLOUD_AMOUNT, amount)) {
      amounts.push(CLOUD_AMOUNT[amount]);
    }
  }
  if (amounts.length) return Math.max(...amounts);
  return DESCRIBED_CLEAR.some((word) => description.includes(word)) ? 0 : undefined;
}

/** The scene fields one station observation supplies. */
export function parseStationProperties(value: unknown): StationUpdates {
  const props = record(value);
  const description = typeof props.textDescription === "string" ? props.textDescription.trim().toLowerCase() : "";
  const out: StationUpdates = reportedWeather(props, description);
  const cloud = reportedCloud(props.cloudLayers, description);
  if (cloud !== undefined) out.cloud_frac = cloud;
  for (const [source, target, [low, high]] of MEASUREMENTS) {
    const reading = measurement(record(props[source]).value, low, high);
    if (reading !== null) out[target] = reading;
  }
  return out;
}

/** A fresh, complete station report, or null. */
export function parseStation(value: unknown, now: number): StationSnapshot | null {
  const properties = record(record(value).properties);
  const at = sourceTime(properties.timestamp);
  if (!fresh(at, now)) return null;
  const updates = parseStationProperties(properties);
  if (REQUIRED.some((key) => !(key in updates))) return null;
  return { at, updates };
}
