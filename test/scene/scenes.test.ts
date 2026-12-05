// SPDX-License-Identifier: GPL-2.0-or-later
// The five scenes: the order Start steps through them in, the name each is
// shown by, and the scene read back from storage.
import assert from "node:assert/strict";
import test from "node:test";
import { nextScene, SCENE_LABELS, SCENES, storedScene } from "../../shared/scene/scenes.ts";

test("there are five scenes: House, Forest, Skyline, Grove and Lakefront, in that order", () => {
  assert.deepEqual(SCENES, ["house", "forest", "skyline", "grove", "lakefront"]);
});

test("Start steps through every scene in order and wraps back to the first", () => {
  let scene = SCENES[0];
  const visited = SCENES.map(() => (scene = nextScene(scene)));
  assert.deepEqual(visited, [...SCENES.slice(1), SCENES[0]]);
});

test("every scene has a name to show", () => {
  for (const scene of SCENES) assert.match(SCENE_LABELS[scene], /^[A-Z][a-z]+$/, scene);
});

test("a saved scene is restored", () => {
  for (const scene of SCENES) assert.equal(storedScene(scene), scene);
});

test("anything saved that is not a scene falls back to House", () => {
  for (const value of [null, "backroads", "unknown", "House"]) {
    assert.equal(storedScene(value), "house", String(value));
  }
});
