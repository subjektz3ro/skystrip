// SPDX-License-Identifier: GPL-2.0-or-later
// The calendar's part in a scene: the holiday decorations, the nights with
// fireworks, and the season the artwork shows, which the month proposes and
// the climate confirms. Read back through the plan, as the app does.
import assert from "node:assert/strict";
import test from "node:test";
import { planScene } from "../../shared/scene/plan.ts";
import { environmentAt } from "../../shared/sky/environment.ts";
import { DEFAULT_SCENE_SETTINGS } from "../../shared/model/preferences.ts";
import type { SceneInput } from "../../shared/model/scene.ts";
import { halloweenNight, has, inputFor, ref, sceneWeather } from "../helpers/scene.ts";

// Seasons as the foliage artwork has them; spring is drawn as summer.
const WINTER = 0;
const SUMMER = 1;
const AUTUMN = 2;

const JULY = 6;
const OCTOBER = 9;
const DECEMBER = 11;

// Holidays.

/** Every holiday window choice, with days (as month * 100 + day) inside it and just outside it. */
const HOLIDAY_WINDOWS: [key: string, choice: string, on: number[], off: number[]][] = [
  ["christmasWindow", "off", [], [1225]],
  ["christmasWindow", "dec25", [1225], [1224, 1226]],
  ["christmasWindow", "dec24-26", [1224, 1225, 1226], [1223, 1227]],
  ["christmasWindow", "dec20-jan1", [1220, 1231, 101], [1219, 102]],
  ["christmasWindow", "dec1-26", [1201, 1226], [1130, 1227]],
  ["halloweenWindow", "off", [], [1031]],
  ["halloweenWindow", "oct31", [1031], [1030, 1101]],
  ["halloweenWindow", "oct30-nov1", [1030, 1031, 1101], [1029, 1102]],
  ["halloweenWindow", "oct28-nov2", [1028, 1102], [1027, 1103]],
  ["halloweenWindow", "oct1-nov2", [1001, 1102], [930, 1103]],
];

test("each holiday window covers its first and last local day and neither day outside them", () => {
  for (const [key, choice, on, off] of HOLIDAY_WINDOWS) {
    for (const day of [...on, ...off]) {
      const input = halloweenNight();
      input.settings = { ...DEFAULT_SCENE_SETTINGS, christmasWindow: "off", halloweenWindow: "off", [key]: choice };
      // UTC is already tomorrow: the selected location's calendar decides.
      input.environment.timestamp = Date.UTC(2026, Math.floor(day / 100) - 1, day % 100, 25);
      input.environment.utcOffsetSeconds = -21600;
      assert.equal(
        planScene(input).holiday,
        on.includes(day) ? (key === "christmasWindow" ? "christmas" : "halloween") : null,
        choice + " " + day,
      );
    }
  }
});

test("a leap day is no holiday", () => {
  const leap = halloweenNight();
  leap.environment.timestamp = Date.UTC(2028, 1, 29, 18);
  assert.equal(planScene(leap).holiday, null);
});

/** The house at 01:00 UTC on 24 December, the first day of the default Christmas window. */
function christmasEveUtc(): SceneInput {
  const input = halloweenNight();
  input.environment.timestamp = Date.UTC(2026, 11, 24, 1);
  return input;
}

test("a holiday begins on the place's own date, not on the UTC date", () => {
  const input = christmasEveUtc();
  input.environment.utcOffsetSeconds = -6 * 3600;
  assert.equal(planScene(input).holiday, null, "still Dec 23 locally");
  input.environment.utcOffsetSeconds = 0;
  assert.equal(planScene(input).holiday, "christmas");
});

test("a holiday whose window is set to off is not kept", () => {
  const input = christmasEveUtc();
  assert.equal(planScene({ ...input, settings: { ...DEFAULT_SCENE_SETTINGS, christmasWindow: "off" } }).holiday, null);
});

test("a holiday lasts all day, whatever the height of the sun", () => {
  const input = christmasEveUtc();
  const night = planScene(input);
  const day = planScene({ ...input, environment: { ...input.environment, solarElevation: 30 } });
  assert.notDeepEqual(night.layers, day.layers, "the light changes the layers");
  assert.equal(night.holiday, day.holiday, "but not the holiday");
});

/** The house in Sydney on a breezy day, under the real sky of that moment. */
function sydney(at: number, utcOffsetSeconds: number, latitude = -33.868): SceneInput {
  return {
    scene: "house",
    latitude,
    seed: 1,
    weather: sceneWeather({ wind_kmh: 25 }),
    environment: environmentAt(at, -33.868, 151.209, utcOffsetSeconds),
  };
}

/** Midday on Christmas Day in Sydney, in summer time. */
const sydneyChristmas = () => sydney(Date.UTC(2026, 11, 25, 2), 39600);

test("south of the equator Christmas is decorated as in the north", () => {
  assert.equal(planScene(sydneyChristmas()).holiday, "christmas");
});

// Fireworks nights.

/** Whether fireworks are planned over the house at this local date and hour (month is 0-11). */
function fireworksAt(month: number, day: number, hour: number, country?: string): boolean {
  return has(inputFor("FIREWORKS", "house", { month, day, hour }, { country }), "fireworks");
}

test("fireworks are for New Year's Eve in every country, from 20:00 until 01:00", () => {
  assert.ok(fireworksAt(11, 31, 21) && fireworksAt(11, 31, 21, "EE"), "New Year's Eve, anywhere");
  assert.ok(fireworksAt(0, 1, 0), "past midnight");
  assert.ok(!fireworksAt(0, 1, 2), "not at 02:00 on New Year's Day");
  assert.ok(!fireworksAt(11, 31, 19), "not before 20:00");
  assert.ok(!fireworksAt(11, 30, 22), "not the night before");
});

