// SPDX-License-Identifier: GPL-2.0-or-later
// The tutorial: offered at the end of first-run setup and from Settings, it shows
// guarded practice mode while real weather loads independently.
import assert from "node:assert/strict";
import test from "node:test";
import type { TestContext } from "node:test";
import { DOUBLE_PRESS_MS } from "../../shared/app/scene-flow.ts";
import { MINUTE } from "../../shared/util/time.ts";
import { RENEW_MS } from "../../shared/display/channel.ts";

import type { LiveWeather } from "../../shared/weather/client.ts";
import { ALERT_NOW, tornadoWarning } from "../helpers/alerts.ts";
import { appHarness, deferred, weather } from "../helpers/app.ts";
import type { AppHarness } from "../helpers/app.ts";
import { CHICAGO, firstLocation, reviewSetup, TALLINN, toSetting } from "../helpers/onboarding.ts";

/** Whether the bar shows the element the view calls `id`, once. */
const showing = (h: AppHarness, id: string) => h.onBar(id).length === 1;

/** Read top to bottom, regardless of which reused widget was created first. */
function frontRows(h: AppHarness): string[] {
  return [...h.visible.values()]
    .filter((element) => element.type === "text" && element.display === "front")
    .sort((a, b) => (a.y ?? 0) - (b.y ?? 0) || (a.x ?? 0) - (b.x ?? 0))
    .map((element) => element.text!);
}

/**
 * A first launch taken through setup to the tutorial offer. The weather for the
 * new place comes from `reply`; by default it answers at once.
 */
async function offerUp(t: TestContext, reply: () => Promise<LiveWeather> = async () => weather()) {
  const h = appHarness(t, { setup: true });
  await h.start();
  h.fetch.mock.mockImplementation(async () => new Response(JSON.stringify({ results: [TALLINN] })));
  h.fetchWeather.mock.mockImplementation(reply);
  await firstLocation(h);
  await reviewSetup(h);
  await h.press("ok"); // save
  return h;
}

/** The live scene on the tutorial's first step, its weather in. */
async function onTutorial(t: TestContext) {
  const h = await offerUp(t);
  await h.press("ok"); // yes
  await h.advance(3000);
  return h;
}

// The offer.

test("setup ends by offering a tutorial, with YES first", async (t) => {
  const h = await offerUp(t);
  assert.deepEqual(frontRows(h), ["SHOW TUTORIAL?", "Yes"]);
});

test("the wheel chooses the answer by its direction: clockwise no, anticlockwise yes", async (t) => {
  const h = await offerUp(t);
  await h.turn();
  assert.ok(h.texts("front").includes("No"));
  await h.turn();
  assert.ok(h.texts("front").includes("No"), "turning on keeps the answer");
  await h.turn(-1);
  assert.ok(h.texts("front").includes("Yes"));
  await h.turn(2);
  assert.ok(h.texts("front").includes("No"), "however many detents one turn reports");
});

test("nothing is downloaded while the offer is up, so the wheel stays quick", async (t) => {
  const h = appHarness(t, { setup: true });
  await h.start();
  // A US place, where warnings would be polled for too.
  h.fetch.mock.mockImplementation(async () => new Response(JSON.stringify({ results: [CHICAGO] })));
  h.metadata.mock.mockImplementation(() => ({ coverage: true, timezone: null }));
  await firstLocation(h, "US", "CHI");
  await reviewSetup(h);
  const searches = h.fetch.mock.callCount();
  await h.press("ok"); // save: the offer
  await h.advance(10_000);
  assert.equal(h.fetchWeather.mock.callCount(), 0, "no weather");
  assert.equal(h.fetch.mock.callCount(), searches, "no warnings either");
  await h.press("ok"); // yes
  assert.equal(h.fetchWeather.mock.callCount(), 1, "the weather is asked for as soon as the offer is answered");
});

test("Start on the offer confirms the answer showing", async (t) => {
  const yes = await offerUp(t);
  await yes.press("start");
  await yes.advance(3000);
  assert.ok(yes.texts("front").includes("TURN WHEEL"), "yes: the tutorial");
});

