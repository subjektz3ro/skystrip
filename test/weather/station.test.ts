// SPDX-License-Identifier: GPL-2.0-or-later
// What is kept of a National Weather Service station observation.
import assert from "node:assert/strict";
import test from "node:test";
import { HOUR } from "../../shared/util/time.ts";
import { parseStation, parseStationProperties, sourceTime } from "../../shared/weather/station.ts";
import { stationReport } from "../helpers/weather.ts";

const NOW = Date.parse("2026-11-26T12:30:00Z");

/** What a station reporting these present-weather words contributes to the scene. */
const reporting = (...words: string[]) =>
  parseStationProperties({ presentWeather: words.map((weather) => ({ weather })) });

test("an observation with nothing in it changes nothing in the scene", () => {
  assert.deepEqual(parseStationProperties({}), {});
});

test("a present-weather entry that names no weather is not a report", () => {
  assert.deepEqual(parseStationProperties({ presentWeather: [{}] }), {});
});

test("an empty present-weather list is a report that nothing is falling or in the air", () => {
  assert.deepEqual(parseStationProperties({ presentWeather: [] }), {
    rain: false,
    snow: false,
    thunder: false,
    fog: false,
    obscuration: "",
  });
});

test("frozen and blowing precipitation counts as snow, not rain", () => {
  assert.equal(reporting("snow_showers").rain, false, "snow showers are not rain");
  assert.equal(reporting("ice_pellets").snow, true, "ice pellets");
  assert.equal(reporting("blowing_snow").snow, true, "blowing snow");
});

test("hail counts as rain", () => {
  assert.equal(reporting("hail").rain, true);
});

test("a thunderstorm group in the station's raw report counts as thunder", () => {
  const raw = parseStationProperties({ presentWeather: [{ weather: "rain", rawString: "TSRA" }] });
  assert.equal(raw.thunder, true, "TSRA, filed as rain");
});

test("what is in the air is named by its kind", () => {
  assert.equal(reporting("sand_storm").obscuration, "dust", "a sandstorm");
});

test("ash outranks smoke", () => {
  assert.equal(reporting("volcanic_ash", "smoke").obscuration, "ash", "ash and smoke together");
});

/** What a station whose only report is this text description contributes to the scene. */
const described = (textDescription: string) => parseStationProperties({ textDescription });

test("fog named only in the text description counts as fog", () => {
  assert.equal(described("Freezing Fog").fog, true);
});

test("showers named only in the text description count as rain", () => {
  assert.equal(described("Showers In Vicinity").rain, true);
});

test("snow showers named only in the text description are snow, not rain", () => {
  const showers = described("Light Snow Showers");
  assert.equal(showers.snow, true);
  assert.equal(showers.rain, false);
});

test("measurements that are not numbers are ignored", () => {
  assert.deepEqual(parseStationProperties({ temperature: { value: true }, visibility: { value: "" } }), {});
});

/**
 * Each measurement a station reports, the scene field it fills, and the lowest
 * and highest value accepted.
 */
const MEASUREMENTS = [
  ["windSpeed", "wind_kmh", 0, 500],
  ["windDirection", "wind_dir", 0, 360],
  ["temperature", "temp_c", -100, 70],
  ["relativeHumidity", "humidity", 0, 100],
  ["visibility", "visibility_m", 0, 200_000],
] as const;

/** What a station reporting `value` as `source` contributes to `target` of the scene. */
const measured = (source: string, target: string, value: number) =>
  (parseStationProperties({ [source]: { value } }) as Record<string, unknown>)[target];

test("each measurement is kept at either end of its accepted range", () => {
  for (const [source, target, lowest, highest] of MEASUREMENTS) {
    for (const value of [lowest, highest]) assert.equal(measured(source, target, value), value, `${source} ${value}`);
  }
});

test("each measurement is dropped just beyond its accepted range", () => {
  for (const [source, target, lowest, highest] of MEASUREMENTS) {
    for (const value of [lowest - 1, highest + 1]) {
      assert.equal(measured(source, target, value), undefined, `${source} ${value}`);
    }
  }
});

test("an observation dated an hour in the future is rejected", () => {
  const ahead = { ...stationReport(NOW), timestamp: new Date(NOW + HOUR).toISOString() };
  assert.equal(parseStation({ properties: ahead }, NOW), null);
});

test("an observation without a visibility reading is rejected", () => {
  const broken = stationReport(NOW);
  Object.assign(broken.visibility, { value: null });
  assert.equal(parseStation({ properties: broken }, NOW), null);
});

test("an observation that says nothing of the cloud is rejected", () => {
  // No cloud layers, and a description ("Smoke") that does not call the sky clear.
  const cloudless = { ...stationReport(NOW), cloudLayers: [] };
  assert.equal(parseStation({ properties: cloudless }, NOW), null);
});

test("a calendar date that does not exist is not a time", () => {
  assert.ok(Number.isNaN(sourceTime("2026-02-29T12:00:00Z")));
});

test("a timestamp without a UTC offset is not a time", () => {
  assert.ok(Number.isNaN(sourceTime("2026-11-26T12:00:00")));
});
