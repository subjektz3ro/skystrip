// SPDX-License-Identifier: GPL-2.0-or-later
// Folding text to what the bar's fonts can draw: printable ASCII,
// single-spaced and trimmed.
import assert from "node:assert/strict";
import test from "node:test";
import { ascii } from "../../shared/util/text.ts";

test("ascii leaves text the firmware can already draw untouched", () => {
  for (const clean of ["", "Chicago", "NOW: 50F, feels 46F.", "a b", "~!@#$%^&*()_+{}|:<>?"]) {
    assert.equal(ascii(clean), clean);
  }
});

test("ascii drops what the firmware cannot draw and tidies the spaces left behind", () => {
  const cases: [string, string][] = [
    ["Zürich", "Zrich"],
    ["東京 Tokyo", "Tokyo"],
    ["rain 🌧 later", "rain later"],
    ["line\nbreak", "linebreak"],
    ["tab\tstop", "tabstop"],
    ["two  spaces", "two spaces"],
    ["  padded  ", "padded"],
    [" lead", "lead"],
    ["trail ", "trail"],
    ["10°", "10"],
    ["\u007f", ""],
    ["☁", ""],
  ];
  for (const [value, expected] of cases) assert.equal(ascii(value), expected, JSON.stringify(value));
});

test("ascii output is always printable, single-spaced and trimmed", () => {
  for (const value of ["  a   b  ", "\u0000x\u001fy", "é è ê", "a   b    c"]) {
    assert.match(ascii(value), /^(?:[\x21-\x7e]+(?: [\x21-\x7e]+)*)?$/, JSON.stringify(value));
  }
});
