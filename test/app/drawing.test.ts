// SPDX-License-Identifier: GPL-2.0-or-later
// How the app's screens reach the bar, through the whole app: an opaque cover
// that keeps the scene from showing through, only what changed sent on each
// detent, detents coalesced while a draw is unanswered, leases renewed, and a
// fresh screen after a reply is lost. The painter's own suite covers each of
// these on its own.
import assert from "node:assert/strict";
import test from "node:test";
import type { TestContext } from "node:test";
import { SCRUB_REST_MS } from "../../shared/app/scene-flow.ts";
import { LEASE_MS, RENEW_MS } from "../../shared/display/channel.ts";
import { appHarness, deferred, snowAhead } from "../helpers/app.ts";
import type { AppHarness, Drawn } from "../helpers/app.ts";
import { openLocationSearch, toSetting } from "../helpers/onboarding.ts";

/** The id of the opaque cover on `display`, if one is on the bar. */
const cover = (h: AppHarness, display: "front" | "back") =>
  [...h.visible.keys()].find((id) => id.startsWith(display + "-bg-"));

/** The running app with Settings open. */
async function openSettings(t: TestContext) {
  const h = appHarness(t);
  await h.start();
  await h.press("ok");
  return h;
}

/** Holds every draw from now on, and returns what answers them all and stops holding. */
function holdDraws(h: AppHarness) {
  const answer = deferred<void>();
  h.holdDraw(answer.promise);
  return async () => {
    h.holdDraw(null);
    answer.resolve();
    await h.advance(0);
  };
}

// Covers.

test("editing a choice changes the text of the widget already on the bar", async (t) => {
  const h = await openSettings(t);
  const value = [...h.visible.values()].find((element) => element.text === "Fahrenheit")!.id;
  await h.press("ok");
  await h.turn();
  const changed = h.draws.at(-1)!.elements;
  assert.equal(changed.find((element) => element.text === "Celsius")!.id, value);
  assert.equal(new Set(changed.map((element) => element.id)).size, changed.length, "each element once");
  assert.ok(h.texts().includes("Celsius"));
});

test("editing a choice leaves the opaque cover alone", async (t) => {
  const h = await openSettings(t);
  const rear = cover(h, "back")!;
  await h.press("ok");
  await h.turn();
  assert.ok(h.visible.has(rear));
  assert.ok(!h.draws.at(-1)!.elements.some((element) => element.id === rear), "not even sent again");
});

test("a detent in Settings sends only the labels that change", async (t) => {
  const h = await openSettings(t);
  const before = h.draws.length;
  for (let i = 0; i < 14; i++) await h.turn();
  for (const draw of h.draws.slice(before)) {
    assert.ok(draw.elements.length <= 8, "a detent must not rebuild both screens");
  }
  assert.deepEqual(h.writes, []);
});

test("the opaque cover stays up through every element of every detent in Settings", async (t) => {
  const h = await openSettings(t);
  const front = cover(h, "front")!;
  const before = h.draws.length;
  // The firmware applies a draw one element at a time: replay each in turn.
  const screen = new Map<string, Drawn>(h.visible);
  for (let i = 0; i < 14; i++) await h.turn();
  for (const draw of h.draws.slice(before)) {
    for (const element of draw.elements) {
      if (element.display_until === "1") screen.delete(element.id);
      else screen.set(element.id, element);
      assert.ok(screen.has(front), "the scene must never show between element updates");
    }
  }
  assert.equal(cover(h, "front"), front, "the same cover throughout");
});

test("the forecast readout leaves the rear display's cover alone", async (t) => {
  const h = appHarness(t);
  h.fetchWeather.mock.mockImplementation(async () => snowAhead());
  await h.start();
  const rear = cover(h, "back")!;
  const before = h.draws.length;
  await h.turn();
  await h.advance(SCRUB_REST_MS);
  const repainted = h.draws.slice(before).some((draw) => draw.elements.some((e) => e.id === rear && !e.display_until));
  assert.equal(repainted, false);
  assert.ok(h.texts().includes("Turn: forecast. Start: scene"), "the rear display is still complete");
});

test("the opaque cover stays up while a character is typed", async (t) => {
  const h = appHarness(t);
  await h.start();
  await openLocationSearch(h);
  const front = cover(h, "front")!;
  await h.turn(5);
  await h.press("ok");
  assert.ok(h.visible.has(front));
});

// Leases.

test("a menu left open keeps its cover through lease renewals", async (t) => {
  const h = await openSettings(t);
  const front = cover(h, "front")!;
  for (let renewal = 0; renewal < 5; renewal++) {
    await h.advance(RENEW_MS + 1000);
    assert.ok(h.visible.has(front), `renewal ${renewal + 1}`);
  }
});

