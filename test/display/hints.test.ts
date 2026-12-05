// SPDX-License-Identifier: GPL-2.0-or-later
// The control hints on the front display: Play/Pause for Start at the right
// edge, a Back arrow at the bottom left, and the animated gestures.
import assert from "node:assert/strict";
import test from "node:test";
import { BACK_MARGIN, hintElement, gestureElement, gestureTextWidth } from "../../shared/display/hints.ts";
import type { Hint } from "../../shared/display/hints.ts";
import ui from "../../shared/data/ui-assets.json" with { type: "json" };

/** One hint on one front row: where it is drawn, and its bitmap taken apart. */
interface Placed {
  name: string;
  hint: Hint;
  row: 0 | 1;
  x: number;
  y: number;
  data: string;
  /** The size the bitmap's header declares. */
  width: number;
  height: number;
  /** The pixel rows after the header and the two palette lines. */
  rows: string[];
}

/** The Start hint on both rows. */
function placedHints(): Placed[] {
  const placed: Placed[] = [];
  for (const hint of ["start"] as const) {
    for (const row of [0, 1] as const) {
      const element = hintElement(hint, row);
      assert.equal(element.type, "xpmbitmap");
      if (element.type !== "xpmbitmap") continue;
      const [header, ...body] = element.data.trim().split("\n").slice(1);
      const [width, height, colors] = header.split(" ").map(Number);
      const rows = body.slice(colors);
      placed.push({
        name: `${hint} on row ${row}`,
        hint,
        row,
        x: element.x!,
        y: element.y!,
        data: element.data,
        width,
        height,
        rows,
      });
    }
  }
  return placed;
}

test("the Start hint is a bitmap on either front row", () => {
  assert.equal(placedHints().length, 2);
});

test("a hint is amber, apart from the white text", () => {
  for (const hint of placedHints()) assert.ok(hint.data.includes("#FFC45C"), hint.name);
});

test("a hint's bitmap has the rows and columns its header declares", () => {
  for (const hint of placedHints()) {
    assert.equal(hint.rows.length, hint.height, hint.name);
    assert.ok(
      hint.rows.every((line) => line.length === hint.width),
      hint.name,
    );
  }
});

test("a hint sits flush with the right edge, inside its row", () => {
  for (const hint of placedHints()) {
    assert.equal(hint.x + hint.width, 72, hint.name + ": flush with the right edge");
    assert.ok(hint.y + hint.height <= (hint.row + 1) * 8, hint.name + ": inside its row");
  }
});

test("Back has a fixed corner and leaves a gap before lower-row text", () => {
  const back = hintElement("back", 1);
  assert.equal(back.type, "xpmbitmap");
  assert.equal(back.x, 0);
  assert.equal(back.y, 9);
  assert.equal(BACK_MARGIN, 9);
  if (back.type === "xpmbitmap") assert.ok(back.data.includes("7 7 2 1"));
});

test("every gesture selects a declared native section with space for its physical control", () => {
  for (const gesture of ["turn", "press", "both", "start", "twice"] as const) {
    const element = gestureElement(gesture);
    const bank = gesture === "start" || gesture === "twice" ? ui.buttons : ui.gestures;
    assert.ok(element.type === "animation" && "path" in element);
    assert.equal(element.path, bank.path);
    assert.ok(bank.sections.includes(gesture));
    assert.equal(element.x! + bank.width, 72);
    assert.ok(element.y! + bank.height <= 16);
    assert.ok(gestureTextWidth(gesture) <= element.x! - 2);
  }
});

test("the outlined Play/Pause key is wide and flat on both front rows", () => {
  for (const hint of placedHints().filter((hint) => hint.hint === "start")) {
    assert.equal(hint.width, 19);
    assert.equal(hint.height, 7);
    assert.ok(hint.rows[0].startsWith("0000"));
    assert.equal(hint.rows.at(-1), "2".repeat(19));
    assert.ok(hint.data.includes("#7F622E"), "the outline is quieter than the symbol");
  }
});