test("New Year's fireworks stop at 01:00 on New Year's Day", () => {
  assert.ok(fireworksAt(0, 1, 0), "in the first hour");
  assert.ok(!fireworksAt(0, 1, 1), "not from 01:00");
});

test("fireworks mark a national day from 20:00, in that country only", () => {
  assert.ok(fireworksAt(6, 4, 22, "US"), "a national day");
  assert.ok(!fireworksAt(6, 4, 22) && !fireworksAt(6, 4, 22, "EE"), "but not without a country, or in another one");
  assert.ok(!fireworksAt(6, 5, 22, "US"), "not the day after");
  assert.ok(!fireworksAt(6, 4, 19, "US"), "not before 20:00");
});

// Seasons.

/**
 * The plan for a breezy, snowless midday in the middle of `month`, with the
 * day's mean temperature if known.
 */
function midMonth(scene: "house" | "grove", month: number, latitude: number, dayMeanC?: number) {
  const input = halloweenNight();
  input.scene = scene;
  input.latitude = latitude;
  input.dayMeanC = dayMeanC;
  input.environment.timestamp = Date.UTC(2026, month, 15, 12);
  input.environment.solarElevation = 30;
  Object.assign(input.weather, { wind_kmh: 12, wind_dir: 270, snow_depth_m: 0 });
  return planScene(input);
}

test("without the day's mean temperature, the calendar alone decides the season", () => {
  assert.equal(planScene(christmasEveUtc()).season, WINTER, "late December");
  assert.equal(midMonth("house", DECEMBER, 41.9).season, WINTER, "mid-December at 42 degrees north");
});

test("in December the day's mean temperature decides between bare trees, autumn colour and full leaf", () => {
  assert.equal(midMonth("house", DECEMBER, 41.9, -2).season, WINTER, "a cold December is winter");
  assert.equal(midMonth("house", DECEMBER, 25.2, 21).season, SUMMER, "Dubai in December is not bare trees");
  assert.equal(midMonth("house", DECEMBER, 33.4, 13).season, AUTUMN, "Phoenix in December");
});

test("trees stand bare only where the day averages below 10 C", () => {
  assert.equal(midMonth("house", DECEMBER, 41.9, 9.9).season, WINTER, "9.9 C");
  assert.equal(midMonth("house", DECEMBER, 41.9, 10).season, AUTUMN, "10 C");
});

test("leaves turn only where the day averages below 18 C", () => {
  assert.equal(midMonth("house", DECEMBER, 41.9, 17.9).season, AUTUMN, "December at 17.9 C");
  assert.equal(midMonth("house", DECEMBER, 41.9, 18).season, SUMMER, "December at 18 C");
  assert.equal(midMonth("house", OCTOBER, 41.9, 17.9).season, AUTUMN, "October at 17.9 C");
  assert.equal(midMonth("house", OCTOBER, 41.9, 18).season, SUMMER, "October at 18 C");
});

test("the grove's ground in a warm December is its summer ground", () => {
  const ground = (month: number, latitude: number, dayMeanC?: number) =>
    ref(midMonth("grove", month, latitude, dayMeanC).layers.find((found) => found.id === "layer-grove"));
  assert.equal(ground(DECEMBER, 25.2, 21), ground(JULY, 25.2, 30), "the grove stays green too");
});

test("October is autumn only where the days are cool", () => {
  assert.equal(midMonth("house", OCTOBER, 41.9, 9).season, AUTUMN);
  assert.equal(midMonth("house", OCTOBER, 25.2, 30).season, SUMMER);
});

test("leaves fall in a cool October and not in a hot one", () => {
  const leaves = (dayMeanC: number) =>
    midMonth("grove", OCTOBER, 25.2, dayMeanC).layers.some((found) => found.id === "layer-leaves");
  assert.equal(leaves(30), false);
  assert.equal(leaves(12), true);
});

test("a cold day in July is still summer", () => {
  assert.equal(midMonth("house", JULY, 41.9, 4).season, SUMMER);
});

test("the tropics stay in leaf all year, however cold the day", () => {
  assert.equal(midMonth("house", DECEMBER, 23.43, -2).season, SUMMER, "just inside the Tropic of Cancer");
  assert.equal(midMonth("house", DECEMBER, 23.44, -2).season, WINTER, "on it");
  assert.equal(midMonth("house", JULY, -23.43, -2).season, SUMMER, "just inside the Tropic of Capricorn");
});

test("south of the equator July is winter where it is cold and autumn where it is mild", () => {
  assert.equal(midMonth("house", JULY, -41.3, 5).season, WINTER);
  assert.equal(midMonth("house", JULY, -27.5, 16).season, AUTUMN, "Brisbane in July");
});

const SYDNEY_APRIL = Date.UTC(2026, 3, 15, 2);

test("April in Sydney is autumn", () => {
  assert.equal(planScene(sydney(SYDNEY_APRIL, 36000)).season, AUTUMN);
});

test("leaves fall in Sydney in April", () => {
  assert.ok(planScene(sydney(SYDNEY_APRIL, 36000)).layers.some((found) => found.id === "layer-leaves"));
});

test("the same April day is in leaf north of the equator and on it", () => {
  assert.equal(planScene(sydney(SYDNEY_APRIL, 36000, 40)).season, SUMMER, "spring is drawn as summer");
  assert.equal(planScene(sydney(SYDNEY_APRIL, 36000, 0)).season, SUMMER, "the tropics stay in leaf");
});

test("Christmas in Sydney falls in summer", () => {
  assert.equal(planScene(sydneyChristmas()).season, SUMMER);
});

test("July in Sydney is winter", () => {
  assert.equal(planScene(sydney(Date.UTC(2026, 6, 15, 2), 36000)).season, WINTER);
});
