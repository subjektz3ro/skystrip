// SPDX-License-Identifier: GPL-2.0-or-later
// The display choices: how stored ones are read back, how one is changed, and
// when two sets of choices are the same.
import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_PREFERENCES,
  preferenceOptions,
  preferenceValue,
  samePreferences,
  storedPreferences,
  withPreference,
} from "../../shared/model/preferences.ts";
import type { PreferenceKey } from "../../shared/model/preferences.ts";

const KEYS: PreferenceKey[] = ["units", "ink", "christmas", "halloween", "clock"];

test("anything stored but an object is read as the default choices", () => {
  for (const value of [null, [], false, 123, "orange"]) {
    assert.deepEqual(storedPreferences(value), DEFAULT_PREFERENCES, JSON.stringify(value));
  }
});

test("each stored choice is read on its own: one that is not among its options falls back to its default", () => {
  assert.deepEqual(storedPreferences({ units: "c", ink: "white", christmas: "off", halloween: "tomorrow" }), {
    units: "c",
    ink: "orange",
    christmas: "off",
    halloween: "oct28-nov2",
  });
});

test("a stored field that is not a choice is dropped, so it cannot reach the scene", () => {
  assert.deepEqual(storedPreferences({ ...DEFAULT_PREFERENCES, CHRISTMAS_FORCED: true }), DEFAULT_PREFERENCES);
});

test("a stored clock format that is not one of the options is read as the 12-hour clock", () => {
  assert.equal(storedPreferences({ clock: "bogus" }).clock, undefined);
});

test("a 24-hour clock is stored as a clock choice", () => {
  assert.equal(withPreference(DEFAULT_PREFERENCES, "clock", "24").clock, "24");
});

test("a 12-hour clock is stored as no clock choice at all", () => {
  const twelve = withPreference({ ...DEFAULT_PREFERENCES, clock: "24" }, "clock", "12");
  assert.equal("clock" in twelve, false);
});

test("changing the clock to 24-hour and back gives back exactly the choices it started from", () => {
  const roundTrip = withPreference(withPreference(DEFAULT_PREFERENCES, "clock", "24"), "clock", "12");
  assert.deepEqual(roundTrip, DEFAULT_PREFERENCES);
  assert.equal(samePreferences(roundTrip, DEFAULT_PREFERENCES), true);
});

test("an option a choice does not have leaves the choices unchanged", () => {
  for (const key of KEYS) {
    assert.deepEqual(withPreference(DEFAULT_PREFERENCES, key, "bogus"), DEFAULT_PREFERENCES, key);
  }
});

test("choices that differ in any one field are not the same", () => {
  for (const key of KEYS) {
    const other = preferenceOptions(key).find((option) => option !== preferenceValue(DEFAULT_PREFERENCES, key));
    assert.equal(samePreferences(withPreference(DEFAULT_PREFERENCES, key, other), DEFAULT_PREFERENCES), false, key);
  }
});
