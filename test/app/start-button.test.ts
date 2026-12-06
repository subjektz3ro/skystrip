// SPDX-License-Identifier: GPL-2.0-or-later
// Start on the live scene: one press moves to the next scene once the
// double-press window has passed, and a second press within it opens the
// report instead. Anything else that happens in the window cancels the first.
import assert from "node:assert/strict";
import test from "node:test";
import type { TestContext } from "node:test";
import { DOUBLE_PRESS_MS } from "../../shared/app/scene-flow.ts";
import { LEASE_MS } from "../../shared/display/channel.ts";
import { appHarness } from "../helpers/app.ts";

/** How long the new scene's name covers the front display before the scene is shown. */
const SCENE_NAME_MS = 400;

/** The running app on the House scene, after one press of Start. */
async function pressedStart(t: TestContext) {
  const h = appHarness(t);
  await h.start();
  await h.press("start");
  return h;
}

test("Start's key-down alone does nothing", async (t) => {
  const h = appHarness(t);
  await h.start();
  await h.press("start", "press");
  await h.advance(DOUBLE_PRESS_MS + SCENE_NAME_MS);
  assert.deepEqual(h.writes, []);
  assert.equal(h.scenes.at(-1)!.scene, "house");
});

test("one Start changes the scene only once the double-press window has passed", async (t) => {
  const h = await pressedStart(t);
  await h.advance(DOUBLE_PRESS_MS - 1);
  assert.deepEqual(h.writes, [], "a second press could still follow");
  await h.advance(1);
  await h.advance(SCENE_NAME_MS);
  assert.equal(h.scenes.at(-1)!.scene, "forest");
});

test("the next scene is named on the front display while it loads", async (t) => {
  const h = await pressedStart(t);
  await h.advance(DOUBLE_PRESS_MS);
  assert.ok(h.texts("front").includes("FOREST"));
});

test("the scene Start changes to is saved, once", async (t) => {
  const h = await pressedStart(t);
  await h.advance(DOUBLE_PRESS_MS);
  assert.deepEqual(h.writes, ["scene-v1"]);
  await h.advance(SCENE_NAME_MS);
  assert.deepEqual(h.writes, ["scene-v1"]);
});

test(`a second Start ${DOUBLE_PRESS_MS - 1} ms after the first opens the report instead`, async (t) => {
  const h = await pressedStart(t);
  await h.advance(DOUBLE_PRESS_MS - 1);
  await h.press("start");
  assert.ok(h.texts().includes("CURRENT WEATHER"));
  assert.deepEqual(h.writes, [], "the scene does not change");
});

for (const delta of [DOUBLE_PRESS_MS, DOUBLE_PRESS_MS + 1]) {
  test(`a second Start ${delta} ms after the first changes the scene again`, async (t) => {
    const h = await pressedStart(t);
    await h.advance(delta);
    await h.press("start");
    assert.equal(h.saved.get("scene-v1"), "forest");
    await h.advance(DOUBLE_PRESS_MS);
    assert.equal(h.saved.get("scene-v1"), "skyline");
  });
}

test("opening Settings cancels a scene change still waiting on the double-press window", async (t) => {
  const h = await pressedStart(t);
  await h.advance(DOUBLE_PRESS_MS - 1);
  await h.press("ok");
  await h.advance(2);
  assert.ok(h.texts().includes("SETTINGS 1/9"), "Settings is open");
  await h.press("back");
  await h.advance(LEASE_MS + 1000);
  assert.equal(h.saved.has("scene-v1"), false);
  assert.deepEqual(h.writes, []);
});

test("quitting cancels a scene change still waiting on the double-press window", async (t) => {
  const h = await pressedStart(t);
  await h.press("back");
  await h.advance(10_000);
  assert.equal(h.scenes.at(-1)!.scene, "house");
  assert.deepEqual(h.writes, []);
  assert.deepEqual(h.errors, []);
});
