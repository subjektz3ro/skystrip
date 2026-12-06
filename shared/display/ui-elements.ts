// SPDX-License-Identifier: GPL-2.0-or-later
// Decides whether a widget already on the bar can be reused. The firmware
// lets an existing element change its text, bitmap data or lease, but ignores
// changes to its position, size and colours.
import type { Element } from "./channel.ts";

/**
 * Every geometry and style field a widget can carry. Most widgets are text,
 * rectangles or bitmaps. Animation paths, sections and looping are also
 * compared, so a different animation always gets a fresh id. The fields are
 * read directly: enumerating
 * an object's keys is slow in the bar's runtime, and this runs for every
 * widget on each repaint.
 */
export const WIDGET_STYLE_FIELDS = [
  "x",
  "y",
  "width",
  "height",
  "display",
  "align",
  "font",
  "color",
  "scroll_rate",
  "scroll_start_delay",
  "z_index",
  "fill",
  "border_width",
  "border_color",
  "radius",
  "opacity",
  "scroll_repeat_delay",
  "path",
  "stock_path",
  "section",
  "loop",
  "timestamp",
  "direction",
  "show_hours",
] as const;

type Fields = Record<string, unknown>;

function sameColours(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** True when `after` differs from `before` only in content the firmware can update in place. */
export function sameWidget(before: Element, after: Element): boolean {
  if (before.id !== after.id || before.type !== after.type) return false;
  const a = before as unknown as Fields;
  const b = after as unknown as Fields;
  for (let i = 0; i < WIDGET_STYLE_FIELDS.length; i++) {
    const field = WIDGET_STYLE_FIELDS[i];
    if (a[field] !== b[field]) return false;
  }
  return sameColours(a.fill_colors, b.fill_colors);
}

/** True when the content the firmware can update in place differs. */
export function contentChanged(before: Element, after: Element): boolean {
  if (before.type === "text" && after.type === "text") return before.text !== after.text;
  if (before.type === "xpmbitmap" && after.type === "xpmbitmap") return before.data !== after.data;
  return false;
}
