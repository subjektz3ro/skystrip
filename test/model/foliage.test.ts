// SPDX-License-Identifier: GPL-2.0-or-later
// A deciduous year, reconstructed from weather rather than a fragile saved flag.
import assert from "node:assert/strict";
import test from "node:test";
import {
  foliageHistory,
  initialFoliage,
  BARE,
  LEAF,
  AUTUMN_LEAF,
  BUDS,
  YOUNG_LEAF,
  THIN_LEAF,
} from "../../shared/model/foliage.ts";
import { DAY } from "../../shared/util/time.ts";

const day = (date: string) => Date.parse(date + "T00:00:00Z") / DAY;
const repeat = (count: number, mean: number) => Array<number>(count).fill(mean);

test("sustained autumn cooling turns, thins and finally bares the trees", () => {
  const start = day("2026-07-01");
  const summer = repeat(62, 25);
  assert.equal(
    foliageHistory(start, [...summer, ...repeat(1, -1)], 42),
    LEAF,
    "one freezing day does not strip a tree",
  );
  assert.equal(foliageHistory(start, [...summer, ...repeat(10, 12)], 42), AUTUMN_LEAF);
  assert.equal(foliageHistory(start, [...summer, ...repeat(10, 12), ...repeat(6, 0)], 42), THIN_LEAF);
  assert.equal(foliageHistory(start, [...summer, ...repeat(10, 12), ...repeat(12, 0)], 42), BARE);
});

test("warm spells cannot undo autumn colour, thinning or bare winter branches", () => {
  const start = day("2026-07-01");
  const summer = repeat(62, 25);
  for (const [coldDays, expected] of [
    [0, AUTUMN_LEAF],
    [6, THIN_LEAF],
    [12, BARE],
  ] as const) {
    const cold = [...summer, ...repeat(10, 12), ...repeat(coldDays, 0)];
    assert.equal(foliageHistory(start, [...cold, ...repeat(90, 24)], 42), expected);
  }
  const before = [...summer, ...repeat(10, 12), ...repeat(12, 0), ...repeat(50, 10)];
  assert.equal(foliageHistory(start, before, 42), BARE, "a 50 F winter stays bare");
});

test("spring passes through buds and young leaves; a late freeze pauses growth", () => {
  const start = day("2026-01-01");
  const winter = repeat(day("2026-03-01") - start, 0);
  assert.equal(foliageHistory(start, [...winter, ...repeat(3, 10)], 42), BARE);
  assert.equal(foliageHistory(start, [...winter, ...repeat(4, 10)], 42), BUDS);
  assert.equal(foliageHistory(start, [...winter, ...repeat(4, 10), ...repeat(8, -5)], 42), BUDS);
  assert.equal(foliageHistory(start, [...winter, ...repeat(12, 10)], 42), YOUNG_LEAF);
  assert.equal(foliageHistory(start, [...winter, ...repeat(24, 10)], 42), LEAF);
  assert.equal(foliageHistory(start, [...winter, ...repeat(24, 10), ...repeat(15, 0)], 42), LEAF);
});

test("the south loses leaves in local autumn and regrows in local spring", () => {
  const start = day("2026-01-01");
  const summer = repeat(59, 25);
  assert.equal(foliageHistory(start, [...summer, ...repeat(30, 0)], -41), BARE);
  assert.equal(foliageHistory(start, summer, -41), LEAF, "January is the southern growing season");
  const cold = repeat(day("2026-09-01") - start, 0);
  assert.equal(foliageHistory(start, [...cold, ...repeat(4, 10)], -41), BUDS);
  assert.equal(foliageHistory(start, [...cold, ...repeat(24, 10)], -41), LEAF);
});

test("warm climates keep leaves and tropical artwork stays evergreen", () => {
  assert.equal(foliageHistory(day("2025-12-01"), repeat(400, 23), 25), LEAF);
  for (const latitude of [-23.43, 0, 23.43]) {
    assert.equal(foliageHistory(day("2025-12-01"), repeat(400, 0), latitude), LEAF);
  }
});

test("a rolling year of weather reconstructs the same winter stage after a restart or reset", () => {
  const last = day("2027-01-16");
  const temperatures = (at: number) => (new Date(at * DAY).getUTCMonth() >= 8 ? 0 : 20);
  for (const length of [400, 401, 420]) {
    const first = last - length;
    assert.equal(
      foliageHistory(
        first,
        Array.from({ length }, (_, i) => temperatures(first + i)),
        42,
      ),
      BARE,
    );
  }
  assert.equal(foliageHistory(day("2023-02-01"), repeat(400, 0), 42), BARE, "leap years cannot unlock leaves");
});

test("a first launch without history has a conservative calendar and climate fallback", () => {
  const stage = (month: number, latitude = 42, mean?: number) =>
    initialFoliage(new Date(Date.UTC(2026, month - 1, 15)), latitude, mean);
  assert.equal(stage(1), BARE);
  assert.equal(stage(10), AUTUMN_LEAF);
  assert.equal(stage(3), BUDS);
  assert.equal(stage(4), YOUNG_LEAF);
  assert.equal(stage(5), LEAF);
  assert.equal(stage(9, -41), BUDS);
  assert.equal(stage(1, 25, 22), LEAF);
  assert.equal(stage(1, 0, 0), LEAF);
});

test("a polar summer too cold to regrow cannot be forgotten during a later winter warm spell", () => {
  const today = day("2027-02-15");
  for (const length of [400, 420, 450]) {
    const first = today - length;
    const means = Array.from({ length }, (_, i) => (first + i >= day("2026-12-01") ? 20 : 0));
    assert.equal(foliageHistory(first, means, 65), BARE);
  }
});
