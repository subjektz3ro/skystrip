// SPDX-License-Identifier: GPL-2.0-or-later
// The scene engine on its own, ticked once a second as the app ticks it: which
// layers it sends as the scene changes, how it keeps leases and the corner
// clock current, what it does when the bar is busy, slow or loses a reply,
// and the shooting stars and lightning it plays by itself.
import assert from "node:assert/strict";
import test from "node:test";
import type { TestContext } from "node:test";
import { setImmediate as settle } from "node:timers/promises";
import { SceneEngine } from "../../shared/scene/engine.ts";
import type { SceneProgress } from "../../shared/scene/engine.ts";
import { DisplayChannel, LEASE_MS, RENEW_MS } from "../../shared/display/channel.ts";
import { HOUR, MINUTE } from "../../shared/util/time.ts";
import type { SceneName } from "../../shared/model/scene.ts";
import { deferred } from "../helpers/app.ts";
import type { Draw, Drawn } from "../helpers/app.ts";
import { fakeClock } from "../helpers/clock.ts";
import { has, inputFor, planned, ref, sceneInput, withEnvironment } from "../helpers/scene.ts";
import { packagedAsset } from "../../shared/scene/catalog.ts";
import { Z } from "../../shared/scene/layers.ts";

/** The corner clock shows the time, then from this far into each cycle the temperature. */
const TEMPERATURE_FROM_MS = 5600;
const CLOCK_CYCLE_MS = 8000;
/** How often the app ticks the engine. */
const TICK_MS = 1000;

/** A thunderstorm over `scene`, as scene input. */
const storm = (scene: SceneName = "house", severe = false) =>
  sceneInput({ scene, weather: { thunder: true, rain: true, cloud_frac: 1, severe } });

/** The Skyline on the fixture's night, with its road, traffic and lit windows. */
const skyline = (change: Parameters<typeof sceneInput>[0] = {}) => sceneInput({ scene: "skyline", ...change });

/** The Skyline's own details, each a long animation of its own. */
const CITY_DETAILS = ["layer-city-road", "layer-city-traffic", "layer-windows"];

const assetKey = (element: Drawn) => element.path + "#" + element.section;
const animations = (draw: Draw) => draw.elements.filter((element) => element.type === "animation");
const ids = (draw: Draw) => draw.elements.map((element) => element.id);

/**
 * The engine alone, ticked once a second, drawing to a display that records
 * each request and accepts it unless the test says otherwise.
 */
function harness(t: TestContext, random?: () => number) {
  const clock = fakeClock(t, Date.UTC(2026, 9, 20));
  const draws: Draw[] = [];
  const errors: unknown[] = [];
  const progress: SceneProgress[] = [];
  const channel = new DisplayChannel((error) => errors.push(error));
  let respond: (draw: Draw) => Promise<boolean> = async () => true;
  t.mock.method(channel, "draw", async (body: string) => {
    const draw: Draw = JSON.parse(body);
    draws.push(draw);
    return respond(draw);
  });
  const engine = new SceneEngine(
    "test",
    channel,
    (state) => progress.push(state),
    (error) => errors.push(error),
    random,
  );
  setInterval(() => engine.tick(Date.now()), TICK_MS);
  t.after(() => engine.stop());
  return {
    engine,
    channel,
    draws,
    errors,
    progress,
    pendingTimers: () => clock.pending(),
    /** Moves the clock on by `ms`; the engine is ticked at every whole second on the way. */
    advance: (ms = 0) => clock.advance(ms),
    /** Lets the promise callbacks waiting now run, without moving the clock. */
    settle: () => settle(),
    /** Asks for `input` on an uncovered display and lets its first draw be answered. */
    async show(input: Parameters<SceneEngine["request"]>[0]) {
      engine.request(input);
      engine.pause(false);
      await clock.advance(0);
    },
    /** Answers every draw from now on with `accepted`. */
    accept(accepted: boolean) {
      respond = async () => accepted;
    },
    /**
     * Leaves the next draw unanswered until the returned function answers it;
     * the draws after it are accepted at once.
     */
    holdNext() {
      const answer = deferred<boolean>();
      respond = () => {
        respond = async () => true;
        return answer.promise;
      };
      return (accepted = true) => answer.resolve(accepted);
    },
    /** Answers each draw from now on this long after it was sent. */
    answerAfter(ms: number) {
      respond = () => new Promise((resolve) => setTimeout(() => resolve(true), ms));
    },
    /** Everything the draws so far would leave on the bar, whether or not their replies arrived. */
    onBar() {
      const shown = new Map<string, Drawn>();
      for (const draw of draws) {
        for (const element of draw.elements) {
          if (element.display_until === "1") shown.delete(element.id);
          else shown.set(element.id, element);
        }
      }
      return shown;
    },
    /** The element with this id in the latest draw; the test fails unless that draw carried it. */
    last(id: string) {
      const latest = draws.at(-1);
      const found = latest?.elements.find((element) => element.id === id);
      assert.ok(found, `the latest draw carries ${id}: ${latest ? ids(latest).join(" ") : "there is no draw"}`);
      return found;
    },
    /** The element with this id in the latest draw that carried it. */
    lastSent(id: string) {
      for (let i = draws.length - 1; i >= 0; i--) {
        const found = draws[i].elements.find((element) => element.id === id);
        if (found) return found;
      }
      return undefined;
    },
    /** Draws that reveal or renew `id`, excluding invisible staging and retirement. */
    timesShown: (id: string) =>
      draws.filter((draw) =>
        draw.elements.some((element) => element.id === id && !element.display_until && element.opacity !== 0),
      ).length,
  };
}

type Harness = ReturnType<typeof harness>;

