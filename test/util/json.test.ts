// SPDX-License-Identifier: GPL-2.0-or-later
// Narrowing a provider's JSON: an object, a finite number, a number within
// bounds and a string, with anything else turned away.
import assert from "node:assert/strict";
import test from "node:test";
import { finite, record, text, within } from "../../shared/util/json.ts";

test("record passes a plain object through and turns anything else into an empty one", () => {
  const object = { a: 1 };
  assert.equal(record(object), object);
  for (const value of [null, undefined, 0, 1, "text", true, [], [{ a: 1 }]]) assert.deepEqual(record(value), {});
});

test("finite accepts only real numbers and never coerces", () => {
  for (const value of [0, -0, 1.5, -40, Number.MAX_VALUE]) assert.equal(finite(value), value);
  for (const value of [NaN, Infinity, -Infinity, "1", "", null, undefined, true, [1], { valueOf: () => 1 }]) {
    assert.equal(finite(value), null);
  }
});

test("within keeps a number inside its bounds, both ends included", () => {
  const cases: [unknown, number | null][] = [
    [0, 0],
    [100, 100],
    [50.5, 50.5],
    [-0.001, null],
    [100.001, null],
    [NaN, null],
    [Infinity, null],
    ["50", null],
    [null, null],
  ];
  for (const [value, expected] of cases) assert.equal(within(value, 0, 100), expected, String(value));
});

test("text passes a string through and turns anything else into an empty one", () => {
  assert.equal(text("Chicago"), "Chicago");
  assert.equal(text(""), "");
  for (const value of [null, undefined, 0, 7, true, ["a"], { toString: () => "a" }]) assert.equal(text(value), "");
});
