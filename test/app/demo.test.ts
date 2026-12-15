// SPDX-License-Identifier: GPL-2.0-or-later
// The scene demo through the whole app: opened from Settings, browsed with the
// wheel, and left again.
import assert from "node:assert/strict";
import test from "node:test";
import type { TestContext } from "node:test";
import { DEMO_PRESETS } from "../../shared/scene/demo.ts";
import { MAIN_SETTINGS } from "../../shared/app/settings-menu.ts";
import { DEMO_IDLE_MS } from "../../shared/app/demo-flow.ts";
import { SCRUB_REST_MS } from "../../shared/app/scene-flow.ts";
import { appHarness } from "../helpers/app.ts";
import type { AppHarness, AppHarnessOptions } from "../helpers/app.ts";

/** Where the scene demo sits in Settings, counted back from the top. */
const DEMO = MAIN_SETTINGS.findIndex((item) => item.action === "demo") - MAIN_SETTINGS.length;
/** The Settings line for the scene demo, as the front display shows it. */
const DEMO_LINE = `${MAIN_SETTINGS.length + DEMO + 1}/${MAIN_SETTINGS.length} SCENE DEMO`;
/** How many detents from the first preset to the thunderstorm. */
const TO_STORM = DEMO_PRESETS.findIndex((preset) => preset.title === "STORM");
/**
 * A new scene's name covers the front display for this long, in the scene demo as
 * on the live scene.
 */
const SCENE_NAME_MS = 400;

/** From the live scene, opens Settings and the scene demo on its first preset. */
async function openDemo(h: AppHarness) {
  await h.press("ok");
  await h.turn(DEMO);
  await h.press("ok");
}

/** The running app in the scene demo. */
async function launchDemo(t: TestContext, options: AppHarnessOptions = {}) {
  const h = appHarness(t, options);
  await h.start();
  await openDemo(h);
  return h;
}

/**
 * Browses to the thunderstorm, and from there to the last preset; then changes
 * the scene with Start.
 */
async function browse(h: AppHarness) {
  await h.turn(TO_STORM);
  await h.advance(SCRUB_REST_MS);
  await h.turn(-TO_STORM - 1);
  await h.press("start");
  await h.advance(SCENE_NAME_MS + SCRUB_REST_MS);
}

test("the scene demo has its own row in Settings", async (t) => {
  const h = appHarness(t);
  await h.start();
  await h.press("ok");
  await h.turn(DEMO);
  assert.ok(h.texts("front").includes(DEMO_LINE));
});

test("the scene demo opens on its first preset, named on both displays", async (t) => {
  const h = await launchDemo(t);
  assert.ok(h.texts("back").includes("SCENE DEMO 1/" + DEMO_PRESETS.length));
  assert.ok(h.texts("front").includes("SUNNY DAY"), "named on the front while it loads");
});

test("the scene demo shows its preset as a frozen preview", async (t) => {
  const h = await launchDemo(t);
  await h.advance(SCRUB_REST_MS);
  assert.equal(h.scenes.at(-1)!.preview, true, "the clock is frozen and tinted like a forecast preview");
  assert.equal(h.scenes.at(-1)!.weather.thunder, false, "a sunny day");
});

test("turning the wheel in the scene demo names the next preset at once", async (t) => {
  const h = await launchDemo(t);
  await h.turn(TO_STORM);
  assert.ok(h.texts("front").includes("STORM"));
});

test("the preset the wheel rests on is shown", async (t) => {
  const h = await launchDemo(t);
  await h.turn(TO_STORM);
  await h.advance(SCRUB_REST_MS);
  assert.equal(h.scenes.at(-1)!.weather.thunder, true);
});

test("the preset on show is described on the rear display", async (t) => {
  const h = await launchDemo(t);
  await h.turn(TO_STORM);
  await h.advance(SCRUB_REST_MS);
  assert.ok(h.texts("back").includes("Thunderstorm at dusk"));
});

test("the demo presets wrap round", async (t) => {
  const h = await launchDemo(t);
  await h.turn(-1);
  assert.ok(h.texts("front").includes(DEMO_PRESETS.at(-1)!.title));
});

test("Start in the scene demo changes the scene", async (t) => {
  const h = await launchDemo(t);
  await h.press("start");
  assert.ok(h.texts("front").includes("FOREST"));
  await h.advance(SCENE_NAME_MS + SCRUB_REST_MS);
  assert.equal(h.scenes.at(-1)!.scene, "forest");
});

test("browsing the scene demo writes nothing", async (t) => {
  const h = await launchDemo(t);
  await browse(h);
  assert.deepEqual(h.writes, []);
});

test("Back leaves the scene demo for Settings", async (t) => {
  const h = await launchDemo(t);
  await browse(h);
  await h.press("back");
  assert.ok(h.texts("front").includes(DEMO_LINE));
});

test("a scene chosen in the scene demo is saved, once, on the way out", async (t) => {
  const h = await launchDemo(t);
  await browse(h);
  await h.press("back");
  assert.deepEqual(h.writes, ["scene-v1"]);
});

test("leaving the scene demo without changing the scene writes nothing", async (t) => {
  const h = await launchDemo(t);
  await h.turn(3);
  await h.press("back");
  assert.ok(h.texts("front").includes(DEMO_LINE));
  assert.deepEqual(h.writes, []);
});

test("closing Settings after the scene demo resumes the live weather", async (t) => {
  const h = appHarness(t);
  await h.start();
  const live = h.scenes.length;
  await openDemo(h);
  await browse(h);
  await h.press("back");
  await h.press("back");
  await h.advance(0);
  assert.equal(h.scenes.at(-1)!.preview, false);
  assert.ok(h.scenes.length > live);
});

test("the scene demo asks for no forecast of its own", async (t) => {
  const h = appHarness(t);
  await h.start();
  const polls = h.fetchWeather.mock.callCount();
  await openDemo(h);
  await browse(h);
  await h.press("back");
  await h.press("back");
  await h.advance(0);
  assert.equal(h.fetchWeather.mock.callCount(), polls);
});

test("the scene demo left alone returns to Settings by itself", async (t) => {
  const h = await launchDemo(t);
  await h.advance(DEMO_IDLE_MS + 1000);
  assert.ok(h.texts("front").includes(DEMO_LINE));
});

// What the real scene engine puts on the bar.

test("a thunderstorm in the scene demo puts rain and lightning on the bar", async (t) => {
  const h = await launchDemo(t, { realEngine: true });
  await h.turn(TO_STORM);
  await h.advance(8000);
  const ids = new Set(h.draws.flatMap((draw) => draw.elements.map((element) => element.id)));
  assert.ok(ids.has("layer-rain"), [...ids].join(" "));
  assert.ok(ids.has("layer-lightning"), [...ids].join(" "));
});

test("leaving the scene demo puts the fair live scene back on the bar", async (t) => {
  const h = await launchDemo(t, { realEngine: true });
  await h.turn(TO_STORM);
  await h.advance(8000);
  await h.press("back");
  await h.press("back");
  await h.advance(3000);
  const showing = [...h.visible.keys()].filter((id) => id.startsWith("layer-"));
  assert.ok(showing.includes("layer-yard"), showing.join(" "));
  assert.ok(!showing.includes("layer-rain"), "no rain: " + showing.join(" "));
  assert.ok(!showing.includes("layer-lightning"), "no lightning: " + showing.join(" "));
});
