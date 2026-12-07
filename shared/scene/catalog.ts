// SPDX-License-Identifier: GPL-2.0-or-later
// Finds a packaged animation for a set of conditions.
//
// Every scene layer was rendered ahead of time for each combination of the
// conditions that change it. The animations are packed into "banks" of up to
// 64 named sections; the lookup tables in catalog-index.json map a combination
// to a bank and section. A bank's default section plays every variant back to
// back, so a layer is always addressed by path *and* section.
import version from "../data/catalog-version.json" with { type: "json" };
import details from "../data/detail-banks.json" with { type: "json" };
import index from "../data/catalog-index.json" with { type: "json" };

export interface Asset {
  /** App-relative path of the bank file. */
  path: string;
  /** Two hex digits naming the section within the bank. */
  section: string;
}

/** Small independent animations addressed by name rather than by lookup. */
export const DETAIL_BANKS: Record<string, Asset> = details;

export const SECTIONS_PER_BANK = 64;
const BANKS_PER_DIRECTORY = 128;
/** The firmware rejects longer asset paths. */
const MAX_PATH = 64;
const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/**
 * `d` gives the dimensions. Asset ids occupy `b` bits each, most significant
 * first; all-one bits mean missing. `v` is flat, or `q` selects shared rows
 * from `r`, with `s` entries per row and `w` bits per row id. A block (`o`)
 * holds its entries in consecutive assets from `o`, in index order.
 */
type LookupTable =
  | ({ d: number[]; b: number } & ({ v: string } | { q: string; w: number; s: number; r: string[] }))
  | { d: number[]; o: number };
const TABLES: Record<string, LookupTable> = index;

function hex(value: number, digits: number): string {
  return value.toString(16).padStart(digits, "0");
}

export function sectionName(slot: number): string {
  return hex(slot, 2);
}

/** Read at most four base64 characters; never expand the table on the small heap. */
function entry(data: string, position: number, width: number): number {
  const padding = data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0;
  const bits = ((data.length * 3) / 4 - padding) * 8;
  const start = position * width;
  if (start + width > bits) throw new Error("No packaged animation for these conditions");
  const first = Math.floor(start / 6);
  const count = Math.ceil(((start % 6) + width) / 6);
  let value = 0;
  for (let i = 0; i < count; i++) value = value * 64 + BASE64.indexOf(data[first + i]);
  return (value >>> (count * 6 - (start % 6) - width)) & ((1 << width) - 1);
}

/** The animation for `kind` at the given index along each of its dimensions. */
export function packagedAsset(kind: string, args: number[]): Asset {
  const table = TABLES[kind];
  if (!table) throw new Error("Unknown animation kind");
  return assetAt(table, args);
}

/** The animation a table holds at the given index along each of its dimensions. */
export function assetAt(table: LookupTable, args: number[]): Asset {
  let offset = 0;
  for (let i = 0; i < table.d.length; i++) {
    if (!Number.isInteger(args[i]) || args[i] < 0 || args[i] >= table.d[i]) {
      throw new Error("Animation conditions out of range");
    }
    offset = offset * table.d[i] + args[i];
  }
  if ("o" in table) return assetPath(table.o + offset);
  let data: string;
  if ("q" in table) {
    data = table.r[entry(table.q, Math.floor(offset / table.s), table.w)];
    offset %= table.s;
  } else {
    data = table.v;
  }
  const asset = entry(data, offset, table.b);
  if (asset === (1 << table.b) - 1) throw new Error("No packaged animation for these conditions");
  return assetPath(asset);
}

function assetPath(asset: number): Asset {
  const bank = Math.floor(asset / SECTIONS_PER_BANK);
  const path = `${version.prefix}${hex(Math.floor(bank / BANKS_PER_DIRECTORY), 2)}/${hex(bank, 3)}.anim`;
  if (path.length > MAX_PATH) throw new Error("Animation path exceeds the firmware limit");
  return { path, section: sectionName(asset % SECTIONS_PER_BANK) };
}

/** Index of the entry in `values` closest to `value`. */
export function nearest(values: number[], value: number): number {
  let best = 0;
  for (let i = 1; i < values.length; i++) {
    if (Math.abs(values[i] - value) < Math.abs(values[best] - value)) best = i;
  }
  return best;
}
