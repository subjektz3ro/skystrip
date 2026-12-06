// SPDX-License-Identifier: GPL-2.0-or-later
// Which control hints the front display shows on each screen, through the
// whole app: a ring for the wheel, Play/Pause for the Start button.
import assert from "node:assert/strict";
import test from "node:test";
import type { TestContext } from "node:test";
import { appHarness, deferred } from "../helpers/app.ts";
import type { AppHarness } from "../helpers/app.ts";
import { LONDON, TALLINN, openLocationMethod, toSetting, typeQuery } from "../helpers/onboarding.ts";
import { MAIN_SETTINGS, SETUP_FIELDS, settingsItems } from "../../shared/app/settings-menu.ts";
import { ABOUT_PAGES } from "../../shared/app/about.ts";

/** First-run setup from the welcome card to the search screen with `letters` typed. */
async function setupSearch(t: TestContext, letters: number) {
  const h = appHarness(t, { setup: true });
  await h.start();
  await h.press("ok"); // the suggested country
  await h.press("ok"); // the search screen
  for (let letter = 0; letter < letters; letter++) await h.press("ok");
  return h;
}

/** Runs the search typed so far, which finds one place in the US. */
async function search(h: AppHarness) {
  h.fetch.mock.mockImplementation(
    async () => new Response(JSON.stringify({ results: [{ ...TALLINN, country_code: "US" }] })),
  );
  await h.press("start");
  await h.advance(0);
}

/** One native action cue, with Back remaining in its own corner. */
function gesture(h: AppHarness, section: string, back = true): void {
  const cues = h.onBar("hint-gesture");
  assert.equal(cues.length, 1);
  const bank = section === "start" || section === "twice" ? "buttons" : "gestures";
  assert.equal(cues[0].path, `appmeta/ui/${bank}.anim`);
  assert.equal(cues[0].section, section);
  assert.deepEqual(h.hints(), back ? ["hint-back-1"] : []);
}

function rearStart(h: AppHarness, visible = true): void {
  const cues = h.onBar("hint-start-rear");
  assert.equal(cues.length, visible ? 1 : 0);
  if (visible) {
    assert.equal(cues[0].path, "appmeta/ui/buttons.anim");
    assert.equal(cues[0].section, "start");
    assert.equal(cues[0].display, "back");
  }
}

test("first-run prompts distinguish choosing values from pressing to continue", async (t) => {
  const h = appHarness(t, { setup: true });
  await h.start();
  gesture(h, "press");
  await h.press("ok");
  gesture(h, "both");
  await h.press("ok");
  await h.press("ok");
  await h.press("ok");
  await search(h);
  gesture(h, "press");
  await h.press("ok");
  gesture(h, "press");
  for (let step = 0; step < 4; step++) {
    await h.press("ok");
    gesture(h, step < 3 ? "both" : "press");
  }
});

test("the front search cue switches to Start once two characters are typed", async (t) => {
  const h = await setupSearch(t, 0);
  gesture(h, "both");
  rearStart(h, false);
  await h.press("ok");
  rearStart(h, false);
  await h.press("ok");
  gesture(h, "start");
  rearStart(h);
});

test("the wheel alone completes setup once the search has run", async (t) => {
  const h = await setupSearch(t, 2);
  await search(h);
  for (let step = 0; step < 6; step++) await h.press("ok");
  assert.deepEqual(h.writes, ["display-v1", "location-v1"]);
});

test("the live scene shows no control hints", async (t) => {
  const h = appHarness(t);
  await h.start();
  assert.deepEqual(h.hints(), []);
  assert.deepEqual(h.onBar("hint-gesture"), []);
});

test("Settings keeps turn and press visible while browsing and editing", async (t) => {
  const h = appHarness(t);
  await h.start();
  await h.press("ok");
  gesture(h, "both");
  await h.press("ok");
  await h.turn();
  gesture(h, "both");
});

test("a finished edit hands off to the front Play/Pause save cue", async (t) => {
  const h = appHarness(t);
  await h.start();
  await h.press("ok");
  await h.press("ok");
  await h.turn();
  await h.press("ok");
  gesture(h, "start");
  rearStart(h);
  await h.turn();
  gesture(h, "start");
  rearStart(h);
});

