// SPDX-License-Identifier: GPL-2.0-or-later
// Lying snow stays while it freezes: the rule, the service's hourly record it
// is read from, and how it is laid on a snapshot's reading and forecast hours.
import assert from "node:assert/strict";
import test from "node:test";
import { lyingAfter, parseSnowRecord, reportedSnow, settle } from "../../shared/weather/snow-cover.ts";
import type { ModelSnapshot } from "../../shared/weather/open-meteo.ts";
import { DAY, HOUR } from "../../shared/util/time.ts";
import { clearHours } from "../helpers/weather.ts";
import { sceneWeather } from "../helpers/scene.ts";

/** Depths are sums of small melts: equal to a hundredth of a millimetre. */
function near(actual: number | null | undefined, expected: number, message?: string) {
  assert.ok(
    actual != null && Math.abs(actual - expected) < 1e-5,
    `${message ?? "depth"}: ${actual} is not ${expected}`,
  );
}

const NOW = Date.UTC(2026, 11, 16, 3, 30); // 9:30 PM on December 15 in Chicago

/** An hourly record ending with the hour underway at NOW: [°C, metres of snow], oldest first. */
function recordOf(rows: (readonly [number | null, number | null])[], lastStart = NOW - 30 * 60 * 1000) {
  const first = lastStart - (rows.length - 1) * HOUR;
  return {
    utc_offset_seconds: -21600,
    hourly: {
      time: rows.map((_, i) => (first + i * HOUR) / 1000),
      temperature_2m: rows.map((row) => row[0]),
      snow_depth: rows.map((row) => row[1]),
    },
  };
}

/** What Open-Meteo reported for a Chicago test location on December 15, 2026, to 9 PM. */
const DECEMBER_15 = [
  [1.5, 0.0], // the last hour above freezing, the evening before
  [-0.4, 0.05],
  [-1.3, 0.06],
  [-1.9, 0.06],
  [-2.7, 0.06],
  [-2.2, 0.06],
  [-1.3, 0.06],
  [-0.7, 0.05],
  [-0.5, 0.04],
  [-0.1, 0.03],
  [-1.5, 0.03],
  [-1.8, 0.03],
  [-1.9, 0.0], // 6 PM: the service's snow is gone, in frost
  [-2.2, 0.0],
  [-2.1, 0.0],
  [-2.2, 0.0],
] as const;

// --- The rule ------------------------------------------------------------------

test("in frost the lying snow cannot shrink", () => {
  assert.equal(lyingAfter(0.06, -1.9, 0, 1), 0.06);
  assert.equal(lyingAfter(0.06, -1.9, 0.03, 1), 0.06);
});

test("new snow deepens it at once, in frost or not", () => {
  assert.equal(lyingAfter(0.03, -4, 0.12, 1), 0.12);
  assert.equal(lyingAfter(0.03, 0.5, 0.12, 1), 0.12);
});

test("freezing point itself is frost", () => {
  assert.equal(lyingAfter(0.06, 0, 0, 1), 0.06);
});

test("above freezing snow goes only as fast as it can melt: 2 mm an hour for each degree", () => {
  near(lyingAfter(0.06, 0.4, 0, 1), 0.0592, "an hour just above freezing melts under a millimetre");
  near(lyingAfter(0.06, 3, 0, 1), 0.054);
  near(lyingAfter(0.06, 3, 0, 0.25), 0.0585, "a quarter of an hour melts a quarter as much");
  assert.equal(lyingAfter(0.06, 5, 0, 6), 0, "six hours at 5 degrees melt it all");
});

test("a thaw never takes the snow below what the service reports", () => {
  assert.equal(lyingAfter(0.06, 8, 0.05, 6), 0.05);
});

// --- The service's record --------------------------------------------------------

test("snow the service dropped in frost still lies: the evening the owner's scene lost its snow", () => {
  assert.equal(parseSnowRecord(recordOf(DECEMBER_15.slice()), NOW), 0.06);
});

test("an hour just above freezing melts almost none of it", () => {
  const rows = [
    [-3, 0.2],
    [-1, 0.2],
    [0.6, 0.01], // 0.6 degrees for an hour: 1.2 mm
    [-0.5, 0.0],
    [-2, 0.0],
  ] as const;
  near(parseSnowRecord(recordOf(rows.slice()), NOW), 0.1988);
});

