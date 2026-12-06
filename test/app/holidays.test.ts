// SPDX-License-Identifier: GPL-2.0-or-later
// The Holidays page of Settings: when Christmas and Halloween decorations
// show. Its choices are drafts like the rest of Settings, saved with Start.
import assert from "node:assert/strict";
import test from "node:test";
import type { TestContext } from "node:test";
import { appHarness } from "../helpers/app.ts";
import type { AppHarness } from "../helpers/app.ts";
import { toSetting } from "../helpers/onboarding.ts";

/** From the live scene, opens Settings and its Holidays page. */
async function openHolidays(h: AppHarness) {
  await h.press("ok");
  await h.turn(toSetting("holidays"));
  await h.press("ok");
}

/** The running app with the Holidays page open. */
async function launchHolidays(t: TestContext) {
  const h = appHarness(t);
  await h.start();
  await openHolidays(h);
  return h;
}

/**
 * On the Holidays page: Christmas from 20 December and Halloween from 1
 * October, with Halloween still being edited.
 */
async function draftBothHolidays(h: AppHarness) {
  await h.press("ok");
  await h.turn();
  await h.press("ok");
  await h.turn();
  await h.press("ok");
  await h.turn();
}

/**
 * From the live scene: pink text in Settings, then both holidays drafted, with
 * Halloween still being edited.
 */
async function draftEverywhere(h: AppHarness) {
  await h.press("ok");
  await h.turn();
  await h.press("ok");
  await h.turn();
  await h.press("ok"); // pink text, not saved
  await h.turn();
  await h.press("ok"); // the Holidays page
  await draftBothHolidays(h);
}

test("the Holidays page lists Christmas, then Halloween", async (t) => {
  const h = await launchHolidays(t);
  assert.ok(h.texts("front").includes("1/2 CHRISTMAS"));
  assert.ok(h.texts("back").includes("> Christmas"));
  assert.ok(h.texts("back").includes("Halloween"));
});

test("the Holidays page wraps round in both directions", async (t) => {
  const h = await launchHolidays(t);
  await h.turn(-1);
  assert.ok(h.texts("front").includes("2/2 HALLOWEEN"), "back past the first holiday to the last");
  assert.ok(h.texts("back").includes("> Halloween"));
  await h.turn();
  assert.ok(h.texts("front").includes("1/2 CHRISTMAS"), "on past the last to the first");
});

test("Back from the Holidays page returns to its item in Settings", async (t) => {
  const h = await launchHolidays(t);
  assert.ok(h.texts("back").includes("Back: settings"), "the rear display says where Back goes");
  await h.press("back");
  assert.ok(h.texts("front").includes("3/9 HOLIDAYS"));
});

test("Back while editing a holiday undoes that holiday alone", async (t) => {
  const h = appHarness(t);
  await h.start();
  await draftEverywhere(h);
  assert.ok(h.texts("front").includes("Oct 1 - Nov 2"), "the draft being edited");
  await h.press("back");
  assert.ok(h.texts("front").includes("Oct 28 - Nov 2"));
  await h.turn();
  assert.ok(h.texts("front").includes("Dec 20 - Jan 1"), "the Christmas draft is kept");
});

test("leaving the Holidays page keeps the drafts made on it and before it", async (t) => {
  const h = appHarness(t);
  await h.start();
  await draftEverywhere(h);
  await h.press("back"); // undo the Halloween edit
  await h.press("back"); // leave the page
  await h.turn(-1);
  assert.ok(h.texts("front").includes("Pink"), "the colour chosen before");
  await h.turn();
  await h.press("ok");
  assert.ok(h.texts("front").includes("Dec 20 - Jan 1"), "the Christmas window chosen on the page");
});

test("closing Settings without saving drops the holiday drafts", async (t) => {
  const h = appHarness(t);
  await h.start();
  await draftEverywhere(h);
  await h.press("back"); // undo the Halloween edit
  await h.press("back"); // leave the page
  await h.press("back"); // close Settings
  assert.deepEqual(h.writes, []);
  assert.deepEqual(h.scenes.at(-1)!.settings!.clockInk, [255, 130, 0]);
  assert.equal(h.scenes.at(-1)!.settings!.christmasWindow, "dec24-26");
  await openHolidays(h);
  assert.ok(h.texts("front").includes("Dec 24 - 26"));
});

/**
 * The running app after a failed attempt to save both holidays, made while
 * Halloween was still being edited.
 */
async function failedHolidaySave(t: TestContext) {
  const h = await launchHolidays(t);
  await draftBothHolidays(h);
  h.failSave();
  await h.press("start");
  return h;
}

test("a failed save on the Holidays page says so", async (t) => {
  const h = await failedHolidaySave(t);
  assert.ok(h.texts("front").includes("NOT SAVED"));
  assert.deepEqual(h.writes, []);
});

test("a failed save on the Holidays page keeps the draft on screen, to be saved again", async (t) => {
  const h = await failedHolidaySave(t);
  assert.ok(h.texts("front").includes("Oct 1 - Nov 2"));
});

test("saving again after a failure writes both holidays at once", async (t) => {
  const h = await failedHolidaySave(t);
  const place = h.saved.get("location-v1");
  h.failSave(false);
  await h.press("start");
  assert.deepEqual(h.writes, ["display-v1"]);
  const saved = JSON.parse(h.saved.get("display-v1")!);
  assert.deepEqual(saved, { units: "f", ink: "orange", christmas: "dec20-jan1", halloween: "oct1-nov2" });
  assert.equal(h.scenes.at(-1)!.settings!.christmasWindow, saved.christmas);
  assert.equal(h.scenes.at(-1)!.settings!.halloweenWindow, saved.halloween);
  assert.equal(h.saved.get("location-v1"), place, "the place is not written");
});

/** The running app, relaunched after saving both holidays, with the Holidays page open again. */
async function relaunchedOnHolidays(t: TestContext) {
  const h = await launchHolidays(t);
  await draftBothHolidays(h);
  await h.press("start");
  await h.press("back");
  await h.advance(0);
  await h.start();
  await openHolidays(h);
  return h;
}

test("saved holidays are read back after a relaunch", async (t) => {
  const h = await relaunchedOnHolidays(t);
  assert.ok(h.texts("front").includes("Dec 20 - Jan 1"));
  await h.turn();
  assert.ok(h.texts("front").includes("Oct 1 - Nov 2"));
});

test("saving unchanged holidays writes nothing", async (t) => {
  const h = await relaunchedOnHolidays(t);
  await h.press("start");
  assert.deepEqual(h.writes, ["display-v1"], "only the first save wrote");
});

test("Settings saved from the Holidays page opens again at the top of the main menu", async (t) => {
  const h = await relaunchedOnHolidays(t);
  await h.press("start");
  await h.press("ok");
  assert.ok(h.texts("front").includes("1/9 UNITS"));
});
