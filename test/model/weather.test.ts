// SPDX-License-Identifier: GPL-2.0-or-later
// How long a weather reading, and a forecast, may still be shown.
import assert from "node:assert/strict";
import test from "node:test";
import { fresh, freshForecast } from "../../shared/model/weather.ts";
import { HOUR, MINUTE } from "../../shared/util/time.ts";

const NOW = Date.UTC(2026, 10, 26, 12, 30);

test("a reading up to five minutes ahead of the bar's clock is fresh", () => {
  assert.equal(fresh(NOW + 5 * MINUTE, NOW), true);
});

test("a reading more than five minutes ahead of the bar's clock is not fresh", () => {
  assert.equal(fresh(NOW + 5 * MINUTE + 1, NOW), false);
});

test("a reading is fresh until it is two hours old", () => {
  assert.equal(fresh(NOW - 2 * HOUR, NOW), true, "two hours old");
  assert.equal(fresh(NOW - 2 * HOUR - 1, NOW), false, "a moment older");
});

test("a reading without a time is not fresh", () => {
  assert.equal(fresh(NaN, NOW), false);
});

test("a forecast is fresh until it is two hours old", () => {
  assert.equal(freshForecast(NOW - 2 * HOUR, NOW), true, "two hours old");
  assert.equal(freshForecast(NOW - 2 * HOUR - 1, NOW), false, "a moment older");
});

test("a forecast dated after the bar's clock is not fresh: the bar's own clock dated it", () => {
  assert.equal(freshForecast(NOW + 1, NOW), false);
});
