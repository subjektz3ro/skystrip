// SPDX-License-Identifier: GPL-2.0-or-later
// What is kept of an Open-Meteo reply: the current reading as a scene, and
// each hourly row as a forecast hour with a scene of its own.
import assert from "node:assert/strict";
import test from "node:test";
import type { Hour } from "../../shared/model/weather.ts";
import { HOUR } from "../../shared/util/time.ts";
import { availableHours } from "../../shared/weather/forecast.ts";
import { parseModelWeather } from "../../shared/weather/open-meteo.ts";
import type { ModelSnapshot } from "../../shared/weather/open-meteo.ts";
import { modelReply } from "../helpers/weather.ts";

const NOW = Date.parse("2026-11-26T12:30:00Z");

type Reply = ReturnType<typeof modelReply>;

/** The reply parsed as of `NOW`, after `change` has altered it. */
function parsed(change: (reply: Reply) => void = () => {}) {
  const reply = modelReply(NOW);
  change(reply);
  return parseModelWeather(reply, NOW);
}

/** The live scene of a reply whose current reading has these fields replaced. */
const sceneWith = (current: Record<string, unknown>) => parsed((reply) => Object.assign(reply.current, current)).scene;

/** How many hours the wheel could step through after `change`. */
const scrubbable = (change: (reply: Reply) => void) => availableHours(parsed(change).hours, NOW, NOW).length;

test("the current reading becomes the live scene's snow depth and wind", () => {
  const scene = parsed().scene;
  assert.equal(scene?.snow_depth_m, 0.15);
  assert.equal(scene?.snow, false, "snow on the ground is not snow falling");
  assert.equal(scene?.wind_dir, 270);
  assert.equal(scene?.wind_kmh, 25);
});

test("the provider's UTC offset is kept", () => {
  assert.equal(parsed().offset, -21600);
});

test("every hourly row from the hour in progress on becomes a forecast hour", () => {
  assert.equal(parsed().hours.length, 4);
});

test("a forecast hour carries its own row's values, not the current reading's", () => {
  const last = parsed().hours[3];
  assert.equal(last.feelsC, -3);
  assert.equal(last.rainChance, 90);
  assert.equal(last.scene?.rain_tier, 2);
  assert.equal(last.scene?.wind_dir, 90);
  assert.equal(last.scene?.snow_depth_m, 0.1);
});

test("each weather code shows as exactly one of rain, snow, thunder or fog", () => {
  const families = [
    [51, true, false, false, false],
    [67, true, false, false, false],
    [82, true, false, false, false],
    [71, false, true, false, false],
    [86, false, true, false, false],
    [95, false, false, true, false],
    [45, false, false, false, true],
    [48, false, false, false, true],
  ] as const;
  for (const [code, rain, snow, thunder, fog] of families) {
    const scene = sceneWith({ weather_code: code })!;
    assert.deepEqual([scene.rain, scene.snow, scene.thunder, scene.fog], [rain, snow, thunder, fog], `code ${code}`);
  }
});

test("a current reading without a snow depth gives no scene", () => {
  assert.equal(sceneWith({ snow_depth: null }), null);
});

test("a current reading three hours old is not a current reading", () => {
  assert.equal(parsed((reply) => (reply.current.time = NOW / 1000 - 3 * 3600)).current, null);
});

test("a current reading with an unknown weather code gives no scene", () => {
  assert.equal(sceneWith({ time: NOW / 1000, weather_code: 999 }), null);
});

test("a snow code's precipitation amount is the snow's water, not rain", () => {
  const scene = sceneWith({ weather_code: 75, precipitation: 1 })!;
  assert.ok(scene.snow);
  assert.equal(scene.rain, false);
});

test("a rain amount alongside a snow code is rain and snow together", () => {
  const scene = sceneWith({ weather_code: 75, precipitation: 1, rain: 0.2 })!;
  assert.ok(scene.rain && scene.snow);
});

/** The live rain tier for `rain` millimetres reported over `interval` seconds. */
const liveTier = (rain: number, interval: number) => sceneWith({ rain, interval })?.rain_tier;

test("live rain is drizzle up to 1 mm an hour, rain up to 4 and a downpour beyond", () => {
  const cases: [number, number][] = [
    [0.2, 0],
    [1, 0],
    [1.01, 1],
    [4, 1],
    [4.01, 2],
    [30, 2],
  ];
  for (const [mmPerHour, expected] of cases) assert.equal(liveTier(mmPerHour, 3600), expected, `${mmPerHour} mm/h`);
});

test("a live rain amount is scaled from its reporting interval to an hourly rate", () => {
  // A quarter of a millimetre in fifteen minutes is 1 mm an hour.
  const cases: [number, number][] = [
    [0.1, 0],
    [0.25, 0],
    [0.26, 1],
    [0.5, 1],
    [1, 1],
    [1.01, 2],
    [2, 2],
  ];
  for (const [mm, expected] of cases) assert.equal(liveTier(mm, 900), expected, `${mm} mm in fifteen minutes`);
});