test("Start on the offer with no showing goes to the live scene with no tutorial", async (t) => {
  const h = await offerUp(t);
  await h.turn();
  await h.press("start");
  await h.advance(3000);
  assert.equal(
    h.texts("back").some((text) => text.startsWith("TUTORIAL ")),
    false,
  );
});

test("after a reset, the offer starts on YES again", async (t) => {
  const h = await offerUp(t);
  await h.turn(); // no
  await h.press("ok");
  await h.press("ok"); // Settings
  await h.turn(toSetting("reset"));
  await h.press("ok");
  await h.press("ok"); // confirm the reset: setup starts again on the country
  await h.press("back"); // to the welcome card, where setup begins
  await firstLocation(h);
  await reviewSetup(h);
  await h.press("ok"); // save
  assert.deepEqual(frontRows(h), ["SHOW TUTORIAL?", "Yes"]);
});

test("answering no goes to the live scene with no tutorial", async (t) => {
  const h = await offerUp(t);
  await h.turn();
  await h.press("ok");
  await h.advance(3000);
  assert.ok(h.texts("back").includes("Turn: forecast. Start: scene"), "the live scene's own controls");
  assert.equal(
    h.texts("back").some((text) => text.startsWith("TUTORIAL ")),
    false,
  );
});

test("Back on the offer means no", async (t) => {
  const h = await offerUp(t);
  await h.press("back");
  await h.advance(3000);
  assert.ok(h.texts("back").includes("Turn: forecast. Start: scene"));
  assert.equal(
    h.texts("back").some((text) => text.startsWith("TUTORIAL ")),
    false,
  );
});

/** Follow the displayed lesson to the requested numbered instruction; 7 is the welcome card. */
async function reach(h: AppHarness, step: number) {
  await h.advance(3000);
  if (step < 2) return;
  for (let sample = 0; sample < 3; sample++) {
    await h.turn();
    await h.advance(3000);
  }
  if (step < 3) return;
  await h.press("ok");
  await h.advance(3000);
  if (step < 4) return;
  await h.press("start");
  await h.advance(DOUBLE_PRESS_MS + 3000);
  if (step < 5) return;
  await h.press("start");
  await h.advance(100);
  await h.press("start");
  if (step < 6) return;
  await h.press("start");
  if (step < 7) return;
  await h.press("back");
  await h.advance(3000);
}

const rearStep = (h: AppHarness) => h.texts("back").find((text) => text.startsWith("TUTORIAL "));
const lastHour = (h: AppHarness) => [10, 14, 17, 21, 10][Number(h.previews.at(-1)!.section) % 5];
const WELCOME = ["WELCOME TO", "WEATHERSTRIP"];

test("practice begins offline while the real weather request is still pending", async (t) => {
  const reply = deferred<LiveWeather>();
  const h = await offerUp(t, () => reply.promise);
  await h.press("ok");
  await h.advance(3000);
  assert.equal(h.fetchWeather.mock.callCount(), 1);
  assert.equal(rearStep(h), "TUTORIAL 1/6 - DEMO");
  assert.ok(h.texts("front").includes("TURN WHEEL"));
  assert.equal(lastHour(h), 10);
  assert.equal(h.previews.at(-1)!.section, "5");
  const before = h.previews.length;
  reply.resolve(weather());
  await h.advance(1000);
  assert.equal(h.previews.length, before, "a live reply cannot restart or replace the sample");
  assert.equal(rearStep(h), "TUTORIAL 1/6 - DEMO");
});

test("the House lesson visibly progresses through sun, clouds, evening rain and moonlight", async (t) => {
  const h = await onTutorial(t);
  const writes = [...h.writes];
  const hours: number[] = [lastHour(h)];
  const samples = [h.previews.at(-1)!];
  // A repeated or large wheel event still advances only one sample.
  for (const delta of [2, 10, 1]) {
    await h.turn(delta);
    hours.push(lastHour(h));
    samples.push(h.previews.at(-1)!);
    assert.equal(showing(h, "lesson-action"), false, "time to see the result");
    assert.equal(showing(h, "front-bg"), false, "the scene is uncovered");
    assert.equal(showing(h, "hint-back-1"), false, "the short preview leaves the artwork clear");
    await h.advance(3000);
  }
  assert.deepEqual(hours, [10, 14, 17, 21]);
  assert.ok(samples.every((sample) => sample.path === "appmeta/ui/tutorial.anim"));
  assert.deepEqual(
    samples.map((sample) => sample.section),
    ["5", "6", "7", "8"],
  );
  assert.equal(rearStep(h), "TUTORIAL 2/6 - DEMO");
  assert.deepEqual(h.writes, writes, "practice never saves a scene or hour");
});

