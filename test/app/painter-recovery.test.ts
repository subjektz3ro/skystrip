// SPDX-License-Identifier: GPL-2.0-or-later
// Painter recovery through the real display channel: firmware refusals, lost
// replies, delayed application and leases. All network and time are controlled.
import assert from "node:assert/strict";
import test from "node:test";
import type { TestContext } from "node:test";
import { AlertPresenter } from "../../shared/alerts/presenter.ts";
import { createPainter } from "../../shared/app/painter.ts";
import { background, label } from "../../shared/app/screens/parts.ts";
import { DisplayChannel, LEASE_SECONDS } from "../../shared/display/channel.ts";
import type { Element } from "../../shared/display/channel.ts";
import { SceneEngine } from "../../shared/scene/engine.ts";
import { deferred } from "../helpers/app.ts";
import type { Draw, Drawn } from "../helpers/app.ts";
import { fakeClock } from "../helpers/clock.ts";
import { screenFixtures } from "../helpers/ui-fixtures.ts";

const START = 1_000_000;
const EVENT = "Tornado Warning";
const EXPIRY = "UNTIL 5:30 PM";

/** A small screen whose widgets can be replaced independently. */
const page = (text: string): Element[] => [background("back"), label("title", text, 0, 8, "front")];

function harness(t: TestContext) {
  const clock = fakeClock(t, START);
  const address = Object.getOwnPropertyDescriptor(globalThis, "__BUSY_ADDR__");
  Object.defineProperty(globalThis, "__BUSY_ADDR__", { value: "localhost", configurable: true });
  t.after(() => {
    if (address) Object.defineProperty(globalThis, "__BUSY_ADDR__", address);
    else Reflect.deleteProperty(globalThis, "__BUSY_ADDR__");
  });
  const draws: Draw[] = [];
  const errors: unknown[] = [];
  const visible = new Map<string, Drawn & { until: number }>();
  const expire = () => {
    for (const [id, element] of visible) if (element.until <= Date.now()) visible.delete(id);
  };
  const apply = (draw: Draw) => {
    expire();
    for (const element of draw.elements) {
      if (element.display_until === "1") visible.delete(element.id);
      else visible.set(element.id, { ...element, until: Date.now() + (element.timeout ?? LEASE_SECONDS) * 1000 });
    }
  };
  let respond = async (draw: Draw): Promise<Response> => {
    apply(draw);
    return new Response("{}");
  };
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    assert.equal(url, "http://localhost/api/display/draw");
    assert.equal(typeof options.body, "string");
    const draw: Draw = JSON.parse(options.body as string);
    draws.push(draw);
    if (!draw.elements.length) {
      return new Response('{"error":"Elements array is empty"}', { status: 400 });
    }
    return respond(draw);
  });
  const channel = new DisplayChannel((error) => errors.push(error));
  const engine = new SceneEngine(
    "test",
    channel,
    () => {},
    (error) => errors.push(error),
  );
  t.after(() => engine.stop());
  const warning = new AlertPresenter();
  let elements = page("NOW");
  const painter = createPainter({
    application: "test",
    channel,
    engine,
    warning,
    view: () => ({ elements, layout: "" }),
    renewalHold: () => 0,
    stopped: () => false,
    logError: (error) => errors.push(error),
  });
  return {
    clock,
    channel,
    painter,
    warning,
    draws,
    errors,
    apply,
    setView(next: Element[]) {
      elements = next;
    },
    reply(next: typeof respond) {
      respond = next;
    },
    async paint() {
      painter.request();
      await painter.settled();
    },
    visible() {
      expire();
      return [...visible.values()];
    },
  };
}

for (const acknowledged of [true, false]) {
  test(`a ${acknowledged ? "dismissed" : "visible"} warning reminder keeps the display usable`, async (t) => {
    const h = harness(t);
    h.setView(page("NOW: Scrolling report must not restart."));
    h.warning.update(EVENT, EXPIRY, acknowledged);
    await h.paint();
    if (!acknowledged) {
      // A frame near the LED deadline makes the next frame later than the LED.
      await h.clock.advance(4900);
      await h.paint();
      await h.clock.advance(100);
    } else {
      await h.clock.advance(5000);
    }
    const before = h.draws.length;
    await h.paint();
    assert.ok(h.draws.length > before, "a reminder actually reaches the endpoint");
    const reminder = h.draws.at(-1)!;
    assert.equal(reminder.led_notification_color, "#FF2222FF");
    assert.deepEqual(h.errors, [], "the LED reminder must not cause a firmware refusal");
    assert.ok(h.channel.available(true), "the next user action can draw immediately");
    assert.ok(
      reminder.elements.every((element) => element.type !== "text"),
      "scrolling text is not restarted",
    );
  });
}

