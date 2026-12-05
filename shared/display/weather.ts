// SPDX-License-Identifier: GPL-2.0-or-later
// A quiet weather mark and page name above the report's scrolling text.
import art from "../data/panel-font.json" with { type: "json" };
import type { WeatherIcon } from "../model/weather.ts";
import type { Element } from "./channel.ts";
import { textRows, xpm } from "./panel.ts";

// Nine columns by seven rows. The clear-sky sparkle is neutral about day/night;
// a question mark never substitutes clear weather for a missing reading.
const ICONS: Record<WeatherIcon, string> = {
  clear: "000a00000/000a00000/0aaaaa000/000a00000/000a000b0/000000bbb/0000000b0",
  partly: "0a0000000/aaa0gg000/0a0gggg00/00gggggg0/0gggggggg/00gggggg0/000000000",
  cloud: "000gg0000/00gggg000/0ggggggg0/ggggggggg/0ggggggg0/000000000/000000000",
  fog: "000000000/gggggg000/000000000/00ggggggg/000000000/gggggg000/000000000",
  precip: "000gg0000/00gggg000/0gggggggg/00ggggg00/0000b0000/000b0b000/0000b0000",
  rain: "000gg0000/00gggg000/0gggggggg/00ggggg00/000000000/00b00b000/0b00b0000",
  snow: "000gg0000/00gggg000/0gggggggg/00ggggg00/0000b0000/000bbb000/0000b0000",
  mix: "000gg0000/00gggg000/0gggggggg/00ggggg00/000000b00/00b00bbb0/0b0000b00",
  storm: "000gg0000/00gggg000/0gggggggg/00ggagg00/000aa0000/00aaa0000/000a00000",
  unknown: "000ggg000/00g000g00/00000g000/0000g0000/0000g0000/000000000/0000g0000",
};

/** Fixed geometry lets a new page replace the whole header without leaving old pixels. */
export function reportIdentity(icon: WeatherIcon, title: "NOW" | "TODAY"): Element {
  const letters = textRows(art.font, title, art.glyphGap, "w");
  const rows = ICONS[icon].split("/").map((row, y) => (row + "000" + (letters[y - 1] || "")).padEnd(36, "0"));
  return {
    id: "report-identity",
    type: "xpmbitmap",
    x: 0,
    y: 0,
    display: "front",
    data: xpm(rows, [
      ["0", "#000000"],
      ["w", "#FFFFFF"],
      ["g", "#8199A6"],
      ["b", "#55B8DE"],
      ["a", "#DDAA55"],
    ]),
  };
}
