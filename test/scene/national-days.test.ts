// SPDX-License-Identifier: GPL-2.0-or-later
// The table of each country's fireworks night, and the nights it produces.
import assert from "node:assert/strict";
import test from "node:test";
import { countryIndex } from "../../shared/location/names.ts";
import { NATIONAL_DAYS } from "../../shared/scene/national-days.ts";
import { has, inputFor } from "../helpers/scene.ts";

/** Whether fireworks are planned over the house at 22:00 on this local date (month is 0-11). */
function fireworksOn(month: number, day: number, country?: string): boolean {
  return has(inputFor("FIREWORKS", "house", { month, day, hour: 22 }, { country }), "fireworks");
}

test("fireworks follow each country's own national day", () => {
  assert.ok(fireworksOn(6, 14, "FR") && !fireworksOn(6, 14, "US") && !fireworksOn(6, 4, "FR"), "14 July in France");
  assert.ok(fireworksOn(7, 15, "IN"), "15 August in India");
  assert.ok(fireworksOn(10, 5, "GB"), "5 November in the United Kingdom");
  assert.ok(fireworksOn(0, 26, "AU"), "26 January in Australia");
});

test("US territories share the Fourth of July", () => {
  assert.ok(fireworksOn(6, 4, "PR"), "US territories share the Fourth");
});

test("a country with no fixed national day has no fireworks night of its own", () => {
  assert.ok(!fireworksOn(6, 4, "IL"), "a country with no fixed date gets New Year's Eve only");
});

test("every entry is for a country the app knows", () => {
  for (const country of Object.keys(NATIONAL_DAYS)) {
    assert.ok(countryIndex(country) >= 0, country + " is a country the app knows");
  }
});

test("every entry is a real calendar date", () => {
  for (const [country, day] of Object.entries(NATIONAL_DAYS)) {
    const month = Math.floor(day / 100);
    const date = day % 100;
    assert.ok(month >= 1 && month <= 12 && date >= 1 && date <= new Date(2024, month, 0).getDate(), country);
  }
});