test("a forecast hour's rain is drizzle below 1 mm, rain below 4 and a downpour from there", () => {
  const tier = (amount: number) =>
    parsed((reply) => (reply.hourly.precipitation[1] = amount)).hours[1].scene?.rain_tier;
  const cases: [number, number][] = [
    [0, 0],
    [0.99, 0],
    [1, 1],
    [3.99, 1],
    [4, 2],
    [30, 2],
  ];
  for (const [amount, expected] of cases) assert.equal(tier(amount), expected, `${amount} mm`);
});

/**
 * The second forecast hour when its row is coded clear with this chance of
 * precipitation and temperature.
 */
function clearCodedHour(chance: number, temperature = 7) {
  return parsed((reply) => {
    reply.hourly.weather_code[1] = 0;
    reply.hourly.precipitation_probability[1] = chance;
    reply.hourly.temperature_2m[1] = temperature;
  }).hours[1];
}

test("a forty percent chance makes a clear-coded hour rainy", () => {
  assert.equal(clearCodedHour(40).scene?.rain, true);
});

test("rain drawn on its chance alone is worded as a possibility", () => {
  assert.equal(clearCodedHour(40).description, "Rain possible");
});

/** The second forecast hour's words when its row has this weather code and cloud cover. */
function hourWords(code: number, cloud: number): string {
  return parsed((reply) => {
    reply.hourly.weather_code[1] = code;
    reply.hourly.cloud_cover[1] = cloud;
  }).hours[1].description;
}

test("a forecast hour is worded from the sky its scene draws, not from the code's own cloud bands", () => {
  // Open-Meteo codes 80% cloud and over as overcast and 20 to 50% as mainly
  // clear; the scene still shows the sun or moon at 82%, and clouds at 30%.
  assert.equal(hourWords(3, 82), "Mostly cloudy");
  assert.equal(hourWords(3, 90), "Overcast");
  assert.equal(hourWords(1, 30), "Partly cloudy");
  assert.equal(hourWords(2, 60), "Mostly cloudy");
  assert.equal(hourWords(0, 5), "Clear");
});

test("a forecast hour of freezing rain is called freezing rain", () => {
  assert.equal(hourWords(66, 100), "Freezing rain");
  assert.equal(hourWords(61, 100), "Rain");
});

test("a forecast hour without a scene keeps the code's own words", () => {
  const hour = parsed((reply) => {
    reply.hourly.weather_code[1] = 3;
    (reply.hourly.snow_depth as (number | null)[])[1] = null;
  }).hours[1];
  assert.equal(hour.scene, null);
  assert.equal(hour.description, "Overcast");
});

test("below freezing a likely wet hour snows instead of raining", () => {
  const hour = clearCodedHour(40, -2);
  assert.equal(hour.scene?.rain, false);
  assert.equal(hour.scene?.snow, true);
});

/** What a clear-coded hour with a forty percent chance of precipitation brings at `temperature`. */
function likelyWetAt(temperature: number) {
  const scene = clearCodedHour(40, temperature).scene;
  return scene?.snow ? "snow" : scene?.rain ? "rain" : "nothing";
}

test("a likely wet hour snows at 0.5 C and rains a tenth of a degree warmer", () => {
  assert.equal(likelyWetAt(0.5), "snow");
  assert.equal(likelyWetAt(0.6), "rain");
});

test("a forecast hour carries no warning and nothing in the air", () => {
  const hour = clearCodedHour(40, -2);
  assert.equal(hour.scene?.severe, false);
  assert.equal(hour.scene?.obscuration, "");
});

test("a chance under forty percent leaves a clear-coded hour dry", () => {
  assert.equal(clearCodedHour(39, -2).scene?.snow, false);
});

test("an hourly timestamp listed twice drops both rows, leaving the wheel nothing to step through", () => {
  const model = parsed((reply) => (reply.hourly.time[2] = reply.hourly.time[1]));
  assert.equal(model.hours.length, 2);
  assert.equal(availableHours(model.hours, NOW, NOW).length, 0);
});

test("a repeated timestamp marks the hour ambiguous even when one copy is malformed", () => {
  const hours = scrubbable((reply) => {
    reply.hourly.time[2] = reply.hourly.time[1];
    (reply.hourly.temperature_2m as (number | null)[])[2] = null;
  });
  assert.equal(hours, 0);
});

/** Stretches the reply to thirty identical hourly rows, the first being the hour in progress. */
function thirtyHours(reply: Reply) {
  for (const field of Object.keys(reply.hourly) as (keyof Reply["hourly"])[]) {
    const values = reply.hourly[field];
    reply.hourly[field] = Array.from({ length: 30 }, (_, i) =>
      field === "time" ? Math.floor(NOW / HOUR) * 3600 + i * 3600 : values[0],
    );
  }
}

