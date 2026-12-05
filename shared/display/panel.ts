// SPDX-License-Identifier: GPL-2.0-or-later
// The bar's two displays, and the XPM bitmaps the app draws on the front one.

export const FRONT = { width: 72, height: 16 };
export const REAR = { width: 160, height: 80 };
/** The front display holds two rows of the firmware's text. */
export const ROW_HEIGHT = 8;

/** `#rrggbb` for an RGB triple. */
export function hex(rgb: number[]): string {
  return "#" + rgb.map((channel) => channel.toString(16).padStart(2, "0")).join("");
}

/**
 * An XPM2 bitmap. `rows` hold one character per pixel; `palette` gives each
 * character its colour, as `#rrggbb` or `none` for transparent.
 */
export function xpm(rows: string[], palette: [character: string, colour: string][]): string {
  const colours = palette.map(([character, colour]) => `${character} c ${colour}\n`).join("");
  return `! XPM2\n${rows[0].length} ${rows.length} ${palette.length} 1\n${colours}${rows.join("\n")}\n`;
}

/** A bitmap font: each character's rows, top to bottom, as strings of "0" and "1". */
type Font = Record<string, string[]>;

/**
 * A line of text as bitmap rows, with `gap` clear columns between glyphs.
 * Ink is written as `on` and everything else as `off`. A character the font
 * lacks is drawn as `fallback`; without one, it is an error.
 */
export function textRows(font: Font, text: string, gap: number, on = "1", off = "0", fallback?: string): string[] {
  const glyphs = [...text].map((character) => {
    const glyph = font[character] ?? (fallback === undefined ? undefined : font[fallback]);
    if (!glyph) throw new Error(`The font has no glyph for "${character}"`);
    return glyph;
  });
  return glyphs[0].map((_, y) =>
    glyphs.map((glyph) => glyph[y].replace(/0/g, off).replace(/1/g, on)).join(off.repeat(gap)),
  );
}
