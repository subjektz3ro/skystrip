// SPDX-License-Identifier: GPL-2.0-or-later
// The clock in the scene's corner: what it reads, and the colour it is drawn in.
import assert from "node:assert/strict";
import test from "node:test";
import { clockElement, clockLabel, FORECAST_INK } from "../../shared/scene/clock.ts";
import { DEFAULT_SCENE_SETTINGS } from "../../shared/model/preferences.ts";
import type { SceneSettings } from "../../shared/model/scene.ts";
import { hourLabel } from "../../shared/weather/forecast.ts";
import { HOUR, MINUTE } from "../../shared/util/time.ts";
import { sceneInput } from "../helpers/scene.ts";
import { clockInks } from "../helpers/xpm.ts";

const MIDNIGHT = Date.UTC(2026, 0, 1);
const MINUTES_IN_A_DAY = 24 * 60;
const ORANGE = "255,130,0";
const BLUE = [74, 181, 255];

const withSettings = (settings: Partial<SceneSettings>) =>
  sceneInput({ settings: { ...DEFAULT_SCENE_SETTINGS, ...settings } });

/** Every minute of the day, from midnight UTC. */
const everyMinute = () => Array.from({ length: MINUTES_IN_A_DAY }, (_, minute) => MIDNIGHT + minute * MINUTE);

test("the 12-hour clock reads every minute of the day without a leading zero", () => {
  const input = sceneInput();
  for (const timestamp of everyMinute()) {
    const minute = (timestamp - MIDNIGHT) / MINUTE;
    const hour = Math.floor(minute / 60);
    assert.equal(clockLabel(input, timestamp, false), `${hour % 12 || 12}:${String(minute % 60).padStart(2, "0")}`);
  }
});

test("the 24-hour clock reads every minute as the forecast labels do", () => {
  const input = withSettings({ clockFormat: "24" });
  for (const timestamp of everyMinute()) {
    assert.equal(clockLabel(input, timestamp, false), hourLabel(timestamp, 0, { clock: "24" }));
  }
  assert.equal(clockLabel(input, MIDNIGHT, false), "00:00");
});

test("every minute of either clock fits its card", () => {
  for (const clockFormat of ["12", "24"] as const) {
    const input = withSettings({ clockFormat });
    // Drawing throws when the label is wider than the card.
    for (const timestamp of everyMinute()) clockElement(input, timestamp, false);
  }
});

test("the clock reads the place's local time", () => {
  const chicago = sceneInput({ environment: { utcOffsetSeconds: -6 * 3600 } });
  assert.equal(clockLabel(chicago, MIDNIGHT + 30 * MINUTE, false), "6:30");
  const kathmandu = sceneInput({ environment: { utcOffsetSeconds: 5 * 3600 + 45 * 60 } });
  assert.equal(clockLabel(kathmandu, MIDNIGHT, false), "5:45");
});

test("the live clock is drawn in the chosen text colour, orange by default", () => {
  assert.deepEqual(clockInks(clockElement(sceneInput(), MIDNIGHT, false)), [ORANGE]);
  assert.deepEqual(clockInks(clockElement(withSettings({ clockInk: BLUE }), MIDNIGHT, false)), [BLUE.join(",")]);
});

/** Temperatures in Celsius, and how the clock reads each in either unit. */
const ROUNDED: Record<"c" | "f", [number, string][]> = {
  c: [
    [-40, "-40"],
    [-12.5, "-12"],
    [-0.5, "0"],
    [0.5, "0"],
    [1.5, "2"],
    [12.5, "12"],
    [51, "51"],
  ],
  f: [
    [-40, "-40"],
    [0, "32"],
    [35, "95"],
    [51, "124"],
  ],
};

/** Each temperature of `ROUNDED`, as the scene input its clock is drawn from, in blue. */
function* temperatures() {
  for (const units of ["c", "f"] as const) {
    for (const [temperature, text] of ROUNDED[units]) {
      const input = withSettings({ units, clockInk: BLUE });
      input.weather.temp_c = temperature;
      yield { input, text, name: `${temperature} C in ${units}` };
    }
  }
}

test("the temperature is shown in the chosen units, half degrees rounded to the even neighbour", () => {
  for (const { input, text, name } of temperatures()) assert.equal(clockLabel(input, MIDNIGHT, true), text + "°", name);
});

test("the temperature is drawn in the chosen text colour", () => {
  for (const { input, name } of temperatures()) {
    assert.deepEqual(clockInks(clockElement(input, MIDNIGHT, true)), [BLUE.join(",")], name);
  }
});

test("an unchanged reading returns the same element, so nothing is redrawn", () => {
  const input = sceneInput();
  const element = clockElement(input, MIDNIGHT, false);
  assert.equal(clockElement(input, MIDNIGHT + MINUTE - 1, false), element, "the same minute");
  assert.notEqual(clockElement(input, MIDNIGHT + MINUTE, false), element, "the next minute");
  const temperature = clockElement(input, MIDNIGHT, true);
  assert.equal(clockElement(input, MIDNIGHT + HOUR, true), temperature, "an unchanged reading reuses the element");
});

/** 12:15 on the day the preview below is of. */
const NOW = Date.UTC(2026, 10, 29, 18, 15);

/** The 11 PM hour of that day, previewed from the forecast, with blue chosen as the text colour. */
const elevenPm = () =>
  sceneInput({
    preview: true,
    environment: { timestamp: Date.UTC(2026, 10, 29, 23) },
    settings: { ...DEFAULT_SCENE_SETTINGS, clockInk: BLUE },
  });

test("a previewed hour is frozen on the clock", () => {
  assert.equal(clockLabel(elevenPm(), NOW, false), "11:00");
  assert.equal(clockLabel(elevenPm(), NOW + HOUR, false), "11:00", "the previewed hour does not tick");
});

test("a previewed hour is drawn in forecast lilac, whatever colour is chosen", () => {
  assert.deepEqual(clockInks(clockElement(elevenPm(), NOW, false)), [FORECAST_INK.join(",")]);
});
