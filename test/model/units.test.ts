// SPDX-License-Identifier: GPL-2.0-or-later
// Temperatures and wind speeds as they are shown, in the chosen units.
import assert from "node:assert/strict";
import test from "node:test";
import { displayDegrees, temperature, windSpeed } from "../../shared/model/units.ts";

test("a half degree rounds to the even neighbour, so the display never flickers between two", () => {
  assert.equal(displayDegrees(0.5, "c"), 0);
  assert.equal(displayDegrees(1.5, "c"), 2);
  assert.equal(displayDegrees(-0.5, "c"), 0);
  assert.equal(displayDegrees(-1.5, "c"), -2);
});

test("Fahrenheit is converted before it is rounded", () => {
  // 21.25 °C is 70.25 °F; rounding first would give 70 °C, 158 °F.
  assert.equal(displayDegrees(21.25, "f"), 70);
  assert.equal(displayDegrees(-40, "f"), -40);
});

test("a temperature is labelled with its unit", () => {
  assert.equal(temperature(21.25, "c"), "21C");
  assert.equal(temperature(21.25, "f"), "70F");
});

test("wind is in km/h with Celsius and mph with Fahrenheit", () => {
  assert.equal(windSpeed(40, "c"), "40 km/h");
  assert.equal(windSpeed(40, "f"), "25 mph");
});