// Drawing a scene, and keeping it on the bar.

test("new scene widgets are created invisibly, then revealed in their assigned layers", async (t) => {
  const h = harness(t);
  await h.show(sceneInput());
  assert.equal(h.draws.length, 2);
  assert.ok(animations(h.draws[0]).length >= 4);
  assert.ok(h.draws[0].elements.every((element) => element.opacity === 0));
  assert.deepEqual(ids(h.draws[1]), ids(h.draws[0]));
  assert.ok(h.draws[1].elements.every((element) => element.opacity !== 0));
});

test("a scene is reported playing once its draw is accepted", async (t) => {
  const h = harness(t);
  await h.show(sceneInput());
  assert.ok(h.progress.at(-1)!.ready);
});

test("a playing scene sends nothing more before its clock changes", async (t) => {
  const h = harness(t);
  await h.show(sceneInput());
  await h.advance(TEMPERATURE_FROM_MS - 1);
  assert.equal(h.draws.length, 2, "the firmware plays the frames without a request from the app");
});

test("when the clock turns to the temperature, the clock alone is sent", async (t) => {
  const h = harness(t);
  await h.show(sceneInput());
  await h.advance(TEMPERATURE_FROM_MS);
  assert.equal(h.draws.length, 3);
  assert.deepEqual(ids(h.draws[2]), ["layer-clock"]);
});

test("when the clock turns back to the time, the clock alone is sent again", async (t) => {
  const h = harness(t);
  await h.show(sceneInput());
  await h.advance(CLOCK_CYCLE_MS);
  assert.equal(h.draws.length, 4);
  assert.deepEqual(ids(h.draws[3]), ["layer-clock"]);
});

test("nothing is sent while the scene is covered", async (t) => {
  const h = harness(t);
  await h.show(sceneInput());
  h.engine.pause(true);
  await h.advance(130_000);
  assert.equal(h.draws.length, 2, "not the clock, and not a lease renewal");
});

test("a scene uncovered after its leases have run out is sent again in full", async (t) => {
  const h = harness(t);
  await h.show(sceneInput());
  h.engine.pause(true);
  await h.advance(LEASE_MS + 10_000);
  const from = h.draws.length;
  h.engine.pause(false);
  await h.advance();
  // The first draw after the cover creates every animation again.
  const again = animations(h.draws[from]);
  assert.equal(again.length, animations(h.draws[0]).length);
  assert.ok(
    again.every((element) => !element.await_previous_end),
    "an expired animation is not renewed, it is started",
  );
});

test("a detail that does not change is sent again only to renew its lease, once a minute", async (t) => {
  const h = harness(t);
  await h.show(skyline());
  await h.advance(140_000);
  const writes = h.draws.flatMap((draw) => draw.elements).filter((element) => CITY_DETAILS.includes(element.id));
  assert.equal(writes.length, 12, "three staged widgets, three reveals and two renewals each; no request per frame");
  assert.deepEqual(h.errors, []);
});

test("a lease renewal lets the detail's playing loop finish first", async (t) => {
  const h = harness(t);
  await h.show(skyline());
  const first = h.draws[1].elements.filter((element) => CITY_DETAILS.includes(element.id));
  assert.equal(first.length, 3, "the road, the traffic and the windows");
  await h.advance(140_000);
  const renewals = h.draws
    .slice(2)
    .flatMap((draw) => draw.elements)
    .filter((element) => CITY_DETAILS.includes(element.id));
  assert.equal(renewals.length, 6);
  for (const renewal of renewals) {
    assert.deepEqual(
      renewal,
      { ...first.find((element) => element.id === renewal.id), await_previous_end: true },
      "otherwise the firmware restarts the loop and it visibly jumps",
    );
  }
});

test("a detail that changes is sent at once, without waiting for its loop to finish", async (t) => {
  const h = harness(t);
  await h.show(skyline());
  await h.advance(140_000);
  h.engine.request(skyline({ environment: { timestamp: Date.UTC(2026, 9, 20, 18) } }));
  await h.advance();
  assert.equal(
    h.last("layer-city-traffic").await_previous_end,
    undefined,
    "the rush hour must replace a renewal still waiting on the loop",
  );
});

test("after a renewal's reply is lost, the detail is sent in full", async (t) => {
  const h = harness(t);
  await h.show(skyline());
  const first = h.onBar().get("layer-city-traffic");
  h.accept(false);
  await h.advance(RENEW_MS + 2000);
  assert.equal(h.last("layer-city-traffic").await_previous_end, true, "the renewal whose reply was lost");
  h.accept(true);
  await h.advance(CLOCK_CYCLE_MS);
  assert.deepEqual(h.lastSent("layer-city-traffic"), first);
});

test("a detail whose lease ran out while the scene was covered is sent in full", async (t) => {
  const h = harness(t);
  await h.show(skyline());
  const first = h.onBar().get("layer-city-traffic");
  h.engine.pause(true);
  await h.advance(LEASE_MS + 1000);
  h.engine.pause(false);
  await h.advance();
  assert.deepEqual(h.last("layer-city-traffic"), first);
});

// Changing the scene.

/** The house on the fixture's night, dry, and with rain and fog added. */
const dry = () => sceneInput();
const wet = () => sceneInput({ weather: { rain: true, fog: true } });

test("a change of weather sends only the layers that changed", async (t) => {
  const h = harness(t);
  await h.show(dry());
  h.engine.request(wet());
  await h.advance();
  const sent = ids(h.draws.at(-1)!);
  assert.ok(sent.includes("layer-rain") && sent.includes("layer-fog"), sent.join(" "));
  assert.ok(!sent.includes("layer-leaves") && !sent.includes("layer-chimney"), sent.join(" "));
});