for (const sceneFailedFirst of [false, true]) {
  test(
    sceneFailedFirst
      ? "a menu requested during scene backoff stays scheduled"
      : "menu retries during backoff do not retain widgets that were never sent",
    async (t) => {
      const h = harness(t);
      const refuse = async () => new Response('{"error":"Temporary outage"}', { status: 503 });
      if (sceneFailedFirst) {
        h.reply(refuse);
        await h.channel.draw(JSON.stringify({ elements: [background("back")] }));
      } else {
        await h.paint();
        h.reply(refuse);
      }
      h.setView(screenFixtures().fixtures["search-typed"]);
      await h.paint();
      const before = h.draws.length;
      const attempted = new Set(h.draws.flatMap((draw) => draw.elements.map((element) => element.id)));
      for (let second = 0; second < 4; second++) {
        await h.clock.advance(1000);
        await h.paint();
      }
      assert.equal(h.draws.length, before, "backoff prevents a network attempt");
      h.setView(page("LATEST"));
      h.reply(async (draw) => {
        h.apply(draw);
        return new Response("{}");
      });
      await h.clock.advance(1000);
      assert.equal(h.painter.due(Date.now()), true, "the app tick must retry when backoff ends");
      await h.paint();
      assert.ok(h.draws.length > before);
      for (const element of h.draws[before].elements) {
        if (element.display_until === "1") {
          assert.ok(attempted.has(element.id), `cannot need retirement for never-sent ${element.id}`);
        }
      }
      assert.ok(
        h.visible().some((element) => element.text === "LATEST"),
        "recovery restores the latest intent",
      );
    },
  );
}

test("repeated applied draws with lost replies leave no old labels after recovery", async (t) => {
  const h = harness(t);
  const rows = (text: string) => [
    background("back"),
    ...Array.from({ length: 10 }, (_, i) => label("row" + i, text, 0, i * 7, "back")),
  ];
  let recovered = false;
  h.setView(rows("OLD"));
  h.reply(async (draw) => {
    h.apply(draw);
    if (!recovered) throw new Error("Reply lost after draw");
    return new Response("{}");
  });
  const tick = setInterval(() => {
    if (h.painter.due(Date.now())) h.painter.request();
  }, 1000);
  t.after(() => clearInterval(tick));
  await h.paint();
  await h.clock.advance(130_000);
  h.setView(rows("NEW"));
  recovered = true;
  await h.paint();
  await h.clock.advance(25_000);
  const texts = h.visible().filter((element) => element.type === "text");
  assert.equal(texts.length, 10);
  assert.ok(
    texts.every((element) => element.text === "NEW"),
    "renewed old widgets cannot outlive recovery",
  );
});

test("an accepted draw's lease is measured from possible application, not request start", async (t) => {
  const h = harness(t);
  h.setView([background("back"), label("old", "OLD", 0, 0, "front")]);
  const response = deferred<Response>();
  h.reply(() => response.promise);
  h.painter.request();
  await h.clock.advance(4000);
  h.apply(h.draws[0]);
  response.resolve(new Response("{}"));
  await h.painter.settled();
  // At 121 s, firmware still holds the old widget until 124 s.
  await h.clock.advance(117_000);
  h.reply(async (draw) => {
    h.apply(draw);
    return new Response("{}");
  });
  h.setView([background("back"), label("new", "NEW", 0, 8, "front")]);
  await h.paint();
  assert.ok(h.visible().some((element) => element.text === "NEW"));
  assert.ok(h.visible().every((element) => element.text !== "OLD"));
});

test("warning retirement survives a delayed application, lost reply and failed retry", async (t) => {
  const h = harness(t);
  const response = deferred<Response>();
  let requests = 0;
  h.reply(async (draw) => {
    if (++requests === 1) return response.promise;
    if (requests === 2) throw new Error("Connection closed");
    h.apply(draw);
    return new Response("{}");
  });
  h.warning.update(EVENT, EXPIRY, false);
  h.painter.request();
  await h.clock.advance(4000);
  h.apply(h.draws[0]);
  h.warning.update(EVENT, EXPIRY, true);
  h.painter.request();
  await h.clock.advance(1000);
  response.reject(new Error("Inactivity timeout"));
  await h.painter.settled();
  await h.clock.advance(5000);
  await h.paint(); // First retry at 10 s fails; the next is due at 20 s.
  await h.clock.advance(10_000);
  await h.paint();
  assert.equal(Date.now(), START + 20_000);
  assert.ok(
    h.visible().every((element) => element.id !== "weather-alert"),
    "the actual card lease ends at 24 s",
  );
});