test("a menu left open keeps all its text through lease renewals", async (t) => {
  const h = await openSettings(t);
  for (let renewal = 0; renewal < 5; renewal++) {
    await h.advance(RENEW_MS + 1000);
    assert.ok(
      h.texts().some((text) => text.includes("Start: save")),
      `renewal ${renewal + 1}`,
    );
  }
});

test("the rear display's cover outlasts a lease renewal under the same id", async (t) => {
  const h = appHarness(t);
  await h.start();
  const rear = cover(h, "back")!;
  await h.advance(RENEW_MS);
  assert.equal(cover(h, "back"), rear);
});

test("a closed menu does not come back when its lease would have run out", async (t) => {
  const h = await openSettings(t);
  await h.advance(RENEW_MS + 1000);
  await h.press("back");
  await h.advance(LEASE_MS + 1000);
  assert.ok(!h.texts("front").includes("Fahrenheit"));
});

// A display that is slow to answer, or whose reply is lost.

test("turns while a menu draw is unanswered are coalesced into one draw of where they end", async (t) => {
  const h = await openSettings(t);
  const answer = holdDraws(h);
  const before = h.draws.length;
  await h.turn();
  for (let i = 0; i < 20; i++) await h.turn();
  for (let i = 0; i < 18; i++) await h.turn(-1);
  assert.equal(h.draws.length, before + 1, "only the draw already in flight is sent");
  await answer();
  assert.ok(h.texts("front").includes("4/9 LOCATION"));
  assert.equal(h.draws.length, before + 2, "followed by the final selection, not the detents queued");
});

test("character turns while a draw is unanswered are coalesced into one draw of the last character", async (t) => {
  const h = appHarness(t);
  await h.start();
  await openLocationSearch(h);
  const answer = holdDraws(h);
  const before = h.draws.length;
  await h.turn();
  for (let i = 0; i < 30; i++) await h.turn();
  for (let i = 0; i < 15; i++) await h.turn(-1);
  assert.equal(h.draws.length, before + 1, "only the draw already in flight is sent");
  await answer();
  assert.equal(h.draws.length, before + 2);
  // Sixteen characters on from A.
  assert.equal(h.onBar("character-2")[0].text, "Q");
  await h.press("ok");
  assert.ok(h.texts("front").includes("Q"), "press adds the selected character");
});

/**
 * The running app after turning the Holidays page back and forth and leaving
 * it, all while one draw was unanswered.
 */
async function holidaysLeftWhileUnanswered(t: TestContext) {
  const h = appHarness(t);
  await h.start();
  await h.press("ok");
  await h.turn(toSetting("holidays"));
  await h.press("ok"); // the Holidays page
  const front = cover(h, "front")!;
  const answer = holdDraws(h);
  const before = h.draws.length;
  for (let i = 0; i < 17; i++) await h.turn();
  for (let i = 0; i < 12; i++) await h.turn(-1);
  await h.press("back");
  const inFlight = h.draws.length - before;
  await answer();
  return { h, front, sent: h.draws.length - before, inFlight };
}

test("leaving the Holidays page while a draw is unanswered sends just Settings after it", async (t) => {
  const { h, sent, inFlight } = await holidaysLeftWhileUnanswered(t);
  assert.equal(inFlight, 1, "only the draw already in flight");
  assert.ok(h.texts("front").includes("3/9 HOLIDAYS"));
  assert.equal(sent, 2, "only the latest screen follows the draw in flight");
});

test("the opaque cover stays up from the Holidays page back to Settings", async (t) => {
  const { h, front } = await holidaysLeftWhileUnanswered(t);
  assert.ok(h.visible.has(front));
});

test("a page left while a draw was unanswered does not come back", async (t) => {
  const { h } = await holidaysLeftWhileUnanswered(t);
  await h.press("back");
  await h.advance(LEASE_MS + 1000);
  assert.ok(!h.texts().some((text) => /HOLIDAYS|CHRISTMAS|HALLOWEEN/.test(text)));
  assert.equal(h.scenes.at(-1)!.preview, false);
  assert.deepEqual(h.writes, []);
});

/**
 * The running app a second after the reply to a detent's draw was lost, and
 * the id the rear display's cover had before.
 */
async function afterLostReply(t: TestContext) {
  const h = appHarness(t);
  h.fetchWeather.mock.mockImplementation(async () => snowAhead());
  await h.start();
  await h.advance(RENEW_MS);
  const rear = cover(h, "back")!;
  h.lose();
  await h.turn();
  await h.advance(1000);
  return { h, rear };
}