test("a change of weather retires the layers the new weather does not have", async (t) => {
  const h = harness(t);
  await h.show(dry());
  h.engine.request(wet());
  await h.advance();
  h.engine.request(dry());
  await h.advance();
  assert.equal(h.last("layer-rain").display_until, "1");
  assert.equal(h.onBar().has("layer-fog"), false);
});

/** The house as the moon sets: the fixture's night, with the moon below its horizon. */
const moonDown = () => sceneInput({ environment: { lunar: { elevation: -1, horizon: 0.125, arc: 0.5 } } });

test("moonset retires the moon and changes its light in the same draw", async (t) => {
  const h = harness(t);
  await h.show(sceneInput());
  const where = (element: { path?: string; section?: string }) => `${element.path}#${element.section}`;
  const lit = where(h.onBar().get("layer-light")!);
  h.engine.request(moonDown());
  await h.advance();
  assert.equal(h.last("layer-moon").display_until, "1");
  assert.ok(!h.onBar().has("layer-moon"));
  assert.notEqual(where(h.last("layer-light")), lit, "the moonless night's light");
});

test("moonset does not send the house again", async (t) => {
  const h = harness(t);
  await h.show(sceneInput());
  h.engine.request(moonDown());
  await h.advance();
  assert.ok(!ids(h.draws.at(-1)!).includes("layer-house"));
});

test("moonrise puts the moon and its light back over the same house", async (t) => {
  const h = harness(t);
  await h.show(sceneInput());
  const house = h.onBar().get("layer-house")!.path;
  const where = (element: { path?: string; section?: string }) => `${element.path}#${element.section}`;
  const lit = where(h.onBar().get("layer-light")!);
  h.engine.request(moonDown());
  await h.advance();
  h.engine.request(sceneInput());
  await h.advance();
  assert.ok(h.onBar().has("layer-moon"));
  assert.equal(where(h.onBar().get("layer-light")!), lit, "the moonlit night's light again");
  assert.equal(h.onBar().get("layer-house")!.path, house);
});

test("a draw whose reply was lost is put right when the weather changes back", async (t) => {
  const h = harness(t);
  await h.show(dry());
  const house = assetKey(h.onBar().get("layer-house")!);
  h.accept(false);
  h.engine.request(sceneInput({ weather: { rain: true } }));
  await h.advance();
  assert.notEqual(assetKey(h.onBar().get("layer-house")!), house, "the lost draw may have landed");
  h.accept(true);
  h.engine.request(dry());
  await h.advance();
  assert.equal(assetKey(h.onBar().get("layer-house")!), house);
  assert.equal(h.onBar().has("layer-rain"), false);
});

/** Each scene after the house in turn: the details it has, and those of the scene before it. */
const TOUR: { scene: SceneName; own: string[]; before: string[] }[] = [
  { scene: "forest", own: ["layer-campfire"], before: ["layer-house", "layer-yard", "layer-chimney"] },
  { scene: "skyline", own: ["layer-city", ...CITY_DETAILS], before: ["layer-forest", "layer-campfire", "layer-bunny"] },
  { scene: "house", own: ["layer-house", "layer-yard", "layer-chimney"], before: ["layer-city", ...CITY_DETAILS] },
];

/** Shows the house, then each scene of the tour, calling `check` once each is on the bar. */
async function tour(h: Harness, check: (stop: (typeof TOUR)[number], shown: Map<string, Drawn>) => void) {
  await h.show(sceneInput());
  for (const stop of TOUR) {
    h.engine.request(sceneInput({ scene: stop.scene }));
    await h.advance();
    // By layer, whatever name the element carries on the bar.
    check(stop, new Map([...h.onBar()].map(([id, element]) => [layerOf(id), element])));
  }
}

test("a change of scene draws the new scene's own details", async (t) => {
  const h = harness(t);
  await tour(h, ({ scene, own }, shown) => {
    for (const id of own) assert.ok(shown.has(id), `${id} in the ${scene}`);
  });
  assert.deepEqual(h.errors, []);
});

test("a change of scene retires every detail of the scene before it", async (t) => {
  const h = harness(t);
  await tour(h, ({ scene, before }, shown) => {
    for (const id of before) assert.ok(!shown.has(id), `${id} after changing to the ${scene}`);
  });
});

test("a layer whose section changes within its bank is sent again under the same id", async (t) => {
  const h = harness(t);
  await h.show(sceneInput());
  const before = h.onBar().get("layer-moon")!;
  // A waxing gibbous moon: another disc in the same bank as the full moon's.
  h.engine.request(sceneInput({ environment: { moonPhase: 11 } }));
  await h.advance();
  const after = h.onBar().get("layer-moon")!;
  assert.equal(before.path, after.path);
  assert.notEqual(before.section, after.section);
  assert.ok(ids(h.draws.at(-1)!).includes("layer-moon"));
});

/** A layer's name on the bar without the number the engine adds when it creates the layer anew. */
const layerOf = (id: string) => id.replace(/~\d+$/, "");
const visible = (element: Drawn) => element.display_until !== "1" && element.opacity !== 0;

/**
 * Asserts that, from draw `from` on, the named layers started again together:
 * one draw creates each of them afresh under a name new to the bar, out of
 * sight, while the ones they replace play on; a later draw shows them all, and
 * only then retires the ones they replace. The bar plays each animation on its
 * own timer, so only animations created in the same draw start in step. After
 * every draw each layer is on the bar, visible, exactly once.
 */
