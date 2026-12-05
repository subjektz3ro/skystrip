// SPDX-License-Identifier: GPL-2.0-or-later
// The tree cache uses app-scoped storage and is erased by the same Reset.
import assert from "node:assert/strict";
import test from "node:test";
import { clearProfile, foliageStore } from "../../shared/app/storage.ts";
import { appHarness } from "../helpers/app.ts";

test("the persisted foliage record keeps bare zero and is erased by Reset", (t) => {
  const h = appHarness(t);
  assert.equal(foliageStore.load(), null);
  const saved = { key: "41.8827,-87.6233", day: 20780, stage: 0 as const };
  foliageStore.save(saved);
  assert.deepEqual(foliageStore.load(), saved);
  assert.equal(h.writes.length, 1);
  assert.ok(h.saved.has("location-v1"), "caching must preserve the saved profile");
  clearProfile();
  assert.equal(foliageStore.load(), null);
  assert.equal(h.saved.size, 0);
});

test("a corrupt tree cache is read as missing without rewriting storage", (t) => {
  const h = appHarness(t, { stored: [["foliage-v1", "{bad"]] });
  assert.equal(foliageStore.load(), null);
  assert.equal(h.writes.length, 0);
});