test("a real thaw melts it hour by hour, and what the service reports is the least that lies", () => {
  const thaw: [number, number][] = [[-2, 0.06]];
  for (let hour = 0; hour < 5; hour++) thaw.push([4, 0]); // 8 mm an hour
  near(parseSnowRecord(recordOf(thaw), NOW), 0.02);
  for (let hour = 0; hour < 3; hour++) thaw.push([4, 0.005]);
  assert.equal(parseSnowRecord(recordOf(thaw), NOW), 0.005);
});

test("a record with no snow says none lies", () => {
  assert.equal(
    parseSnowRecord(
      recordOf([
        [-5, 0],
        [-6, 0],
        [-7, 0],
      ]),
      NOW,
    ),
    0,
  );
});

test("hours that have not begun are not read", () => {
  // The last row starts an hour after NOW: its thaw has not happened yet.
  const record = recordOf(
    [
      [-2, 0.08],
      [-2, 0.0],
      [5, 0.0],
    ],
    NOW + 30 * 60 * 1000,
  );
  assert.equal(parseSnowRecord(record, NOW), 0.08);
});

test("snow last reported more than seven days ago is not kept", () => {
  const rows: [number, number][] = [[-9, 0.3]];
  for (let hour = 0; hour < 7 * 24 + 2; hour++) rows.push([-9, 0]);
  assert.equal(parseSnowRecord(recordOf(rows), NOW), 0);
  assert.equal(parseSnowRecord(recordOf(rows.slice(0, 7 * 24)), NOW), 0.3, "inside the week it is");
});

test("an hour the record cannot vouch for ends what was kept before it", () => {
  assert.equal(
    parseSnowRecord(
      recordOf([
        [-2, 0.1],
        [null, 0.02],
        [-2, 0],
      ]),
      NOW,
    ),
    0.02,
    "no temperature: the depth as reported",
  );
  assert.equal(
    parseSnowRecord(
      recordOf([
        [-2, 0.1],
        [-2, null],
        [-2, 0],
      ]),
      NOW,
    ),
    0,
    "no depth: nothing",
  );
  assert.equal(
    parseSnowRecord(
      recordOf([
        [-2, 0.1],
        [-200, 0.1],
        [-2, 0],
      ]),
      NOW,
    ),
    0.1,
    "an impossible temperature is no temperature",
  );
  assert.equal(
    parseSnowRecord(
      recordOf([
        [-2, 0.1],
        [-2, 99],
        [-2, 0],
      ]),
      NOW,
    ),
    0,
    "an impossible depth is no depth",
  );
});

for (const [name, value] of [
  ["nothing", null],
  ["no hourly block", { utc_offset_seconds: 0 }],
  ["no hours", recordOf([])],
  ["columns of different lengths", { hourly: { time: [1, 2], temperature_2m: [-1], snow_depth: [0, 0] } }],
  ["times that are not times", { hourly: { time: ["a", "b"], temperature_2m: [-1, -1], snow_depth: [0, 0] } }],
  ["no hour that has begun", recordOf([[-2, 0.1]], NOW + DAY)],
] as const) {
  test(`a record with ${name} cannot be read`, () => {
    assert.equal(parseSnowRecord(value, NOW), null);
  });
}

test("hours out of order cannot be read as a record", () => {
  const record = recordOf([
    [-2, 0.1],
    [-2, 0],
    [-2, 0],
  ]);
  record.hourly.time.reverse();
  assert.equal(parseSnowRecord(record, NOW), null);
});

// --- Laying it on a snapshot -------------------------------------------------------

/** A snapshot whose reading and hours are in frost with no snow reported, or the hours given. */
function snapshot(
  hours = clearHours(NOW - 30 * 60 * 1000, 4, () => ({ tempC: -3, scene: sceneWeather({ temp_c: -3 }) })),
) {
  const model: ModelSnapshot = {
    at: NOW,
    offsetAt: NOW,
    offset: -21600,
    current: null,
    scene: sceneWeather({ temp_c: -2, snow_depth_m: 0 }),
    hours,
  };
  return model;
}