function startedTogether(h: ReturnType<typeof harness>, from: number, names: string[]): void {
  const before = new Set(h.draws.slice(0, from).flatMap((draw) => draw.elements.map((element) => element.id)));
  const created = h.draws.findIndex(
    (draw, index) =>
      index >= from &&
      names.every((name) => draw.elements.some((element) => layerOf(element.id) === name && !before.has(element.id))),
  );
  assert.ok(created >= 0, `one draw creates ${names.join(" and ")} afresh`);
  const fresh = h.draws[created].elements.filter((element) => names.includes(layerOf(element.id)));
  for (const element of fresh) {
    assert.equal(element.opacity, 0, `${element.id} is created out of sight`);
    assert.ok(!before.has(element.id), `${element.id} is new to the bar`);
  }
  // The firmware applies a draw element by element, so the pair is sent side by side.
  const at = fresh.map((element) => h.draws[created].elements.indexOf(element)).sort((a, b) => a - b);
  assert.equal(at.at(-1)! - at[0], fresh.length - 1, `${names.join(" and ")} are created side by side`);
  const shown = h.draws.findIndex(
    (draw, index) =>
      index > created &&
      fresh.every((element) => draw.elements.some((other) => other.id === element.id && visible(other))),
  );
  assert.ok(shown > created, "a later draw shows them all");
  // Shown as they play, not started again one by one, which could part them by a frame.
  for (const element of h.draws[shown].elements.filter((other) => fresh.some((f) => f.id === other.id))) {
    assert.equal(element.await_previous_end, true, `${element.id} is shown without starting again`);
  }
  const order = h.draws[shown].elements;
  const lastShown = Math.max(...fresh.map((element) => order.findIndex((other) => other.id === element.id)));
  order.forEach((element, index) => {
    if (element.display_until === "1" && names.includes(layerOf(element.id))) {
      assert.ok(index > lastShown, `${element.id} is retired only after its replacement is shown`);
    }
  });
  // A layer already showing never leaves the display, nor shows twice; one that
  // first appears with the pair shows from the draw that shows the pair.
  const onBar = new Map<string, Drawn>();
  const showingNow = (name: string) =>
    [...onBar.values()].filter((element) => layerOf(element.id) === name && visible(element)).length;
  let earlier = new Set<string>();
  h.draws.forEach((draw, index) => {
    for (const element of draw.elements) {
      if (element.display_until === "1") onBar.delete(element.id);
      else onBar.set(element.id, element);
    }
    if (index === from - 1) earlier = new Set(names.filter((name) => showingNow(name) === 1));
    if (index < from) return;
    for (const name of names) {
      const count = showingNow(name);
      if (earlier.has(name) || index >= shown) assert.equal(count, 1, `after draw ${index}, ${name} shows once`);
      else assert.ok(count <= 1, `after draw ${index}, ${name} shows at most once`);
    }
  });
}

test("a change of scene during fireworks starts the bursts again with the light they throw", async (t) => {
  const h = harness(t);
  await h.show(inputFor("FIREWORKS", "house"));
  await h.advance(3000);
  const from = h.draws.length;
  h.engine.request(inputFor("FIREWORKS", "grove"));
  await h.advance(3000);
  startedTogether(h, from, ["layer-fireworks", "layer-fireworks-glow"]);
});

test("fireworks that start with the scene start with the light they throw", async (t) => {
  const h = harness(t);
  await h.show(inputFor("MOONLIT", "house"));
  await h.advance(3000);
  const from = h.draws.length;
  h.engine.request(inputFor("FIREWORKS", "house"));
  await h.advance(3000);
  startedTogether(h, from, ["layer-fireworks", "layer-fireworks-glow"]);
});

test("a change in the campfire's light starts the fire again with it", async (t) => {
  const h = harness(t);
  const evening = (sun: number) => inputFor("MOONLIT", "forest", { hour: 20, sun });
  assert.equal(ref(planned(evening(-6), "campfire")), ref(planned(evening(-8), "campfire")), "the fire burns on");
  assert.notEqual(ref(planned(evening(-6), "lamplight")), ref(planned(evening(-8), "lamplight")), "its light changes");
  await h.show(evening(-6));
  await h.advance(3000);
  const from = h.draws.length;
  h.engine.request(evening(-8));
  await h.advance(3000);
  startedTogether(h, from, ["layer-campfire", "layer-lamplight"]);
});

test("when the campfire's light first shows, the fire starts again with it", async (t) => {
  const h = harness(t);
  const evening = (sun: number) => inputFor("MOONLIT", "forest", { hour: 20, sun });
  assert.ok(has(evening(-2), "campfire") && !has(evening(-2), "lamplight"), "the fire is lit before its light shows");
  await h.show(evening(-2));
  await h.advance(3000);
  const from = h.draws.length;
  h.engine.request(evening(-4));
  await h.advance(3000);
  startedTogether(h, from, ["layer-campfire", "layer-lamplight"]);
});

test("a change in the rain starts its lit drops again with it", async (t) => {
  const h = harness(t);
  const night = (tier: number) =>
    sceneInput({ scene: "house", weather: { rain: true, rain_tier: tier, cloud_frac: 1, humidity: 95 } });
  assert.notEqual(ref(planned(night(1), "rain")), ref(planned(night(2), "rain")), "heavier rain");
  await h.show(night(1));
  await h.advance(3000);
  const from = h.draws.length;
  h.engine.request(night(2));
  await h.advance(3000);
  startedTogether(h, from, ["layer-rain", "layer-lit-precipitation"]);
});