test("backward turns can revisit daytime without escaping the lesson", async (t) => {
  const h = await onTutorial(t);
  const before = h.previews.length;
  await h.turn(-1);
  await h.turn(0);
  assert.equal(h.previews.length, before, "cannot go before the first sample");
  await h.turn();
  await h.advance(3000);
  await h.turn(-1);
  assert.equal(lastHour(h), 10);
  assert.equal(rearStep(h), "TUTORIAL 1/6 - DEMO");
});

test("unexpected buttons and turns neither escape nor advance the tutorial", async (t) => {
  const h = await onTutorial(t);
  await h.press("ok");
  await h.press("start");
  await h.press("start");
  await h.advance(1000);
  assert.equal(rearStep(h), "TUTORIAL 1/6 - DEMO");
  await reach(h, 2);
  await h.turn();
  await h.press("start");
  await h.advance(3 * MINUTE);
  assert.equal(rearStep(h), "TUTORIAL 2/6 - DEMO", "idle time never advances a lesson");
  assert.equal(h.unbound(), 0);
  assert.equal(lastHour(h), 21);
});

test("a result is shown before the next gesture can advance it", async (t) => {
  const h = await onTutorial(t);
  await h.turn();
  await h.turn();
  await h.press("ok");
  assert.equal(lastHour(h), 14, "rapid input cannot skip over the scene");
  await h.advance(3000);
  assert.ok(h.texts("front").includes("TURN WHEEL"));
});

test("the full lesson welcomes the user, then returns to live weather", async (t) => {
  const h = await onTutorial(t);
  const writes = [...h.writes];
  await reach(h, 2);
  await h.press("ok");
  assert.equal(lastHour(h), 10, "return to sample now");
  await h.advance(3000);
  assert.ok(h.texts("back").includes("Press Start/Pause once"));
  await h.press("start");
  await h.advance(DOUBLE_PRESS_MS - 1);
  assert.equal(h.previews.at(-1)!.section, "5");
  await h.advance(3001);
  assert.equal(h.previews.at(-1)!.section, "9");
  assert.deepEqual(frontRows(h), ["PRESS TWICE", "READ REPORT"]);
  await h.press("start");
  await h.advance(100);
  await h.press("start");
  assert.equal(rearStep(h), "TUTORIAL 5/6 - DEMO");
  assert.ok(showing(h, "report-identity"));
  await h.advance(2 * RENEW_MS);
  assert.equal(rearStep(h), "TUTORIAL 5/6 - DEMO", "sample reports never auto-dismiss");
  await h.press("ok");
  await h.turn();
  assert.equal(rearStep(h), "TUTORIAL 5/6 - DEMO");
  await h.press("start");
  assert.equal(rearStep(h), "TUTORIAL 6/6 - DEMO");
  await h.press("start");
  assert.equal(rearStep(h), "TUTORIAL 6/6 - DEMO", "the requested action is Back");
  await h.press("back");
  assert.equal(showing(h, "front-bg"), false, "Back reveals demo now before the welcome card");
  assert.equal(lastHour(h), 10);
  assert.equal(showing(h, "report"), false);
  assert.equal(rearStep(h), "TUTORIAL 6/6 - DEMO", "the result still belongs to the last lesson");
  await h.advance(3000);
  assert.deepEqual(frontRows(h), WELCOME, "the welcome follows the last result");
  assert.ok(h.texts().includes("Your weather is ready"));
  await h.press("start");
  assert.deepEqual(frontRows(h), WELCOME, "a stray Start cannot skip the welcome");
  await h.press("ok");
  assert.ok(h.texts().includes("Turn: forecast. Start: scene"));
  assert.equal(h.scenes.at(-1)!.preview, false);
  assert.deepEqual(h.writes, writes);
  assert.equal(h.fetchWeather.mock.callCount(), 1, "uses weather downloaded during practice");
});