test("saving returns to the live scene and reopening restores the menu controls", async (t) => {
  const h = appHarness(t);
  await h.start();
  await h.press("ok");
  await h.press("ok");
  await h.turn();
  await h.press("ok");
  await h.press("start");
  assert.deepEqual(h.writes, ["display-v1"]);
  await h.press("ok");
  gesture(h, "both");
});

test("Reset and its whole wizard advertise controls that perform the stated action", async (t) => {
  const h = appHarness(t);
  await h.start();
  await h.press("ok");
  await h.turn(toSetting("reset"));
  gesture(h, "both");
  await h.press("ok");
  gesture(h, "press");
  const question = h.texts("front");
  await h.turn();
  assert.deepEqual(h.texts("front"), question, "Reset has no turn action");
  assert.deepEqual(h.writes, []);
  await h.press("ok");
  assert.deepEqual(h.writes, ["clear"]);
  gesture(h, "both");
  const country = h.texts("front");
  await h.turn();
  assert.notDeepEqual(h.texts("front"), country);
  await h.turn(-1);
  await h.press("ok");
  gesture(h, "both");
  await typeQuery(h, "LO");
  assert.ok(h.texts("front").includes("LO"));
  gesture(h, "start");
  rearStart(h);
  h.fetch.mock.mockImplementation(async () =>
    Response.json({ results: [LONDON, TALLINN].map((place) => ({ ...place, country_code: "US" })) }),
  );
  await h.press("start");
  gesture(h, "both");
  assert.ok(h.texts("front").includes("1/2 MATCH"));
  await h.turn();
  assert.ok(h.texts("front").includes("2/2 MATCH"));
  await h.press("ok");
  gesture(h, "press");
  await h.press("ok");
  for (const field of SETUP_FIELDS) {
    gesture(h, "both");
    assert.ok(h.texts("front").includes(field.short));
    const before = h.texts("front");
    await h.turn();
    assert.notDeepEqual(h.texts("front"), before, "turn changes " + field.label);
    await h.press("ok");
  }
  gesture(h, "press");
  assert.deepEqual(h.writes, ["clear"], "the review still owns the save");
  await h.press("ok");
  gesture(h, "both", false);
  assert.deepEqual(h.writes, ["clear", "display-v1", "location-v1"]);
  await h.turn();
  assert.ok(h.texts("front").includes("No"));
  await h.press("ok");
  assert.equal(h.onBar("hint-gesture").length, 0);
});

test("search cues disappear during lookup and return after a failed query", async (t) => {
  const h = await setupSearch(t, 2);
  const reply = deferred<Response>();
  h.fetch.mock.mockImplementation(() => reply.promise);
  await h.press("start");
  assert.ok(h.texts("front").includes("FINDING..."));
  assert.equal(h.onBar("hint-gesture").length, 0);
  rearStart(h, false);
  assert.ok(h.texts("back").includes("Back: cancel search"));
  assert.ok(!h.texts("back").some((text) => /Press: add|Turn: character|Start: search/.test(text)));
  const pending = h.texts("front");
  await h.turn();
  await h.press("ok");
  await h.press("start");
  assert.deepEqual(h.texts("front"), pending, "editing is disabled until the search finishes");
  reply.resolve(Response.json({ results: [] }));
  await h.advance(0);
  gesture(h, "start");
  rearStart(h);
  assert.ok(h.texts("front").includes("NO MATCHES"));
  await h.press("back");
  rearStart(h, false);
});

test("every Settings row offers both wheel actions, including action submenus", async (t) => {
  const h = appHarness(t);
  await h.start();
  await h.press("ok");
  for (let row = 0; row < MAIN_SETTINGS.length; row++) {
    if (row) await h.turn();
    gesture(h, "both");
    rearStart(h);
    assert.ok(h.texts("front").some((line) => line.includes(MAIN_SETTINGS[row].short)));
  }
  assert.deepEqual(h.writes, []);
});