test("a pair started together plays on under its new names", async (t) => {
  const h = harness(t);
  const evening = (sun: number) => inputFor("MOONLIT", "forest", { hour: 20, sun });
  await h.show(evening(-6));
  await h.advance(3000);
  h.engine.request(evening(-8));
  await h.advance(3000);
  const from = h.draws.length;
  await h.advance(5 * 60_000);
  const later = h.draws.slice(from).flatMap((draw) => draw.elements);
  const pair = later.filter((element) => ["layer-campfire", "layer-lamplight"].includes(layerOf(element.id)));
  assert.ok(pair.length, "the pair is renewed");
  for (const element of pair) {
    assert.notEqual(element.display_until, "1", `${element.id} stays`);
    assert.equal(element.await_previous_end, true, `${element.id} is renewed without restarting`);
  }
});

test("a scene that cannot be prepared is reported as an error", async (t) => {
  const h = harness(t);
  h.engine.request(sceneInput({ weather: { temp_c: NaN } }));
  assert.equal(h.progress.at(-1)!.error, true);
  assert.deepEqual(
    h.errors.map((error) => (error as Error).message),
    ["Invalid scene data"],
  );
});

// A display that is busy, or slow to answer.

/** The engine with three scenes asked for, the last of them snowy, while the channel was busy. */
async function requestedWhileBusy(t: TestContext) {
  const h = harness(t);
  const available = t.mock.method(h.channel, "available", () => false);
  h.engine.request(sceneInput());
  h.engine.pause(false);
  h.engine.request(sceneInput({ weather: { rain: true } }));
  h.engine.request(sceneInput({ weather: { snow: true } }));
  await h.advance(10_000);
  return { h, available };
}

test("nothing is sent while the display channel is busy or backing off", async (t) => {
  const { h } = await requestedWhileBusy(t);
  assert.equal(h.draws.length, 0);
});

test("scenes asked for while the channel was busy stage and reveal only the latest", async (t) => {
  const { h, available } = await requestedWhileBusy(t);
  available.mock.mockImplementation(() => true);
  await h.advance(TICK_MS);
  assert.equal(h.draws.length, 2);
  assert.ok(h.onBar().has("layer-snow"));
  assert.ok(!h.onBar().has("layer-rain"));
});

/**
 * The engine with the clock's draw in flight, and the forest and then the
 * Skyline asked for meanwhile. Returns what answers that draw.
 */
async function scenesAskedForDuringDraw(h: Harness) {
  await h.show(sceneInput());
  const answer = h.holdNext();
  await h.advance(TEMPERATURE_FROM_MS);
  assert.deepEqual(ids(h.draws.at(-1)!), ["layer-clock"], "the clock's draw is in flight");
  h.engine.request(sceneInput({ scene: "forest" }));
  h.engine.request(sceneInput({ scene: "skyline" }));
  return answer;
}

test("a scene asked for while a draw is in flight waits for that draw", async (t) => {
  const h = harness(t);
  const answer = await scenesAskedForDuringDraw(h);
  assert.equal(h.draws.length, 3, "one draw at a time");
  answer(); // so that the engine can stop
});

test("a scene asked for while a draw is in flight is sent as soon as that draw is answered", async (t) => {
  const h = harness(t);
  const answer = await scenesAskedForDuringDraw(h);
  answer();
  await h.advance();
  assert.equal(h.draws.length, 5, "without waiting for the clock's next change");
  assert.ok(h.onBar().has("layer-city"), "the latest scene asked for");
  assert.ok(!h.onBar().has("layer-forest"));
  assert.deepEqual(h.errors, []);
});

/** The engine whose scene was withdrawn while its first draw was in flight, since accepted. */
async function withdrawnDuringDraw(t: TestContext) {
  const h = harness(t);
  const answer = h.holdNext();
  await h.show(sceneInput());
  h.engine.invalidate();
  answer();
  await h.advance();
  return h;
}

test("a scene withdrawn while its draw is in flight is not reported playing", async (t) => {
  const h = await withdrawnDuringDraw(t);
  assert.equal(h.progress.at(-1)!.ready, false);
});

test("a scene withdrawn while its draw is in flight leaves every layer of that draw to be retired", async (t) => {
  const h = await withdrawnDuringDraw(t);
  const removals = h.engine.retirements();
  assert.ok(removals.length >= 5, String(removals.length));
  assert.ok(removals.every((element) => element.display_until === "1"));
});

test("retirements the painter has had accepted are not handed over again", async (t) => {
  const h = await withdrawnDuringDraw(t);
  h.engine.retirements();
  h.engine.retired();
  assert.equal(h.engine.retirements().length, 0);
});

test("once the withdrawn layers are retired, the next scene asked for is drawn in full", async (t) => {
  const h = await withdrawnDuringDraw(t);
  // The painter's next draw takes the withdrawn layers down.
  h.engine.retirements();
  h.engine.retired();
  const draws = h.draws.length;
  h.engine.request(sceneInput());
  await h.advance();
  assert.equal(h.draws.length, draws + 2);
  assert.ok(h.draws.at(-1)!.elements.length >= 5);
  assert.ok(h.progress.at(-1)!.ready);
});

/** The engine whose first draw was answered only after the forest had been asked for. */
async function answeredAfterForest(t: TestContext) {
  const h = harness(t);
  const answer = h.holdNext();
  await h.show(sceneInput());
  h.engine.request(sceneInput({ scene: "forest" }));
  answer();
  await h.settle();
  return h;
}

test("a draw answered after a newer scene was asked for does not report the newer one in place", async (t) => {
  const h = await answeredAfterForest(t);
  assert.equal(h.progress.at(-1)!.settled, false, "the forest has not been drawn yet");
});

test("the newer scene is reported in place once its own draw is answered", async (t) => {
  const h = await answeredAfterForest(t);
  await h.advance();
  assert.equal(h.progress.at(-1)!.settled, true);
});

