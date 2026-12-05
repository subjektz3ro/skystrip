// SPDX-License-Identifier: GPL-2.0-or-later
// The clock in the scene's top-left corner: the time, or the temperature,
// in 3x5 digits drawn as one small bitmap.
import type { Element } from "../display/channel.ts";
import { LEASE_SECONDS } from "../display/channel.ts";
import { hex, textRows, xpm } from "../display/panel.ts";
import art from "../data/clock-digits.json" with { type: "json" };
import { CLOCK_Z } from "./layers.ts";
import { DEFAULT_SCENE_SETTINGS } from "../model/preferences.ts";
import { displayDegrees, timeOfDay } from "../model/units.ts";
import type { SceneInput } from "../model/scene.ts";

/** A previewed hour is drawn in lilac, whatever text colour is chosen. */
export const FORECAST_INK = [220, 148, 255];
const CLOCK_WIDTH = 19;
/** Glyph rows of "1" and "0", keyed by character. */
const DIGITS: Record<string, string[]> = art.digits;
const BLANK_ROW = "A".repeat(CLOCK_WIDTH);

/** What the clock reads: "7:26", "19:26", or "33" followed by a degree sign. */
export function clockLabel(input: SceneInput, timestamp: number, showTemperature: boolean): string {
  const settings = input.settings || DEFAULT_SCENE_SETTINGS;
  if (showTemperature) {
    return displayDegrees(input.weather.temp_c, settings.units) + "°";
  }
  // A forecast shows the hour being previewed, not the present.
  const at = input.preview ? input.environment.timestamp : timestamp;
  // The digits fill the clock's width; there is no room for AM or PM.
  return timeOfDay(at, input.environment.utcOffsetSeconds, { clock: settings.clockFormat });
}

/** The label as an XPM bitmap: `B` is ink, `A` is transparent. */
function bitmap(label: string, ink: number[]): string {
  const digits = textRows(DIGITS, label, 1, "B", "A");
  const width = digits[0].length;
  if (width > CLOCK_WIDTH - 1) throw new Error("Clock label does not fit");
  const left = Math.max(1, Math.floor((CLOCK_WIDTH - width) / 2));
  // One clear row above the digits, and the label centred in the clock's width.
  const rows = [BLANK_ROW, ...digits.map((row) => ("A".repeat(left) + row + BLANK_ROW).slice(0, CLOCK_WIDTH))];
  return xpm(rows, [
    ["A", "none"],
    ["B", hex(ink)],
  ]);
}

type ClockElement = Extract<Element, { type: "xpmbitmap" }>;
let last: { key: string; element: ClockElement } | null = null;

/**
 * The clock element. The same object is returned while the reading and
 * colour are unchanged, so callers can tell cheaply that nothing changed.
 */
export function clockElement(input: SceneInput, timestamp: number, showTemperature: boolean): ClockElement {
  const settings = input.settings || DEFAULT_SCENE_SETTINGS;
  const label = clockLabel(input, timestamp, showTemperature);
  // A previewed hour is drawn in its own colour so it cannot pass for the present.
  const ink = input.preview ? FORECAST_INK : settings.clockInk;
  const key = label + ink.join(",");
  if (last && last.key === key) return last.element;
  const element: ClockElement = {
    id: "layer-clock",
    type: "xpmbitmap",
    x: 0,
    y: 0,
    z_index: CLOCK_Z,
    timeout: LEASE_SECONDS,
    data: bitmap(label, ink),
  };
  last = { key, element };
  return element;
}