test("after a lost reply, the complete screen is restored without replacing its opaque cover", async (t) => {
  const { h, rear } = await afterLostReply(t);
  assert.equal(cover(h, "back"), rear, "retrying keeps the opaque background in place");
  assert.ok(h.texts().includes("Turn: forecast. Start: scene"), "the intended screen is complete");
});

test("the draw that restores the screen after a lost reply stays small", async (t) => {
  const { h } = await afterLostReply(t);
  assert.ok(
    h.draws.every((draw) => draw.elements.length < 100),
    String(Math.max(...h.draws.map((draw) => draw.elements.length))),
  );
});

// Two hundred rounds of every control, with every tenth draw's reply lost.

/**
 * The running app after two hundred rounds of Settings, the forecast and the
 * report, and the most elements it held.
 */
async function twoHundredRounds(t: TestContext) {
  const h = appHarness(t);
  await h.start();
  let peak = 0;
  for (let round = 0; round < 200; round++) {
    if (round % 10 === 0) h.lose();
    await h.press("ok");
    await h.turn(round % 6);
    await h.press("back");
    await h.turn();
    await h.advance(SCRUB_REST_MS);
    await h.press("ok");
    await h.press("start");
    await h.advance(100);
    await h.press("start");
    await h.press("start");
    await h.press("back");
    await h.advance(1000);
    peak = Math.max(peak, h.visible.size);
  }
  return { h, peak };
}

test("however long the app is used, the bar holds a bounded number of its elements", async (t) => {
  const { peak } = await twoHundredRounds(t);
  assert.ok(peak < 30, String(peak));
});

test("however long the app is used, no draw carries an unbounded number of elements", async (t) => {
  const { h } = await twoHundredRounds(t);
  assert.ok(
    h.draws.every((draw) => draw.elements.length < 110),
    String(Math.max(...h.draws.map((draw) => draw.elements.length))),
  );
});

test("however long the app is used, nothing of a closed report is left once its lease is up", async (t) => {
  const { h } = await twoHundredRounds(t);
  await h.advance(LEASE_MS + 1000);
  assert.ok(!h.texts().includes("REST OF TODAY"));
  assert.deepEqual(h.writes, [], "nothing was saved along the way");
});

test("however long the app is used, quitting leaves nothing running", async (t) => {
  const { h } = await twoHundredRounds(t);
  await h.press("back");
  await h.advance(0);
  assert.equal(h.unbound(), 1);
  const draws = h.draws.length;
  await h.advance(60 * 60 * 1000);
  assert.equal(h.draws.length, draws);
});

test("a scene name covers invisible preparation and stays until the visible draw is accepted", async (t) => {
  const h = appHarness(t, { realEngine: true });
  await h.start();
  await h.advance(1000);
  const prepared = deferred<void>();
  h.holdSceneDraw(prepared.promise);
  await h.press("start");
  await h.advance(1000);
  assert.ok(cover(h, "front"));
  assert.ok(h.texts("front").includes("FOREST"));
  const activity = h.onBar("loading-activity")[0];
  assert.equal(activity.loop, true, "the named transition visibly waits");
  const revealed = deferred<void>();
  h.holdSceneDraw(revealed.promise);
  prepared.resolve();
  await h.advance(1000);
  assert.ok(cover(h, "front"), "an accepted invisible scene must not release the cover");
  assert.equal(h.onBar("loading-activity")[0].id, activity.id, "activity stays through both drawing phases");
  h.holdSceneDraw(null);
  revealed.resolve();
  await h.advance(0);
  assert.equal(cover(h, "front"), undefined);
  assert.equal(h.onBar("loading-activity").length, 0, "the accepted scene is not covered by a spinner");
  assert.equal(h.onBar("layer-forest")[0].opacity, undefined, "the visible update uses normal opacity");
});

test("closing Settings keeps expired scene layers covered until they are restored", async (t) => {
  const h = appHarness(t, { realEngine: true });
  await h.start();
  await h.advance(1000);
  await h.press("ok");
  await h.advance(LEASE_MS + 1000);
  const restored = deferred<void>();
  h.holdSceneDraw(restored.promise);
  await h.press("back");
  await h.advance(1000);
  const waitingCover = cover(h, "front");
  h.holdSceneDraw(null);
  restored.resolve();
  await h.advance(0);
  assert.ok(waitingCover, "closing the menu must not expose expired or invisible layers");
  assert.equal(cover(h, "front"), undefined, "the accepted live scene is uncovered");
  assert.deepEqual(h.writes, []);
});