test("a late visible update cannot report a newer scene settled", async (t) => {
  const h = harness(t);
  await h.show(sceneInput());
  assert.equal(h.progress.at(-1)!.settled, true);
  const answer = h.holdNext();
  await h.show(sceneInput({ weather: { temp_c: 11 } }));
  h.engine.request(sceneInput({ scene: "forest" }));
  answer();
  await h.settle();
  assert.equal(h.progress.at(-1)!.settled, false, "only the older scene's visible update was accepted");
  await h.advance();
  assert.equal(h.progress.at(-1)!.settled, true, "the forest settles after its own visible draw");
});

// Shooting stars.

test("a shooting star is drawn at once, without waiting for the clock's next change", async (t) => {
  const h = harness(t);
  await h.show(sceneInput());
  assert.equal(h.engine.meteor(), true);
  await h.advance();
  assert.ok(ids(h.draws.at(-1)!).includes("layer-meteor"));
});

/** The engine with a shooting star on the bar and a menu just covering it. */
async function shootingStarCovered(t: TestContext) {
  const h = harness(t);
  await h.show(sceneInput());
  h.engine.meteor();
  await h.advance();
  h.engine.pause(true);
  return h;
}

test("covering the scene takes a playing shooting star down", async (t) => {
  const h = await shootingStarCovered(t);
  const retirements = h.engine.retirements();
  assert.ok(retirements.some((element) => element.id === "layer-meteor" && element.display_until === "1"));
});

test("a shooting star taken down by a cover is not sent again while the cover stays", async (t) => {
  const h = await shootingStarCovered(t);
  h.engine.retirements();
  h.engine.retired();
  const draws = h.draws.length;
  await h.advance(180_000);
  assert.equal(h.draws.length, draws);
});

test("a shooting star taken down again while the painter's draw is in flight stays queued for retirement", async (t) => {
  const h = harness(t);
  await h.show(sceneInput());
  assert.equal(h.engine.meteor(), true);
  await h.advance();
  // A menu covers the scene, and the painter's draw takes the meteor down.
  h.engine.pause(true);
  h.engine.retirements();
  // Before that draw is answered, the menu closes, a second meteor is drawn,
  // and another menu covers it.
  h.engine.pause(false);
  assert.equal(h.engine.meteor(), true);
  await h.advance();
  h.engine.pause(true);
  h.engine.retired();
  assert.deepEqual(
    h.engine.retirements().map((element) => element.id),
    ["layer-meteor"],
    "the second meteor is still on the bar",
  );
});

test("a shooting star played again is not retired along with the one before it", async (t) => {
  const h = harness(t);
  await h.show(sceneInput());
  assert.equal(h.engine.meteor(), true);
  await h.advance();
  // A menu covers the first meteor and closes again before the painter has drawn.
  h.engine.pause(true);
  h.engine.pause(false);
  assert.equal(h.engine.meteor(), true);
  assert.deepEqual(
    h.engine.retirements().map((element) => element.id),
    [],
    "the painter's next draw would take the new meteor down",
  );
});

test("the first shooting star comes by itself twenty minutes in, with the shortest gap", async (t) => {
  const h = harness(t, () => 0);
  await h.show(sceneInput());
  await h.advance(20 * MINUTE - TICK_MS);
  assert.equal(h.timesShown("layer-meteor"), 0, "not before the gap has passed");
  await h.advance(TICK_MS);
  assert.equal(h.timesShown("layer-meteor"), 1);
});

test("the first shooting star comes by itself within the hour, with the longest gap", async (t) => {
  const h = harness(t, () => 0.99999);
  await h.show(sceneInput());
  await h.advance(59 * MINUTE);
  assert.equal(h.timesShown("layer-meteor"), 0, "not before the gap has passed");
  await h.advance(MINUTE);
  assert.equal(h.timesShown("layer-meteor"), 1);
});

test("a stopped engine sends nothing more, even when ticked", async (t) => {
  const h = harness(t);
  await h.show(sceneInput());
  assert.ok(h.pendingTimers() > 1, "the engine has scheduled work besides the harness tick");
  await h.engine.stop();
  assert.equal(h.pendingTimers(), 1, "only the harness tick remains; no engine timer keeps the runtime alive");
  const draws = h.draws.length;
  await h.advance(HOUR);
  h.engine.tick(Date.now());
  assert.equal(h.draws.length, draws);
});

// Lightning.

/** The engine one tick into a thunderstorm over `scene`, its first strike drawn. */
async function struck(t: TestContext, scene: SceneName = "house", random: () => number = () => 0) {
  const h = harness(t, random);
  await h.show(storm(scene));
  await h.advance(TICK_MS);
  return h;
}

test("lightning strikes by itself at the first tick of a thunderstorm", async (t) => {
  const h = await struck(t);
  assert.ok(h.last("layer-lightning"));
});

test("a lightning strike plays behind the ground", async (t) => {
  const h = await struck(t);
  const ground = h.lastSent("layer-yard");
  assert.ok(ground, "the yard was drawn");
  assert.ok(h.last("layer-lightning").z_index! < ground.z_index!, "the ground stands in front of the flash");
});

test("a lightning strike plays once, not in a loop", async (t) => {
  const h = await struck(t);
  assert.equal(h.last("layer-lightning").loop, false);
});

test("no shooting star crosses a thunderstorm", async (t) => {
  const h = harness(t);
  await h.show(storm());
  assert.equal(h.engine.meteor(), false);
});

test("a strike in progress is taken down when the storm passes", async (t) => {
  const h = await struck(t);
  h.engine.request(sceneInput());
  await h.advance();
  assert.equal(h.lastSent("layer-lightning")?.display_until, "1");
  assert.equal(h.onBar().has("layer-lightning"), false);
});

