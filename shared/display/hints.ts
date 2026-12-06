// SPDX-License-Identifier: GPL-2.0-or-later
// One symbol per physical control, shared by menus, reports and lessons.
import type { Element } from "./channel.ts";
import { FRONT, REAR, ROW_HEIGHT, xpm } from "./panel.ts";
import ui from "../data/ui-assets.json" with { type: "json" };

export type Hint = "press" | "start";
type Control = "start" | "back";

export const HINT_INK = "#FFC45C";
/** Space for the Back symbol and a two-pixel gap on the lower row. */
export const BACK_MARGIN = 9;
export type Gesture = Hint | "turn" | "both" | "twice";

function gestureBank(gesture: Gesture) {
  return gesture === "start" || gesture === "twice" ? ui.buttons : ui.gestures;
}

/** Both text rows leave room for the actual control, including the wide key. */
export function gestureTextWidth(gesture: Gesture): number {
  return FRONT.width - gestureBank(gesture).width - 2;
}

/** Native motion demonstrates the gesture without adding redraw timers. */
export function gestureElement(
  gesture: Gesture,
  display: "front" | "back" = "front",
): Element & { x: number; y: number } {
  const bank = gestureBank(gesture);
  const rear = display === "back";
  return {
    id: rear ? "hint-start-rear" : "hint-gesture",
    type: "animation",
    path: bank.path,
    section: gesture,
    loop: true,
    // The firmware owns the rear's rightmost 20 columns for status icons.
    x: (rear ? REAR.width - 20 : FRONT.width) - bank.width,
    y: rear ? REAR.height - bank.height : 0,
    display,
    z_index: 32,
  };
}

const SHAPES: Record<Control, string[]> = {
  start: [
    "0000222222222220000",
    "0002001000101002000",
    "0020001100101000200",
    "0200001110101000020",
    "2000001100101000002",
    "2000001000101000002",
    "2222222222222222222",
  ],
  back: ["0010000", "0100000", "1111110", "0100001", "0010001", "0000001", "0001110"],
};
const BITMAPS = {} as Record<Control, string>;
for (const control of ["start", "back"] as const) {
  BITMAPS[control] = xpm(SHAPES[control], [
    ["0", "#000000"],
    ["1", HINT_INK],
    ...(control === "start" ? [["2", "#7F622E"] as [string, string]] : []),
  ]);
}

/** Back sits at the left; the action control sits at the right. */
export function hintElement(hint: Control, row: 0 | 1): Element {
  return {
    id: `hint-${hint}-${row}`,
    type: "xpmbitmap",
    x: hint === "back" ? 0 : FRONT.width - SHAPES[hint][0].length,
    y: row * ROW_HEIGHT + (row ? 1 : 0),
    data: BITMAPS[hint],
    display: "front",
    // A newly created full-panel loading bitmap must not cover an older control.
    z_index: 32,
  };
}
