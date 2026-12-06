// SPDX-License-Identifier: GPL-2.0-or-later
// An XPM2 reader and compositor written independently of the app's, to check
// its bitmaps by what they show. Updating an element replaces its whole RGBA
// image, including transparent pixels, as the checked firmware does.
import assert from "node:assert/strict";

// Elements are `any`: callers pass both hand-written bitmaps and the firmware
// API's element union, of which only the bitmap member has `data`.
export function composite(elements: any[]) {
  const pixels = new Uint8Array(72 * 16 * 3);
  for (const element of elements.slice().sort((a, b) => (a.z_index ?? 10) - (b.z_index ?? 10))) {
    const lines = element.data.split("\n");
    assert.equal(lines.shift(), "! XPM2");
    const [w, h, colors, cpp] = lines.shift()!.split(" ").map(Number);
    assert.ok(colors >= 1 && colors <= 32);
    assert.equal(cpp, 1);
    const palette = new Map<string, number[] | null>();
    for (const line of lines.splice(0, colors)) {
      const [, key, value] = /^(.) c (.*)$/.exec(line)!;
      palette.set(key, value === "none" ? null : [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)));
    }
    for (let y = 0; y < h; y++) {
      assert.equal(lines[y].length, w);
      for (let x = 0; x < w; x++) {
        assert.ok(palette.has(lines[y][x]));
        const color = palette.get(lines[y][x]);
        if (color) pixels.set(color, ((element.y + y) * 72 + element.x + x) * 3);
      }
    }
  }
  return pixels;
}

/** The distinct colours a clock element lights, as "r,g,b" strings. */
export function clockInks(element: any): string[] {
  const pixels = composite([element]);
  const inks = new Set<string>();
  for (let y = 0; y < 6; y++) {
    for (let x = 0; x < 19; x++) {
      const p = (y * 72 + x) * 3;
      if (pixels[p] || pixels[p + 1] || pixels[p + 2]) inks.add([...pixels.slice(p, p + 3)].join(","));
    }
  }
  return [...inks];
}