for (const step of [1, 2, 3, 4, 5]) {
  test(`Back on lesson ${step} offers Exit tutorial with No selected; Yes returns to live`, async (t) => {
    const h = await onTutorial(t);
    await reach(h, step);
    const heading = rearStep(h);
    await h.press("back");
    assert.deepEqual(frontRows(h), ["EXIT TUTORIAL?", "NO"]);
    await h.press("ok");
    assert.equal(rearStep(h), heading, "an accidental confirm keeps learning");
    await h.press("back");
    await h.turn(2);
    assert.ok(h.texts("front").includes("YES"));
    await h.turn(-1);
    assert.ok(h.texts("front").includes("NO"));
    await h.turn();
    await h.press("back");
    assert.equal(rearStep(h), heading, "Back cancels even when Yes is selected");
    await h.press("back");
    await h.turn();
    await h.press(step % 2 ? "ok" : "start");
    assert.equal(rearStep(h), undefined);
    assert.equal(h.scenes.at(-1)!.preview, false);
    assert.equal(h.unbound(), 0, "exit tutorial leaves WeatherStrip running");
  });
}

test("Back during a pending Start press asks to exit without finishing the lesson behind it", async (t) => {
  const h = await onTutorial(t);
  await reach(h, 3);
  const heading = rearStep(h);
  await h.press("start");
  await h.press("back");
  await h.advance(DOUBLE_PRESS_MS + 1000);
  assert.deepEqual(frontRows(h), ["EXIT TUTORIAL?", "NO"]);
  await h.press("ok");
  await h.advance(3000);
  assert.equal(rearStep(h), heading, "No returns to the lesson the press never finished");
});

test("Start timing mistakes are safe and can be retried", async (t) => {
  const h = await onTutorial(t);
  await reach(h, 3);
  await h.press("start");
  await h.press("start");
  await h.advance(3000);
  assert.equal(rearStep(h), "TUTORIAL 3/6 - DEMO", "double press does not perform the single-press lesson");
  await h.press("start");
  await h.turn();
  await h.advance(1000);
  assert.equal(rearStep(h), "TUTORIAL 3/6 - DEMO", "a different gesture cancels the pending press");
  await h.press("start");
  await h.advance(DOUBLE_PRESS_MS + 3000);
  await h.press("start");
  await h.advance(DOUBLE_PRESS_MS + 1);
  assert.equal(rearStep(h), "TUTORIAL 4/6 - DEMO", "a lone press cannot change scenery here");
  await h.press("start");
  await h.press("back");
  await h.advance(1000);
  assert.ok(h.texts("front").includes("EXIT TUTORIAL?"));
  await h.press("back");
  assert.equal(rearStep(h), "TUTORIAL 4/6 - DEMO");
});

test("replay discards unsaved edits and restores the user's saved scene on exit", async (t) => {
  const h = appHarness(t, { stored: [["scene-v1", "lakefront"]] });
  await h.start();
  const before = h.scenes.at(-1)!;
  await h.press("ok");
  await h.press("ok");
  await h.turn();
  await h.press("ok");
  await h.turn(toSetting("tutorial"));
  await h.press("ok");
  await reach(h, 4);
  assert.equal(h.previews.at(-1)!.section, "4");
  await h.press("back");
  await h.turn();
  await h.press("ok");
  assert.equal(h.scenes.at(-1)!.scene, before.scene);
  assert.equal(h.scenes.at(-1)!.settings!.units, before.settings!.units);
  assert.deepEqual(h.writes, []);
  await h.press("ok");
  assert.ok(h.texts("front").includes("1/9 UNITS"));
});

test("offline completion tells the truth and leaves real weather retrying", async (t) => {
  const h = await offerUp(t, async () => {
    throw Error("Offline");
  });
  await h.press("ok");
  await reach(h, 7);
  assert.ok(h.texts().includes("Weather loading / retrying"));
  await h.press("back");
  assert.equal(rearStep(h), undefined);
  assert.ok(h.texts("front").includes("NO WEATHER"));
  await h.advance(16 * MINUTE);
  assert.ok(h.fetchWeather.mock.callCount() > 1);
  assert.ok(!h.texts().includes("Your weather is ready"));
});

