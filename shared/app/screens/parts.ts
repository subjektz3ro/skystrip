// SPDX-License-Identifier: GPL-2.0-or-later
// Building blocks shared by every screen: text lines, the two-row front
// layout with its hints, and the rear-screen line writer.
import type { State } from "../state.ts";
import type { Gesture } from "../../display/hints.ts";
import type { Element } from "../../display/channel.ts";
import { REAR, FRONT, ROW_HEIGHT } from "../../display/panel.ts";
import { ascii } from "../../util/text.ts";
import { SETUP_FIELDS } from "../settings-menu.ts";
import { gestureTextWidth, HINT_INK, gestureElement } from "../../display/hints.ts";

type TextElement = Extract<Element, { type: "text" }>;

type Panel = "front" | "back";

export const WHITE = "#FFFFFFFF";
const BLACK = "#000000FF";
/** The cursor shares the hints' amber: both mark what the controls act on. */
export const CURSOR_INK = HINT_INK + "FF";

/** Width of a line of text on the rear display, inside its margins. */
const REAR_TEXT_WIDTH = 140;

// Menus cover the scene: scene layers sit below both of these, and the
// opaque backgrounds sit below every other menu element.
const BACKGROUND_Z = 30;
export const TEXT_Z = 31;

/** The wizard asks for a country and a location, then each preference field. */
export const SETUP_PLACE_STEPS = 2;

/** The rear heading for step `number` of first-run setup, counted from 1. */
export function setupHeading(number: number, title: string): string {
  return `SETUP ${number}/${SETUP_PLACE_STEPS + SETUP_FIELDS.length}: ${title}`;
}

export function label(id: string, text: string, x: number, y: number, display: Panel = "back"): TextElement {
  return {
    id,
    type: "text",
    text: ascii(text) || " ",
    x,
    y,
    display,
    width: display === "front" ? FRONT.width : REAR_TEXT_WIDTH,
    align: "top_left",
    font: "small",
    color: WHITE,
    scroll_rate: 600,
    scroll_start_delay: 1200,
  };
}

/** The full-height animated gesture beside a front menu's text, if it has one. */
export interface FrontHints {
  gesture?: Gesture;
}

/** The two-line front layout used by every menu screen. */
export function frontLines(
  idTop: string,
  top: string,
  idBottom: string,
  bottom: string,
  hints: FrontHints = {},
): Element[] {
  const lines = [label(idTop, top, 0, 0, "front"), label(idBottom, bottom, 0, ROW_HEIGHT, "front")];
  if (!hints.gesture) return lines;
  for (const line of lines) line.width = gestureTextWidth(hints.gesture);
  return [...lines, gestureElement(hints.gesture)];
}

/** A secondary Start action stays visible without squeezing the front's wheel and value. */
export function rearStart(elements: Element[]): void {
  const cue = gestureElement("start", "back");
  for (const element of elements) {
    if (element.type === "text" && element.display === "back" && (element.y ?? 0) + ROW_HEIGHT > cue.y) {
      element.width = Math.min(element.width ?? REAR.width, cue.x - (element.x ?? 0) - 2);
    }
  }
  elements.push(cue);
}

/** Whether a readout covers the scene: one is showing, or the scene behind it is still changing. */
export function readingOut(state: State, now: number): boolean {
  return now < state.readoutUntil || state.revealing;
}

/** One centred front line in the firmware's condensed font. */
export function title(text: string): Element {
  return {
    id: "title",
    type: "text",
    text,
    x: FRONT.width / 2,
    y: FRONT.height / 2,
    align: "center",
    font: "condensed",
    color: WHITE,
  };
}

export function background(display: Panel): Element {
  const size = display === "front" ? FRONT : REAR;
  return {
    id: display + "-bg",
    type: "rectangle",
    ...size,
    fill: "solid",
    fill_colors: [BLACK],
    border_width: 0,
    display,
    z_index: BACKGROUND_Z,
  };
}

/** A rear-panel line builder that appends to `elements`. */
export function rearWriter(elements: Element[]): (id: string, text: string, y: number) => void {
  return (id, text, y) => {
    elements.push(label(id, text, 3, y));
  };
}

export type Rear = ReturnType<typeof rearWriter>;

/** What a screen draws with: the state, the time, and where its elements go. */
export interface Canvas {
  state: State;
  now: number;
  elements: Element[];
  rear: Rear;
}

/** Draws one screen's front and rear elements onto the canvas. */
export type Screen = (canvas: Canvas) => void;
