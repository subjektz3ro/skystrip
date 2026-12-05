// SPDX-License-Identifier: GPL-2.0-or-later
// What counts as a US ZIP.
import assert from "node:assert/strict";
import { test } from "node:test";
import { validZip } from "../../shared/model/place.ts";

test("a ZIP is five digits, and leading zeros count", () => {
  assert.ok(validZip("00501"));
});

test("five zeros are the editor's empty value, not a ZIP", () => {
  assert.ok(!validZip("00000"));
});