test("weather continues polling during a long tutorial without moving the lesson", async (t) => {
  const h = await onTutorial(t);
  const before = h.previews.length;
  await h.advance(16 * MINUTE);
  assert.ok(h.fetchWeather.mock.callCount() >= 2);
  assert.equal(rearStep(h), "TUTORIAL 1/6 - DEMO");
  assert.equal(h.previews.length, before);
  assert.ok(h.texts("back").includes("Back: exit tutorial"), "explicit exit instruction survives renewals");
});

test("a warning covers practice; acknowledging it resumes the same instruction", async (t) => {
  const h = appHarness(t, { now: ALERT_NOW });
  h.metadata.mock.mockImplementation(() => ({ coverage: true, timezone: "America/Chicago" }));
  let feed = JSON.stringify({ features: [] });
  h.fetch.mock.mockImplementation(async () => new Response(feed));
  await h.start();
  await h.press("ok");
  await h.turn(toSetting("tutorial"));
  await h.press("ok");
  await h.advance(3000);
  feed = JSON.stringify({ features: [tornadoWarning("a")] });
  await h.advance(3 * MINUTE + 1000);
  assert.ok(h.visible.has("weather-alert"));
  assert.equal(showing(h, "lesson-action"), false);
  await h.press("ok");
  assert.equal(rearStep(h), "TUTORIAL 1/6 - DEMO");
  assert.ok(h.texts("front").includes("TURN WHEEL"));
});

test("a delayed scene draw cannot consume the viewing time or accept a premature gesture", async (t) => {
  const h = appHarness(t, { realEngine: true });
  await h.start();
  await h.advance(1000);
  await h.press("ok");
  await h.turn(toSetting("tutorial"));
  const reply = deferred<void>();
  h.holdSceneDraw(reply.promise);
  await h.press("ok");
  await h.advance(5000);
  await h.turn();
  assert.equal(lastHour(h), 10);
  assert.ok(showing(h, "front-bg"), "old scenery stays covered");
  h.holdSceneDraw(null);
  reply.resolve();
  await h.advance(1000);
  assert.equal(showing(h, "front-bg"), false, "accepted scene gets its viewing time");
  assert.ok(!h.texts("front").includes("TURN WHEEL"));
  await h.advance(3000);
  assert.ok(h.texts("front").includes("TURN WHEEL"));
  await h.turn();
  await h.advance(4000);
  assert.equal(lastHour(h), 14);
  assert.equal(h.errors.length, 0);
});

test("all practice scenes and the live handoff run through the real scene engine", async (t) => {
  const h = appHarness(t, { realEngine: true });
  await h.start();
  await h.advance(1000);
  await h.press("ok");
  await h.turn(toSetting("tutorial"));
  await h.press("ok");
  await reach(h, 7);
  assert.ok(h.texts().includes("TUTORIAL COMPLETE"));
  assert.deepEqual([...new Set(h.previews.map((sample) => sample.section))], ["0", "1", "2", "3", "4"]);
  assert.ok(h.draws.some((draw) => draw.elements.some((element) => element.path === "appmeta/ui/tutorial.anim")));
  await h.press("back");
  await h.advance(4000);
  assert.equal(h.scenes.at(-1)!.preview, false);
  assert.equal(h.onBar("front-bg").length, 0);
  assert.deepEqual(h.errors, []);
  assert.equal(h.intervals(), 1);
});

test("exit confirmation remains available while a practice scene is still loading", async (t) => {
  const h = appHarness(t, { realEngine: true });
  await h.start();
  await h.advance(1000);
  await h.press("ok");
  await h.turn(toSetting("tutorial"));
  const reply = deferred<void>();
  h.holdSceneDraw(reply.promise);
  await h.press("ok");
  await h.press("back");
  assert.ok(h.texts("front").includes("EXIT TUTORIAL?"));
  await h.turn();
  await h.press("ok");
  h.holdSceneDraw(null);
  reply.resolve();
  await h.advance(5000);
  assert.equal(rearStep(h), undefined);
  assert.equal(h.scenes.at(-1)!.preview, false);
  assert.equal(h.unbound(), 0);
});

test("cancelling Exit during a scene reveal gives time to watch before accepting another turn", async (t) => {
  const h = await onTutorial(t);
  await h.turn();
  await h.press("back");
  await h.advance(10_000);
  await h.press("back");
  assert.equal(showing(h, "front-bg"), false);
  await h.turn();
  assert.equal(lastHour(h), 14, "viewing time was not used up by the exit dialog");
  await h.advance(3000);
  await h.turn();
  assert.equal(lastHour(h), 17);
});