for (const page of [undefined, "holidays"] as const) {
  test(`${page || "main"} preferences keep their control animations through changes and undo`, async (t) => {
    const h = appHarness(t);
    await h.start();
    const items = settingsItems(page);
    for (let row = 0; row < items.length; row++) {
      if (!items[row].preference) continue;
      await h.press("ok");
      if (page) {
        await h.turn(toSetting("holidays"));
        await h.press("ok");
        gesture(h, "both");
      }
      await h.turn(row);
      await h.press("ok");
      gesture(h, "both");
      rearStart(h);
      const before = h.texts("front");
      const wheelId = h.onBar("hint-gesture")[0].id;
      const startId = h.onBar("hint-start-rear")[0].id;
      await h.turn();
      assert.notDeepEqual(h.texts("front"), before);
      gesture(h, "both");
      rearStart(h);
      assert.equal(h.onBar("hint-gesture")[0].id, wheelId, "turning cannot restart the wheel cue");
      assert.equal(h.onBar("hint-start-rear")[0].id, startId, "turning cannot restart the save cue");
      await h.press("back");
      gesture(h, "both");
      if (page) await h.press("back");
      await h.press("back");
      assert.deepEqual(h.writes, [], "Back undoes edits without writing");
    }
  });
}

test("all About pages show how to turn pages and press to return", async (t) => {
  const h = appHarness(t);
  await h.start();
  await h.press("ok");
  await h.turn(toSetting("about"));
  await h.press("ok");
  for (let page = 0; page < ABOUT_PAGES.length; page++) {
    if (page) await h.turn();
    gesture(h, "both");
    assert.ok(h.texts("front").some((line) => line.includes(ABOUT_PAGES[page].title)));
  }
  await h.press("ok");
  gesture(h, "both");
  rearStart(h);
});

test("every ZIP digit offers turn and next, then hides those cues during lookup", async (t) => {
  const h = appHarness(t);
  await h.start();
  await openLocationMethod(h, "zip");
  for (let digit = 0; digit < 5; digit++) {
    gesture(h, "both");
    rearStart(h);
    const before = h.onBar("digit-" + digit)[0].text;
    await h.turn();
    assert.notEqual(h.onBar("digit-" + digit)[0].text, before);
    if (digit < 4) await h.press("ok");
  }
  const reply = deferred<Response>();
  h.fetch.mock.mockImplementation(() => reply.promise);
  await h.press("ok");
  assert.ok(h.texts("front").includes("FINDING..."));
  assert.equal(h.onBar("hint-gesture").length, 0);
  rearStart(h, false);
  assert.ok(h.texts("back").includes("Back: cancel lookup"));
  assert.ok(!h.texts("back").some((text) => /Turn wheel|Press wheel|Start:/.test(text)));
  const pending = h.texts("front");
  await h.turn();
  await h.press("ok");
  await h.press("start");
  assert.deepEqual(h.texts("front"), pending, "editing is disabled until the lookup finishes");
  await h.press("back");
  gesture(h, "both");
  reply.resolve(Response.json({ features: [] }));
  await h.advance(0);
});

test("automatic-location failure advertises a working Play/Pause retry", async (t) => {
  const h = appHarness(t);
  await h.start();
  h.fetch.mock.mockImplementation(async () => new Response("", { status: 503 }));
  await openLocationMethod(h, "auto");
  gesture(h, "start");
  const before = h.fetch.mock.callCount();
  await h.press("start");
  assert.ok(h.fetch.mock.callCount() > before);
  await h.press("ok");
  gesture(h, "both");
});

test("a failed Settings save keeps editing, retry and undo controls available", async (t) => {
  const h = appHarness(t);
  await h.start();
  await h.press("ok");
  await h.press("ok");
  await h.turn();
  h.failSave();
  await h.press("start");
  gesture(h, "start");
  rearStart(h);
  assert.ok(h.texts("front").includes("NOT SAVED"));
  assert.deepEqual(h.writes, []);
  h.failSave(false);
  await h.press("start");
  assert.deepEqual(h.writes, ["display-v1"]);
});