test("the snow lying before a reading is laid on the reading and on the frozen hours after it", () => {
  const model = snapshot();
  const lying = settle(model, reportedSnow(model), 0.06, 0.25);
  assert.equal(lying, 0.06);
  assert.equal(model.scene?.snow_depth_m, 0.06);
  assert.deepEqual(
    model.hours.map((hour) => hour.scene?.snow_depth_m),
    [0.06, 0.06, 0.06, 0.06],
  );
});

test("a forecast hour above freezing melts an hour's worth, and the hours after it keep the rest", () => {
  const start = NOW - 30 * 60 * 1000;
  const temps = [-3, 2, -1, -4];
  const depths = [0, 0.01, 0, 0];
  const model = snapshot(
    clearHours(start, 4, (i) => ({
      tempC: temps[i],
      scene: sceneWeather({ temp_c: temps[i], snow_depth_m: depths[i] }),
    })),
  );
  settle(model, reportedSnow(model), 0.06, 0.25);
  const lying = model.hours.map((hour) => hour.scene?.snow_depth_m);
  assert.equal(lying[0], 0.06);
  near(lying[1], 0.056);
  near(lying[2], 0.056);
  near(lying[3], 0.056);
});

test("a reading above freezing melts for the time since the reading before it", () => {
  const model = snapshot();
  model.scene = sceneWeather({ temp_c: 1.5, snow_depth_m: 0.02 });
  near(settle(model, reportedSnow(model), 0.3, 0.25), 0.29925);
  near(model.scene.snow_depth_m, 0.29925);
  const later = snapshot();
  later.scene = sceneWeather({ temp_c: 1.5, snow_depth_m: 0.02 });
  assert.equal(settle(later, reportedSnow(later), 0.021, 1), 0.02, "the service's depth is the least that lies");
});

test("laying the snow again from a new record starts from what the service reported", () => {
  const model = snapshot();
  const reported = reportedSnow(model);
  settle(model, reported, 0.3, 0.25);
  assert.equal(model.scene?.snow_depth_m, 0.3);
  // The record, read afterwards, says only 6 cm lay before this reading.
  assert.equal(settle(model, reported, 0.06, 0), 0.06);
  assert.equal(model.scene?.snow_depth_m, 0.06);
  assert.deepEqual(
    model.hours.map((hour) => hour.scene?.snow_depth_m),
    [0.06, 0.06, 0.06, 0.06],
  );
});

test("without a usable reading the snow kept before it stands, and the hours still take it", () => {
  const model = snapshot();
  model.scene = null;
  const lying = settle(model, reportedSnow(model), 0.06, 0.25);
  assert.equal(lying, 0.06);
  assert.deepEqual(
    model.hours.map((hour) => hour.scene?.snow_depth_m),
    [0.06, 0.06, 0.06, 0.06],
  );
});

test("an hour with no scene passes frost on, and melts an hour's worth in a thaw", () => {
  const start = NOW - 30 * 60 * 1000;
  const frozen = snapshot(
    clearHours(start, 3, (i) => ({ tempC: -3, scene: i === 1 ? null : sceneWeather({ temp_c: -3 }) })),
  );
  settle(frozen, reportedSnow(frozen), 0.06, 0.25);
  assert.deepEqual(
    frozen.hours.map((hour) => hour.scene?.snow_depth_m),
    [0.06, undefined, 0.06],
  );
  const thawed = snapshot(
    clearHours(start, 3, (i) =>
      i === 1 ? { tempC: 4, scene: null } : { tempC: -3, scene: sceneWeather({ temp_c: -3 }) },
    ),
  );
  settle(thawed, reportedSnow(thawed), 0.06, 0.25);
  near(thawed.hours[2].scene?.snow_depth_m, 0.052);
  const warm = snapshot(
    clearHours(start, 3, (i) =>
      i === 1 ? { tempC: 40, scene: null } : { tempC: -3, scene: sceneWeather({ temp_c: -3 }) },
    ),
  );
  settle(warm, reportedSnow(warm), 0.06, 0.25);
  assert.equal(warm.hours[2].scene?.snow_depth_m, 0, "never below nothing");
});
