// SPDX-License-Identifier: GPL-2.0-or-later
// The catalog lookup: from a combination of conditions to an asset number,
// and from the number to a bank file and a section within it. The tables are
// decoded here a second time, whole and with Node's own base64, to check the
// bounded decoding the app uses to stay within its heap.
import assert from "node:assert/strict";
import test from "node:test";
import index from "../../shared/data/catalog-index.json" with { type: "json" };
import version from "../../shared/data/catalog-version.json" with { type: "json" };
import {
  assetAt,
  DETAIL_BANKS,
  nearest,
  packagedAsset,
  sectionName,
  SECTIONS_PER_BANK,
} from "../../shared/scene/catalog.ts";

/** A table as stored: flat in `v`, rows `r` of `s` entries picked by `q`, or a block from `o`. */
interface Table {
  d: number[];
  b: number;
  o?: number;
  w?: number;
  v?: string;
  r?: string[];
  s?: number;
  q?: string;
}
const TABLES = index as unknown as Record<string, Table>;
const BANKS_PER_DIRECTORY = 128;
/** The entry that marks a combination the art pipeline never rendered. */
const MISSING = 0xffff;

const words = (base64: string, width: number, count: number) => {
  const bits = [...Buffer.from(base64, "base64")].map((byte) => byte.toString(2).padStart(8, "0")).join("");
  return Array.from({ length: count }, (_, i) => parseInt(bits.slice(i * width, (i + 1) * width), 2));
};

/** Every asset number of a table, in the order of its combinations. */
function assetNumbers(table: Table): number[] {
  const count = table.d.reduce((a, b) => a * b, 1);
  if (table.o !== undefined) return Array.from({ length: count }, (_, i) => table.o! + i);
  const rows = table.r?.map((row) => words(row, table.b, table.s!));
  const values = table.q
    ? words(table.q, table.w!, count / table.s!).flatMap((row) => rows![row])
    : words(table.v!, table.b, count);
  return values.map((value) => (value === (1 << table.b) - 1 ? MISSING : value));
}

/** Every combination of indices a table with these dimensions has, most significant first. */
function* combinations(dimensions: number[]): Generator<number[]> {
  const args = dimensions.map(() => 0);
  for (;;) {
    yield [...args];
    let axis = dimensions.length - 1;
    while (axis >= 0 && ++args[axis] === dimensions[axis]) args[axis--] = 0;
    if (axis < 0) return;
  }
}

/** The first combination in any table that holds asset number `wanted`. */
function combinationFor(wanted: number): { kind: string; args: number[] } {
  for (const [kind, table] of Object.entries(TABLES)) {
    const at = assetNumbers(table).indexOf(wanted);
    if (at >= 0) return { kind, args: [...combinations(table.d)][at] };
  }
  throw new Error(`No table holds asset ${wanted}`);
}

test("a section is named by two lowercase hex digits", () => {
  const cases: [number, string][] = [
    [0, "00"],
    [9, "09"],
    [10, "0a"],
    [16, "10"],
    [SECTIONS_PER_BANK - 1, "3f"],
    [255, "ff"],
  ];
  for (const [slot, name] of cases) assert.equal(sectionName(slot), name);
});

test("nearest picks the closest step, and the earlier one on a tie", () => {
  const steps = [0, 0.2, 0.45, 0.8, 1];
  const cases: [number, number][] = [
    [-5, 0],
    [0, 0],
    [0.09, 0],
    [0.1, 0],
    [0.11, 1],
    [0.33, 2],
    [0.7, 3],
    [0.95, 4],
    [7, 4],
  ];
  for (const [value, expected] of cases) assert.equal(nearest(steps, value), expected, String(value));
  assert.equal(nearest([3], 100), 0);
});

test("asset numbers fill banks of 64 sections, and banks fill directories of 128", () => {
  const prefix = version.prefix;
  const cases: [number, string, string][] = [
    [0, "00/000.anim", "00"],
    [SECTIONS_PER_BANK - 1, "00/000.anim", "3f"],
    [SECTIONS_PER_BANK, "00/001.anim", "00"],
    [SECTIONS_PER_BANK * 10 + 11, "00/00a.anim", "0b"],
    [SECTIONS_PER_BANK * BANKS_PER_DIRECTORY - 1, "00/07f.anim", "3f"],
    [SECTIONS_PER_BANK * BANKS_PER_DIRECTORY, "01/080.anim", "00"],
    [SECTIONS_PER_BANK * BANKS_PER_DIRECTORY * 2, "02/100.anim", "00"],
  ];
  for (const [asset, file, section] of cases) {
    const { kind, args } = combinationFor(asset);
    assert.deepEqual(packagedAsset(kind, args), { path: prefix + file, section }, `asset ${asset}`);
  }
});

