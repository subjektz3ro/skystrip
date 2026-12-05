// SPDX-License-Identifier: GPL-2.0-or-later
// A saved tree state must belong to this place and this growing cycle.
import assert from "node:assert/strict";
import test from "node:test";
import { foliageCycle, storedFoliage } from "../../shared/weather/foliage-cache.ts";
import { DAY } from "../../shared/util/time.ts";

const day = (year: number, month: number, date = 1) => Date.UTC(year, month - 1, date) / DAY;
const point = "41.8827,-87.6233";
const today = day(2026, 12, 3);
const saved = { key: point, day: today - 10, stage: 0 };

test("a winter cache survives New Year and expires at local spring", () => {
  assert.deepEqual(storedFoliage(saved, point, day(2027, 2, 28), 42), { ...saved, frozen: false });
  assert.equal(storedFoliage(saved, point, day(2027, 3), 42), null);
  const south = { ...saved, day: day(2026, 7) };
  assert.deepEqual(storedFoliage(south, point, day(2026, 8, 31), -34), { ...south, frozen: false });
  assert.equal(storedFoliage(south, point, day(2026, 9), -34), null);
  assert.equal(foliageCycle(day(2026, 2, 28), 42), 2025);
  assert.equal(foliageCycle(day(2026, 3), 42), 2026);
});

test("every packaged foliage stage can be restored, including bare zero", () => {
  for (let stage = 0; stage <= 5; stage++) {
    const value = { ...saved, stage };
    assert.deepEqual(storedFoliage(value, point, today, 42), { ...value, frozen: false });
  }
});

test("a frozen lake is restored with its stage; anything but true is open water", () => {
  assert.equal(storedFoliage({ ...saved, frozen: true }, point, today, 42)?.frozen, true);
  for (const frozen of [false, "true", 1, null, undefined]) {
    assert.equal(storedFoliage({ ...saved, frozen }, point, today, 42)?.frozen, false);
  }
});

test("corrupt, future, old-cycle and other-place caches are ignored", () => {
  const invalid: unknown[] = [null, [], {}, { ...saved, key: "0,0" }];
  for (const stage of [null, "0", -1, 6, 0.5, NaN, Infinity]) invalid.push({ ...saved, stage });
  for (const at of [null, "1", today + 1, today - 367, today - 0.5, NaN, day(2026, 2)]) {
    invalid.push({ ...saved, day: at });
  }
  for (const value of invalid) assert.equal(storedFoliage(value, point, today, 42), null);
});