test("a scene planning exception is retried instead of permanently stranding the lesson", async (t) => {
  const h = await onTutorial(t);
  h.failNextScene();
  await h.turn();
  await h.advance(4000);
  assert.equal(lastHour(h), 14);
  assert.ok(h.texts("front").includes("TURN WHEEL"));
  assert.equal(h.errors.length, 1);
});

test("a delayed menu draw cannot use up the time reserved for watching the new scene", async (t) => {
  const h = await onTutorial(t);
  const reply = deferred<void>();
  h.holdDraw(reply.promise);
  await h.turn();
  await h.advance(6000);
  h.holdDraw(null);
  reply.resolve();
  await h.advance(0);
  assert.equal(showing(h, "front-bg"), false, "the accepted scene still gets an uncovered viewing pause");
  await h.advance(3000);
  assert.ok(h.texts("front").includes("TURN WHEEL"));
});

test("the precomposed tutorial contract names every packaged clock-format section", async () => {
  const { default: ui } = await import("../../shared/data/ui-assets.json", { with: { type: "json" } });
  const { TUTORIAL_PATH } = await import("../../shared/app/tutorial.ts");
  assert.equal(TUTORIAL_PATH, ui.tutorial.path);
  assert.deepEqual(
    ui.tutorial.sections,
    Array.from({ length: 10 }, (_, index) => String(index)),
  );
  assert.equal(ui.tutorial.width, 72);
  assert.equal(ui.tutorial.height, 16);
});

test("advancing a ready sample uses one native section update without a loading screen", async (t) => {
  const h = appHarness(t, { realEngine: true });
  await h.start();
  await h.advance(1000);
  await h.press("ok");
  await h.turn(toSetting("tutorial"));
  await h.press("ok");
  await h.advance(4000);
  const before = h.draws.length;
  const answer = deferred<void>();
  h.holdSceneDraw(answer.promise);
  await h.turn();
  await h.advance(1000);
  assert.equal(h.onBar("front-bg").length, 0, "keep the last complete sample visible until the switch");
  assert.equal(h.onBar("loading").length, 0);
  assert.equal(h.onBar("hint-gesture").length, 0, "the gesture leaves the scene preview unobstructed");
  const art = h.draws
    .slice(before)
    .flatMap((draw) => draw.elements)
    .filter((element) => element.type === "animation" && element.display_until !== "1");
  assert.deepEqual(
    art.map((element) => [element.path, element.section]),
    [["appmeta/ui/tutorial.anim", "1"]],
  );
  assert.equal(h.scenes.length, 1, "the tutorial does not rebuild the weather scene");
  h.holdSceneDraw(null);
  answer.resolve();
  await h.advance(3000);
  assert.ok(h.texts("front").includes("TURN WHEEL"));
  assert.equal(h.errors.length, 0);
});

test("the welcome card ends practice at live weather, never in Settings, and saves nothing", async (t) => {
  const h = appHarness(t);
  await h.start();
  const original = h.scenes.at(-1)!.settings;
  await h.press("ok");
  await h.turn(toSetting("tutorial"));
  await h.press("ok");
  const writes = [...h.writes];
  await reach(h, 7);
  assert.deepEqual(frontRows(h), WELCOME);
  assert.equal(h.onBar("hint-gesture")[0]?.section, "press");
  await h.turn();
  await h.press("start");
  await h.advance(DOUBLE_PRESS_MS);
  assert.deepEqual(frontRows(h), WELCOME, "turns and Start do nothing here");
  await h.press("ok");
  assert.equal(rearStep(h), undefined, "the tutorial has ended");
  assert.equal(h.scenes.at(-1)!.preview, false);
  assert.ok(!frontRows(h).includes("1/9 UNITS"), "completion returns to weather, not Settings");
  await h.press("ok");
  assert.ok(frontRows(h).includes("1/9 UNITS"), "from live weather the wheel opens Settings");
  await h.press("back");
  assert.deepEqual(h.scenes.at(-1)!.settings, original);
  assert.deepEqual(h.writes, writes, "practice saves nothing");
});