test("every combination of every table resolves to the bank and section its asset number names", () => {
  // The firmware accepts a path of at most 64 characters.
  const shape = /^appmeta\/scenes\/s[0-9a-f]{16}\/([0-9a-f]{2})\/([0-9a-f]{3})\.anim$/;
  let checked = 0;
  for (const [kind, table] of Object.entries(TABLES)) {
    const numbers = assetNumbers(table);
    const size = table.d.reduce((total, dimension) => total * dimension, 1);
    assert.equal(numbers.length, size, `${kind} has an entry for each combination`);
    let at = 0;
    for (const args of combinations(table.d)) {
      const asset = numbers[at++];
      if (asset === MISSING) {
        assert.throws(() => packagedAsset(kind, args), /No packaged animation/, `${kind} ${args}`);
        continue;
      }
      const found = packagedAsset(kind, args);
      const [, directory, file] = shape.exec(found.path) ?? [];
      const bank = parseInt(file, 16);
      assert.equal(bank * SECTIONS_PER_BANK + parseInt(found.section, 16), asset, `${kind} ${args}`);
      assert.equal(parseInt(directory, 16), Math.floor(bank / BANKS_PER_DIRECTORY), found.path);
      assert.ok(found.path.length <= 64, found.path);
      checked++;
    }
  }
  assert.ok(checked > 50_000, `${checked} combinations`);
});

test("a lookup outside a table's dimensions is refused instead of reading a neighbouring entry", () => {
  // Rain is indexed by style, light, tier and slant.
  const dimensions = TABLES.r.d;
  const valid = dimensions.map(() => 0);
  assert.doesNotThrow(() => packagedAsset("r", valid));
  for (let axis = 0; axis < dimensions.length; axis++) {
    for (const bad of [-1, dimensions[axis], 0.5, NaN]) {
      const args = valid.map((value, i) => (i === axis ? bad : value));
      assert.throws(() => packagedAsset("r", args), /out of range/, `axis ${axis} = ${bad}`);
    }
  }
  assert.throws(() => packagedAsset("r", valid.slice(1)), /out of range/, "an index is missing");
});

test("an unknown kind of animation is refused", () => {
  assert.throws(() => packagedAsset("no-such-layer", [0]), /Unknown animation kind/);
});

test("detail banks are addressed by name, each with its own file", () => {
  const paths = Object.values(DETAIL_BANKS).map((asset) => asset.path);
  assert.ok(paths.length >= 10);
  assert.equal(new Set(paths).size, paths.length);
  for (const path of paths) {
    assert.match(path, /^appmeta\/details\/[a-z][0-9a-f]{16}\.anim$/);
    assert.ok(path.length <= 64, path);
  }
});

// --- Blocks: light layers are found by calculation, not by lookup ---

test("a block finds each entry by its position in index order", () => {
  // Entry [1, 2] of a 2×3 block starting at asset 128 is asset 133: bank 2, section 05.
  assert.deepEqual(assetAt({ d: [2, 3], o: 128 }, [1, 2]), {
    path: `${version.prefix}00/002.anim`,
    section: "05",
  });
  assert.deepEqual(assetAt({ d: [2, 3], o: 128 }, [0, 0]), { path: `${version.prefix}00/002.anim`, section: "00" });
});

test("a block refuses conditions outside its dimensions", () => {
  assert.throws(() => assetAt({ d: [2, 3], o: 128 }, [2, 0]), /out of range/);
  assert.throws(() => assetAt({ d: [2, 3], o: 128 }, [0]), /out of range/);
});

test("every block in the catalog stays within the 16-bit asset ids", () => {
  for (const [name, table] of Object.entries(index as Record<string, { d: number[]; o?: number }>)) {
    if (table.o === undefined) continue;
    const last = table.o + table.d.reduce((a, b) => a * b, 1) - 1;
    assert.ok(last < MISSING, name);
  }
});