test("no lightning strikes once the storm has passed", async (t) => {
  const h = await struck(t);
  h.engine.request(sceneInput());
  await h.advance();
  assert.equal(h.engine.lightning(), false);
});

test("a strike is taken down when its two seconds are up", async (t) => {
  const h = await struck(t);
  assert.ok(h.last("layer-lightning"), "the strike is drawn at the first tick");
  const queued = () => h.engine.retirements().some((element) => element.id === "layer-lightning");
  await h.advance(TICK_MS);
  assert.equal(queued(), false, "a second in");
  await h.advance(TICK_MS);
  assert.equal(queued(), true, "two seconds in");
});

test("the same strike twice in a row is drawn each time", async (t) => {
  const h = harness(t, () => 0); // always the first variant, after the shortest gap
  await h.show(storm());
  await h.advance(12_000);
  assert.equal(h.timesShown("layer-lightning"), 3, "at 1, 6 and 11 seconds, though each is identical to the last");
});

test("with the shortest gaps, an ordinary storm strikes six times in thirty seconds", async (t) => {
  const h = harness(t, () => 0);
  await h.show(storm());
  await h.advance(30_000);
  assert.equal(h.timesShown("layer-lightning"), 6, "every five seconds");
});

test("with the shortest gaps, a severe storm strikes ten times in thirty seconds, about twice as often", async (t) => {
  const h = harness(t, () => 0);
  await h.show(storm("house", true));
  await h.advance(30_000);
  assert.equal(h.timesShown("layer-lightning"), 10, "every 3 s: the 2.5 s gap rounds up to the next one-second tick");
});

test("a strike at night lights the scene, starting in the same draw as the strike", async (t) => {
  const h = await struck(t);
  const draw = h.draws.findLast((candidate) => ids(candidate).includes("layer-lightning"))!;
  assert.ok(ids(draw).includes("layer-lightning-light"), "its light starts with it");
  const light = h.last("layer-lightning-light");
  assert.equal(light.loop, false);
  // The first strike variant is a bright one; the House has no snow and the storm wets it.
  assert.equal(assetKey(light), ref(packagedAsset("lhb", [0, 1, 0])));
  assert.ok(light.z_index! > Z.lamplight && light.z_index! < Z.traffic, "over the lamps, under the traffic");
});

test("a daytime strike leaves the scene's light alone", async (t) => {
  const h = harness(t, () => 0);
  await h.show(withEnvironment(storm(), { solarElevation: 30 }));
  await h.advance(TICK_MS);
  assert.ok(h.last("layer-lightning"));
  assert.equal(h.lastSent("layer-lightning-light"), undefined);
});

test("a strike's light is taken down with the strike", async (t) => {
  const h = await struck(t);
  await h.advance(2 * TICK_MS);
  const queued = h.engine.retirements().map((element) => element.id);
  assert.ok(queued.includes("layer-lightning") && queued.includes("layer-lightning-light"), queued.join());
});

test("over the lake a strike is drawn in front of the water", async (t) => {
  const h = await struck(t, "lakefront", () => 0.99);
  const strike = h.lastSent("layer-lightning-water");
  const water = h.lastSent("layer-lakefront");
  assert.ok(strike && water, "both were drawn");
  assert.ok(strike.z_index! > water.z_index!);
});

test("over the lake a strike is drawn under an id of its own", async (t) => {
  const h = await struck(t, "lakefront", () => 0.99);
  assert.ok(h.lastSent("layer-lightning-water"));
  assert.equal(h.lastSent("layer-lightning"), undefined);
});

test("a strike that starts while a draw is in flight is sent as soon as that draw is answered", async (t) => {
  const h = harness(t, () => 0);
  h.answerAfter(80);
  h.engine.request(storm());
  h.engine.pause(false);
  await h.advance(); // the scene's draw is now in flight
  assert.equal(h.engine.lightning(), true);
  await h.advance(80); // it is answered, and the strike follows at once, not at the clock's next change
  assert.ok(ids(h.draws.at(-1)!).includes("layer-lightning"), JSON.stringify(h.draws.map(ids)));
  await h.advance(160); // staging and the visible strike both finish before the engine stops
});

// The owl is an occasional glimpse, not a looping piece of scenery.

test("the owl first appears after three minutes, dimmed, for one eight-second sequence", async (t) => {
  const h = harness(t, () => 0);
  await h.show(sceneInput({ scene: "forest" }));
  await h.advance(3 * MINUTE - TICK_MS);
  assert.equal(h.timesShown("layer-owl"), 0);
  await h.advance(TICK_MS);
  const owl = h.lastSent("layer-owl")!;
  assert.ok(owl);
  assert.equal(owl.loop, false);
  assert.equal(owl.timeout, 8);
  assert.equal((owl as Drawn & { opacity: number }).opacity, 40);
  assert.ok(owl.z_index! > h.lastSent("layer-forest")!.z_index!);
  await h.advance(7000);
  assert.ok(h.onBar().has("layer-owl"), "the blink sequence is allowed to finish");
  await h.advance(5000);
  assert.equal(h.onBar().has("layer-owl"), false, "the eyes are explicitly retired as well as leased");
  await h.advance(3 * MINUTE - 12_000 - TICK_MS);
  assert.equal(h.timesShown("layer-owl"), 1, "no repeat before the next gap");
  await h.advance(TICK_MS);
  assert.equal(h.timesShown("layer-owl"), 2, "the same section can play again after retirement");
});

