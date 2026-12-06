// SPDX-License-Identifier: GPL-2.0-or-later
// A user facing the front must discover the handoff to search, save and retry.
import assert from "node:assert/strict";
import test from "node:test";
import { appHarness, deferred } from "../helpers/app.ts";
import type { AppHarness } from "../helpers/app.ts";
import { openLocationSearch, typeQuery, toSetting, LONDON } from "../helpers/onboarding.ts";

function frontCue(h: AppHarness, section: string): void {
  const cues = h.onBar("hint-gesture").filter((element) => element.display === "front");
  assert.equal(cues.length, 1, "the action must be visible without looking behind the Bar");
  assert.equal(cues[0].section, section);
  assert.equal(cues[0].path, `appmeta/ui/${section === "start" ? "buttons" : "gestures"}.anim`);
}

test("country entry hands off to Play/Pause at two characters and back to the wheel below it", async (t) => {
  const h = appHarness(t, { setup: true });
  await h.start();
  await h.press("ok");
  await h.press("ok");
  frontCue(h, "both");
  await h.press("ok");
  frontCue(h, "both");
  const selected = h.onBar("character-2")[0];
  await h.press("ok");
  assert.ok(h.texts("front").includes("AA"));
  frontCue(h, "start");
  assert.equal(h.onBar("character-2")[0].x, selected.x, "the picker cannot jump when the cue changes");
  await h.turn();
  await h.press("ok");
  assert.ok(h.texts("front").includes("AAB"), "more typing stays available");
  frontCue(h, "start");
  await h.press("back");
  frontCue(h, "start");
  await h.press("back");
  assert.ok(h.texts("front").includes("A"));
  frontCue(h, "both");
});

for (const [query, cue] of [
  ["A ", "both"],
  [" A", "both"],
  ["  ", "both"],
  [" LO ", "start"],
  ["60601", "start"],
]) {
  test(`the front search action respects the trimmed minimum for ${JSON.stringify(query)}`, async (t) => {
    const h = appHarness(t);
    await h.start();
    await openLocationSearch(h, "US");
    await typeQuery(h, query);
    frontCue(h, cue);
  });
}

test("the front search cue returns after cancel and failure, and Start reaches the matches", async (t) => {
  const h = appHarness(t);
  await h.start();
  await openLocationSearch(h, "GB");
  await typeQuery(h, "LO");
  frontCue(h, "start");
  const response = deferred<Response>();
  h.fetch.mock.mockImplementation(() => response.promise);
  await h.press("start");
  assert.ok(h.texts("front").includes("FINDING..."));
  assert.equal(h.onBar("hint-gesture").length, 0);
  await h.press("back");
  frontCue(h, "start");
  response.resolve(Response.json({ results: [] }));
  await h.advance(6000);
  h.fetch.mock.mockImplementation(async () => Response.json({ results: [] }));
  await h.press("start");
  assert.ok(h.texts("front").includes("NO MATCHES"));
  frontCue(h, "start");
  await h.advance(6000);
  h.fetch.mock.mockImplementation(async () => Response.json({ results: [LONDON] }));
  await h.press("start");
  assert.ok(h.texts("front").includes("1/1 MATCH"));
  frontCue(h, "press");
});

for (const holiday of [false, true]) {
  test(`finishing a ${holiday ? "holiday" : "main"} edit advertises saving on the front`, async (t) => {
    const h = appHarness(t);
    await h.start();
    await h.press("ok");
    if (holiday) {
      await h.turn(toSetting("holidays"));
      await h.press("ok");
    }
    frontCue(h, "both");
    await h.press("ok");
    await h.turn();
    frontCue(h, "both");
    await h.press("ok");
    frontCue(h, "start");
    await h.turn();
    frontCue(h, "start");
    assert.deepEqual(h.writes, []);
    h.failSave();
    await h.press("start");
    assert.ok(h.texts("front").includes("NOT SAVED"));
    frontCue(h, "start");
    h.failSave(false);
    await h.press("start");
    assert.deepEqual(h.writes, ["display-v1"]);
    assert.equal(h.onBar("hint-gesture").length, 0);
  });
}
