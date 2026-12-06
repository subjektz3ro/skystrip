// SPDX-License-Identifier: GPL-2.0-or-later
// Place names folded to the letters the bar can draw, and the list of
// countries to choose from.
import assert from "node:assert/strict";
import test from "node:test";
import { COUNTRIES, readableName } from "../../shared/location/names.ts";

test("accented letters are folded to the plain ones the bar can draw", () => {
  assert.equal(readableName("São Paulo / Łódź / Zürich / Reykjavík"), "Sao Paulo / Lodz / Zurich / Reykjavik");
});

test("the country list has worldwide and every ISO country", () => {
  assert.equal(COUNTRIES.length, 250);
});