test("the owl's longest random gap is six minutes", async (t) => {
  const h = harness(t, () => 0.99999);
  await h.show(sceneInput({ scene: "forest" }));
  await h.advance(6 * MINUTE - TICK_MS);
  assert.equal(h.timesShown("layer-owl"), 0);
  await h.advance(TICK_MS);
  assert.equal(h.timesShown("layer-owl"), 1);
});

test("changing scene takes the owl down even when its in-flight draw reply is refused", async (t) => {
  const h = harness(t, () => 0);
  await h.show(sceneInput({ scene: "forest" }));
  await h.advance(3 * MINUTE - TICK_MS);
  const answer = h.holdNext();
  await h.advance(TICK_MS);
  assert.ok(h.onBar().has("layer-owl"), "a refused reply might still have drawn the eyes");
  h.engine.request(sceneInput({ scene: "house" }));
  answer(false);
  await h.settle();
  await h.advance();
  assert.equal(h.onBar().has("layer-owl"), false);
});

test("covering the forest retires the owl and prevents further appearances while covered", async (t) => {
  const h = harness(t, () => 0);
  await h.show(sceneInput({ scene: "forest" }));
  await h.advance(3 * MINUTE);
  h.engine.pause(true);
  assert.ok(h.engine.retirements().some((element) => element.id === "layer-owl" && element.display_until === "1"));
  h.engine.retired();
  const count = h.timesShown("layer-owl");
  await h.advance(6 * MINUTE);
  assert.equal(h.timesShown("layer-owl"), count);
});

test("a precomposed day changes one resident animation section without clock or weather traffic", async (t) => {
  const h = harness(t);
  const sample = { path: "appmeta/ui/tutorial.anim", section: "0" };
  await h.show(sample);
  assert.deepEqual(ids(h.draws.at(-1)!), ["layer-preview"]);
  const first = h.last("layer-preview");
  assert.equal(first.path, sample.path);
  assert.equal(first.section, "0");
  const answer = h.holdNext();
  await h.show({ ...sample, section: "2" });
  assert.equal(h.progress.at(-1)!.settled, false, "a submitted section is not yet accepted");
  assert.deepEqual(ids(h.draws.at(-1)!), [first.id], "reuse the same bank and native widget");
  assert.equal(h.last(first.id).section, "2");
  assert.equal(h.last(first.id).await_previous_end, undefined, "change immediately instead of waiting eight seconds");
  answer();
  await h.settle();
  assert.equal(h.progress.at(-1)!.settled, true);
  const sent = h.draws.length;
  await h.advance(2 * CLOCK_CYCLE_MS);
  assert.equal(h.draws.length, sent, "the baked clock does not alternate with real temperatures");
  assert.equal(h.engine.meteor(), false);
  assert.equal(h.engine.lightning(), false);
  await h.advance(RENEW_MS);
  assert.equal(h.lastSent(first.id)!.await_previous_end, true, "renew without restarting the sample");
  assert.deepEqual([...h.onBar().keys()], [first.id]);
});

test("switching between live weather and a precomposed sample retires all old scenery and effects", async (t) => {
  const h = harness(t);
  await h.show(storm());
  h.engine.lightning();
  await h.advance(0);
  assert.ok(h.onBar().has("layer-clock"));
  await h.show({ path: "appmeta/ui/tutorial.anim", section: "3" });
  assert.deepEqual([...h.onBar().keys()], ["layer-preview"]);
  await h.show(sceneInput());
  assert.ok(!h.onBar().has("layer-preview"));
  assert.ok(h.onBar().has("layer-clock"));
  assert.equal(h.progress.at(-1)!.settled, true);
});

test("new widgets stay invisible until creation is acknowledged, and ready waits for the visible draw", async (t) => {
  const h = harness(t);
  const created = h.holdNext();
  await h.show(sceneInput());
  await h.advance(1000);
  assert.equal(h.draws.length, 1, "no visible update before the creation reply");
  assert.ok(h.draws[0].elements.every((element) => element.opacity === 0));
  assert.equal(h.progress.at(-1)!.ready, false);
  created();
  const revealed = h.holdNext();
  await h.advance();
  assert.equal(h.draws.length, 2);
  assert.ok(h.draws[1].elements.every((element) => element.opacity !== 0));
  assert.equal(h.progress.at(-1)!.settled, false, "invisible preparation is not a finished scene");
  revealed();
  await h.advance();
  assert.equal(h.progress.at(-1)!.ready, true);
  assert.equal(h.progress.at(-1)!.settled, true);
});

test("an unconfirmed creation is repeated invisibly before any visible update", async (t) => {
  const h = harness(t);
  h.accept(false);
  await h.show(sceneInput());
  h.accept(true);
  await h.advance(CLOCK_CYCLE_MS);
  assert.ok(h.draws[0].elements.every((element) => element.opacity === 0));
  assert.ok(
    h.draws[1].elements.every((element) => element.opacity === 0),
    "a lost or refused reply is not proof that the widgets exist",
  );
  assert.ok(h.draws[2].elements.every((element) => element.opacity !== 0));
  assert.equal(h.progress.at(-1)!.settled, true);
});

test("widgets whose leases expired under a menu are created invisibly again", async (t) => {
  const h = harness(t);
  await h.show(sceneInput());
  h.engine.pause(true);
  await h.advance(LEASE_MS);
  const before = h.draws.length;
  h.engine.pause(false);
  await h.advance();
  const resumed = h.draws.slice(before);
  assert.equal(resumed.length, 2);
  assert.ok(resumed[0].elements.every((element) => element.opacity === 0));
  assert.ok(resumed[1].elements.every((element) => element.opacity !== 0));
  assert.equal(h.progress.at(-1)!.settled, true);
});
