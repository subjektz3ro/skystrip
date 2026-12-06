// SPDX-License-Identifier: GPL-2.0-or-later
// The weather-warning card: two marquee lines between pulsing brackets,
// rendered as one bitmap. The font comes from data/panel-font.json, the
// colours and layout from data/alert-card.json.
import { MAX_EVENT } from "./cap.ts";
import card from "../data/alert-card.json" with { type: "json" };
import panelFont from "../data/panel-font.json" with { type: "json" };
import type { Element } from "../display/channel.ts";
import { hex, textRows, xpm } from "../display/panel.ts";
import { foldAccents } from "../util/text.ts";

/**
 * A warning frame's lease, in seconds: an unrenewed card leaves the display
 * this long after its last draw.
 */
export const ALERT_LEASE_SECONDS = 20;

/** In front of the scene layers and of menu text. */
const ALERT_Z = 40;

// Longest inputs accepted, in characters.
const MAX_TEXT = 1024;
const MAX_EXPIRY = 64;

/** The card's two lines: the event, then when it ends. */
const LINES = 2;
/** Rows in every glyph of the panel font. */
const GLYPH_HEIGHT = 5;

const FONT: Record<string, string[]> = panelFont.font;
/** The font's own ASCII replacements, each mapped to the non-ASCII characters it stands for. */
const NORMALIZE: Record<string, string> = panelFont.normalize;
const NORMALIZE_KEYS = Object.keys(NORMALIZE);
/** Columns between the brackets, where the text runs. */
const BOX_WIDTH = card.box[1] - card.box[0] + 1;
const BLANK_ROW = "A".repeat(card.width);

/**
 * `value` in the characters the panel font has: upper case, accents folded as
 * in place names, look-alikes the font table knows (full-width letters,
 * fractions) spelt out, other non-ASCII dropped, and anything else unknown
 * shown as "?".
 */
export function alertText(value: string): string {
  if (value.length > MAX_TEXT) throw new Error("Alert presentation text exceeds budget");
  let ascii = "";
  for (const char of foldAccents(value)) {
    if (char.charCodeAt(0) < 128) {
      ascii += char;
    } else {
      for (const key of NORMALIZE_KEYS) {
        if (NORMALIZE[key].includes(char)) {
          ascii += key;
          break;
        }
      }
    }
  }
  let text = "";
  for (const char of ascii.toUpperCase().trim()) text += FONT[char] ? char : "?";
  return text || "?";
}

/** Width of a line in pixels, including the gaps between glyphs. */
function alertTextWidth(text: string): number {
  let width = -panelFont.glyphGap;
  for (const char of text) {
    width += (FONT[char.toUpperCase()]?.[0].length || panelFont.defaultGlyphWidth) + panelFont.glyphGap;
  }
  return text ? width : 0;
}

/**
 * Frames for one pass of a line: the minimum when it fits the box, otherwise
 * enough to scroll it past at the card's speed.
 */
function frameCount(text: string): number {
  const width = alertTextWidth(text);
  return width <= BOX_WIDTH
    ? card.marquee.minimum
    : Math.max(
        card.marquee.minimum,
        Math.min(card.marquee.maximum, Math.ceil(((width + card.marquee.gap) / card.speed) * card.fps)),
      );
}

/** A warning card ready to draw frame by frame. */
export interface AlertPlan {
  /** The two lines as shown, in the panel font's characters. */
  event: string;
  expiry: string;
  /** Frames in one loop of the card. */
  frames: number;
  fps: number;
  /** Bitmap rows of each line at full width, before scrolling. */
  rows: string[][];
}

/**
 * Lays out a warning card. An event too long to scroll past within the
 * longest loop is replaced by a generic label; a deadline that long is an
 * error.
 */
export function alertPlan(event: string, expiry: string): AlertPlan {
  if (!event || event.length > MAX_EVENT || !expiry || expiry.length > MAX_EXPIRY) {
    throw new Error("Invalid alert labels");
  }
  const maximum = Math.max(0, Math.trunc((card.marquee.maximum * card.speed) / card.fps) - card.marquee.gap);
  let label = alertText(event);
  if (alertTextWidth(label) > maximum) label = /\bemergency\s*$/i.test(event) ? "WEATHER EMERGENCY" : "WEATHER WARNING";
  const end = alertText(expiry);
  if (alertTextWidth(end) > maximum) throw new Error("Alert deadline exceeds presentation budget");
  return {
    event: label,
    expiry: end,
    frames: Math.max(frameCount(label), frameCount(end)),
    fps: card.fps,
    rows: [
      textRows(FONT, label, panelFont.glyphGap, "E", "A", "?"),
      textRows(FONT, end, panelFont.glyphGap, "T", "A", "?"),
    ],
  };
}

/**
 * One line at frame `index` of `frames`: centred in the box if it fits,
 * otherwise scrolled leftward in a loop.
 */
function marquee(rows: string[], index: number, frames: number): string[] {
  const width = rows[0].length;
  if (width <= BOX_WIDTH) {
    const x = card.box[0] + Math.floor((BOX_WIDTH - width) / 2);
    return rows.map((row) => BLANK_ROW.slice(0, x) + row + BLANK_ROW.slice(x + width));
  }
  const cycle = width + card.marquee.gap;
  const offset = Math.trunc((index * cycle) / frames) % cycle;
  return rows.map((row) => {
    const repeated = row + "A".repeat(card.marquee.gap);
    const visible = (repeated + repeated).slice(offset, offset + BOX_WIDTH);
    return BLANK_ROW.slice(0, card.box[0]) + visible + BLANK_ROW.slice(card.box[1] + 1);
  });
}

/**
 * One palette per pulse step: only the brackets' red changes. The bitmap's
 * pixel codes are A background, E event ink, T deadline ink, D the dotted
 * rule and B the brackets.
 */
const PALETTES = card.pulse.map((red): [string, string][] => [
  ["A", "#000000"],
  ["E", hex(card.paint[0].color)],
  ["T", hex(card.paint[1].color)],
  ["D", hex(card.dots.color)],
  ["B", hex([red, ...card.bracketGreenBlue])],
]);

/** Frame `index` of the card as an XPM bitmap. Frames repeat after `plan.frames`. */
export function alertBitmap(plan: AlertPlan, index: number): string {
  if (!Number.isInteger(index) || index < 0) throw new Error("Invalid alert frame");
  index %= plan.frames;
  const rows = Array<string>(card.height).fill(BLANK_ROW);
  for (let line = 0; line < LINES; line++) {
    const rendered = marquee(plan.rows[line], index, plan.frames);
    for (let y = 0; y < GLYPH_HEIGHT; y++) rows[card.paint[line].y + y] = rendered[y];
  }
  for (const y of card.brackets) rows[y] = "B" + rows[y].slice(1, -1) + "B";
  const dots = rows[card.dots.y].split("");
  for (let x = card.dots.start; x < card.dots.stop; x += card.dots.step) dots[x] = "D";
  rows[card.dots.y] = dots.join("");
  return xpm(rows, PALETTES[Math.floor(index / card.pulseFrames) % PALETTES.length]);
}

/**
 * Frame `index` as the front-display element. Every frame reuses one id, so
 * each draw replaces the last.
 */
export function alertElement(plan: AlertPlan, index: number): Element {
  return {
    id: "weather-alert",
    type: "xpmbitmap",
    x: 0,
    y: 0,
    z_index: ALERT_Z,
    timeout: ALERT_LEASE_SECONDS,
    data: alertBitmap(plan, index),
  };
}