test("presses while the closed report's result shows cannot skip the welcome card", async (t) => {
  const h = await onTutorial(t);
  await reach(h, 6);
  await h.press("back"); // closes the report
  await h.press("ok");
  await h.press("start");
  await h.advance(DOUBLE_PRESS_MS);
  assert.equal(rearStep(h), "TUTORIAL 6/6 - DEMO", "the wheel and Start wait for the welcome card");
  assert.ok(h.texts("back").includes("Watch the scene"));
  assert.ok(h.texts("back").includes("Back: exit tutorial"));
  assert.equal(h.onBar("hint-back-1").length, 0, "no Back symbol over the scene");
  await h.press("back");
  assert.deepEqual(frontRows(h), ["EXIT TUTORIAL?", "NO"], "as in any lesson, Back offers Exit");
  await h.advance(3 * MINUTE);
  await h.press("ok");
  assert.ok(!frontRows(h).includes("WELCOME TO"), "No returns to the result, with its viewing time");
  await h.advance(4000);
  assert.deepEqual(frontRows(h), WELCOME);
});

test("the welcome card's Back control returns directly to live weather", async (t) => {
  const h = await onTutorial(t);
  await reach(h, 7);
  assert.deepEqual(frontRows(h), WELCOME);
  await h.press("back");
  assert.equal(rearStep(h), undefined);
  assert.ok(!frontRows(h).includes("EXIT TUTORIAL?"), "practice is already complete");
  assert.equal(h.onBar("hint-gesture").length, 0);
  assert.equal(h.scenes.at(-1)!.preview, false);
});

test("each forecast turn explicitly names a forecast and its distance from now", async (t) => {
  const h = await onTutorial(t);
  assert.deepEqual(frontRows(h), ["TURN WHEEL", "FORECAST 4 HOURS FROM NOW"]);
  await h.turn();
  assert.equal(lastHour(h), 14);
  await h.advance(3000);
  assert.deepEqual(frontRows(h), ["TURN WHEEL", "FORECAST 7 HOURS FROM NOW"]);
  await h.turn(-1);
  assert.equal(lastHour(h), 10);
  await h.advance(3000);
  assert.ok(frontRows(h).includes("FORECAST 4 HOURS FROM NOW"));
  for (const [hour, caption] of [
    [14, "FORECAST 7 HOURS FROM NOW"],
    [17, "FORECAST 11 HOURS FROM NOW"],
    [21, "RETURN TO LIVE WEATHER"],
  ] as const) {
    await h.turn();
    assert.equal(lastHour(h), hour);
    await h.advance(3000);
    assert.ok(frontRows(h).includes(caption));
  }
  assert.ok(frontRows(h).includes("PRESS WHEEL"));
  await h.press("ok");
  assert.equal(lastHour(h), 10, "the practice return still uses the original demo now");
});

test("Back after a long practice report waits for expired scene widgets before showing now", async (t) => {
  const h = appHarness(t, { realEngine: true });
  await h.start();
  await h.advance(1000);
  await h.press("ok");
  await h.turn(toSetting("tutorial"));
  await h.press("ok");
  await reach(h, 6);
  await h.advance(3 * MINUTE);
  const reply = deferred<void>();
  h.holdSceneDraw(reply.promise);
  await h.press("back");
  await h.advance(8000);
  await h.press("ok");
  assert.ok(showing(h, "front-bg"), "the expired scene remains covered until its draw is accepted");
  assert.ok(!frontRows(h).includes("WELCOME TO"), "covered time is not viewing time");
  assert.equal(rearStep(h), "TUTORIAL 6/6 - DEMO", "a press while covered cannot end practice");
  h.holdSceneDraw(null);
  reply.resolve();
  await h.advance(1000);
  assert.equal(showing(h, "front-bg"), false, "accepted demo now gets its own viewing pause");
  assert.equal(lastHour(h), 10);
  assert.ok(!frontRows(h).includes("WELCOME TO"));
  const requests = h.previews.length;
  await h.advance(3000);
  assert.deepEqual(frontRows(h), WELCOME);
  await h.advance(16 * MINUTE);
  assert.equal(h.previews.length, requests, "background weather cannot replay the completed result");
  assert.deepEqual(h.errors, []);
});