test("a thirty-hour reply is cut to twenty-five hours, twenty-four of them ahead", () => {
  const model = parsed(thirtyHours);
  assert.equal(model.hours.length, 25);
  assert.equal(availableHours(model.hours, NOW, NOW).length, 24);
});

// Each reading is accepted within a plausible range; a value outside it is a fault, not weather.

/**
 * A reading's field, the lowest and highest value it accepts, and what is kept
 * of `value` given there.
 */
type Reading<T> = [field: string, lowest: number, highest: number, kept: (parsed: T, value: number) => unknown];

/**
 * The current reading's fields. An amount of precipitation is not kept as such:
 * in range, the reading has a scene.
 */
const CURRENT_READINGS: Reading<ModelSnapshot>[] = [
  ["temperature_2m", -100, 70, (model) => model.current?.tempC],
  ["apparent_temperature", -130, 100, (model) => model.current?.feelsC],
  ["wind_speed_10m", 0, 500, (model) => model.scene?.wind_kmh],
  ["wind_direction_10m", 0, 360, (model) => model.scene?.wind_dir],
  ["cloud_cover", 0, 100, (model) => model.scene && model.scene.cloud_frac * 100],
  ["relative_humidity_2m", 0, 100, (model) => model.scene?.humidity],
  ["visibility", 0, 200_000, (model) => model.scene?.visibility_m],
  ["snow_depth", 0, 20, (model) => model.scene?.snow_depth_m],
  ["precipitation", 0, 1000, (model, value) => model.scene && value],
  ["rain", 0, 1000, (model, value) => model.scene && value],
  ["showers", 0, 1000, (model, value) => model.scene && value],
];

/** A forecast hour's fields. An hour whose temperature is out of range is dropped whole. */
const HOURLY_READINGS: Reading<Hour | undefined>[] = [
  ["temperature_2m", -100, 70, (hour) => hour?.tempC],
  ["apparent_temperature", -130, 100, (hour) => hour?.feelsC],
  ["precipitation_probability", 0, 100, (hour) => hour?.rainChance],
  ["wind_speed_10m", 0, 500, (hour) => hour?.windKmh],
  ["wind_direction_10m", 0, 360, (hour) => hour?.scene?.wind_dir],
  ["cloud_cover", 0, 100, (hour) => hour?.scene && hour.scene.cloud_frac * 100],
  ["relative_humidity_2m", 0, 100, (hour) => hour?.scene?.humidity],
  ["visibility", 0, 200_000, (hour) => hour?.scene?.visibility_m],
  ["snow_depth", 0, 20, (hour) => hour?.scene?.snow_depth_m],
  ["precipitation", 0, 1000, (hour, value) => hour?.scene && value],
];

/** What is kept of `value` given as `field` of the current reading. */
function currentReading([field, , , kept]: Reading<ModelSnapshot>, value: number): unknown {
  return kept(
    parsed((reply) => Object.assign(reply.current, { [field]: value })),
    value,
  );
}

/** What is kept of `value` given as `field` of the second forecast hour. */
function hourlyReading([field, , , kept]: Reading<Hour | undefined>, value: number): unknown {
  const reply = modelReply(NOW);
  (reply.hourly as Record<string, number[]>)[field][1] = value;
  const start = reply.hourly.time[1] * 1000;
  return kept(
    parseModelWeather(reply, NOW).hours.find((hour) => hour.start === start),
    value,
  );
}

test("each current reading is kept at either end of its accepted range", () => {
  for (const reading of CURRENT_READINGS) {
    const [field, lowest, highest] = reading;
    for (const value of [lowest, highest]) assert.equal(currentReading(reading, value), value, `${field} ${value}`);
  }
});

test("each current reading is dropped just beyond its accepted range", () => {
  for (const reading of CURRENT_READINGS) {
    const [field, lowest, highest] = reading;
    for (const value of [lowest - 1, highest + 1]) {
      assert.equal(currentReading(reading, value) ?? null, null, `${field} ${value}`);
    }
  }
});

test("each forecast hour's reading is kept at either end of its accepted range", () => {
  for (const reading of HOURLY_READINGS) {
    const [field, lowest, highest] = reading;
    for (const value of [lowest, highest]) assert.equal(hourlyReading(reading, value), value, `${field} ${value}`);
  }
});

test("each forecast hour's reading is dropped just beyond its accepted range", () => {
  for (const reading of HOURLY_READINGS) {
    const [field, lowest, highest] = reading;
    for (const value of [lowest - 1, highest + 1]) {
      assert.equal(hourlyReading(reading, value) ?? null, null, `${field} ${value}`);
    }
  }
});

test("an hour missing a field its scene needs ends the timeline just before it", () => {
  const needed = [
    "cloud_cover",
    "relative_humidity_2m",
    "visibility",
    "snow_depth",
    "wind_direction_10m",
    "precipitation",
  ] as const;
  for (const field of needed) {
    const hours = scrubbable((reply) => {
      thirtyHours(reply);
      (reply.hourly[field] as unknown[])[3] = null;
    });
    assert.equal(hours, 2, field);
  }
});
