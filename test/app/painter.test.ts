// SPDX-License-Identifier: GPL-2.0-or-later
// The painter on its own: a view the test changes, a display that records
// each request, and a clock that only the test moves.
import assert from "node:assert/strict";
import test from "node:test";
import type { TestContext } from "node:test";
import { AlertPresenter } from "../../shared/alerts/presenter.ts";
import { createPainter } from "../../shared/app/painter.ts";
import { DisplayChannel, LEASE_MS, LEASE_SECONDS, RENEW_MS, retirement } from "../../shared/display/channel.ts";
import type { Element } from "../../shared/display/channel.ts";
import { SceneEngine } from "../../shared/scene/engine.ts";
import type { Draw } from "../helpers/app.ts";

/** How long the painter waits before repeating a draw the bar did not accept. */
const REFUSED_RETRY_MS = 1000;
/** How long before a lease runs out the painter renews it at the latest. */
const LEASE_MARGIN_MS = 5000;

/** One line of text at row `y` of the front display. */
function line(id: string, text: string, y = 0): Element {
  return { id, type: "text", text, x: 0, y, display: "front", font: "small", color: "#FFFFFFFF" };
}

function harness(t: TestContext) {
  t.mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 0, 1) });
  const errors: unknown[] = [];
  const report = (error: unknown) => errors.push(error);
  const channel = new DisplayChannel(report);
  const draws: Draw[] = [];
  let accepting = true;
  t.mock.method(channel, "draw", async (body: string) => {
    draws.push(JSON.parse(body));
    return accepting;
  });
  // A real engine with no scene: it has nothing to retire and nothing to draw.
  const engine = new SceneEngine("test", channel, () => {}, report);
  let elements: Element[] = [];
  let builds = 0;
  let hold = 0;
  let stopped = false;
  const painter = createPainter({
    application: "test",
    channel,
    engine,
    warning: new AlertPresenter(),
    view: () => {
      builds++;
      return { elements, layout: "" };
    },
    renewalHold: () => hold,
    stopped: () => stopped,
    logError: report,
  });
  return {
    painter,
    engine,
    draws,
    errors,
    /** Shows `view` and waits until the painter has nothing more to send for now. */
    async show(view: Element[]) {
      elements = view;
      painter.request();
      await painter.settled();
    },
    /** How many times the painter has built the view. */
    builds: () => builds,
    /**
     * Shows `view` with several requests in the same turn, as a handler that
     * redraws and is then redrawn.
     */
    async showRequestedTwice(view: Element[]) {
      elements = view;
      painter.request();
      painter.request();
      await painter.settled();
    },
    wait: (ms: number) => t.mock.timers.tick(ms),
    setHold(until: number) {
      hold = until;
    },
    accept(accept: boolean) {
      accepting = accept;
    },
    stop() {
      stopped = true;
    },
  };
}

/** The ids a draw sends, and the ids it retires. */
function sent(draw: Draw) {
  return {
    drawn: draw.elements.filter((element) => element.display_until !== "1").map((element) => element.id),
    retired: draw.elements.filter((element) => element.display_until === "1").map((element) => element.id),
  };
}

test("the first paint sends every widget once, each with a lease", async (t) => {
  const h = harness(t);
  await h.show([line("title", "SETTINGS"), line("value", "Celsius", 8)]);
  assert.equal(h.draws.length, 1);
  assert.deepEqual(
    h.draws[0].elements.map((element) => [element.text, element.timeout]),
    [
      ["SETTINGS", LEASE_SECONDS],
      ["Celsius", LEASE_SECONDS],
    ],
  );
  assert.deepEqual(h.errors, []);
});

test("requests made in the same turn are drawn from one build of the view", async (t) => {
  const h = harness(t);
  await h.showRequestedTwice([line("title", "SETTINGS")]);
  assert.equal(h.builds(), 1);
  assert.equal(h.draws.length, 1);
});

test("an unchanged view is not sent again", async (t) => {
  const h = harness(t);
  await h.show([line("title", "SETTINGS")]);
  await h.show([line("title", "SETTINGS")]);
  assert.equal(h.draws.length, 1);
});

test("changed text is sent to the widget already on the bar, and nothing else is", async (t) => {
  const h = harness(t);
  await h.show([line("title", "SETTINGS"), line("value", "Celsius", 8)]);
  const value = h.draws[0].elements[1].id;
  await h.show([line("title", "SETTINGS"), line("value", "Fahrenheit", 8)]);
  assert.equal(h.draws.length, 2);
  assert.deepEqual(
    h.draws[1].elements.map((element) => [element.id, element.text]),
    [[value, "Fahrenheit"]],
  );
});

test("a widget that moved is drawn under a new id and the old one is retired in the same draw", async (t) => {
  const h = harness(t);
  await h.show([line("title", "SETTINGS"), line("value", "Celsius", 8)]);
  const [title, value] = h.draws[0].elements.map((element) => element.id);
  await h.show([line("title", "SETTINGS"), line("value", "Celsius", 16)]);
  const { drawn, retired } = sent(h.draws[1]);
  assert.deepEqual(retired, [value]);
  assert.equal(drawn.length, 1);
  assert.ok(drawn[0] !== value && drawn[0] !== title, "the firmware ignores a new position for an existing id");
});

test("a widget that left the view is retired", async (t) => {
  const h = harness(t);
  await h.show([line("title", "SETTINGS"), line("value", "Celsius", 8)]);
  const value = h.draws[0].elements[1].id;
  await h.show([line("title", "SETTINGS")]);
  assert.deepEqual(sent(h.draws[1]), { drawn: [], retired: [value] });
});

test("every widget's lease is renewed after a minute, and not before", async (t) => {
  const h = harness(t);
  const view = [line("title", "SETTINGS"), line("value", "Celsius", 8)];
  await h.show(view);
  const ids = sent(h.draws[0]).drawn;
  h.wait(RENEW_MS - 1);
  assert.equal(h.painter.due(Date.now()), false);
  await h.show(view);
  assert.equal(h.draws.length, 1, "nothing to send yet");
  h.wait(1);
  assert.equal(h.painter.due(Date.now()), true);
  await h.show(view);
  assert.deepEqual(sent(h.draws[1]), { drawn: ids, retired: [] }, "the same widgets, all of them");
});

test("a draw made during a renewal hold puts off the renewal that was coming up", async (t) => {
  const h = harness(t);
  await h.show([line("summary", "Settings")]);
  // Five seconds before the renewal, a report page opens and asks not to be disturbed for fifteen.
  h.wait(RENEW_MS - 5000);
  h.setHold(Date.now() + 15_000);
  await h.show([line("summary", "NOW: 50F, feels 46F. Clear.")]);
  assert.equal(h.draws.length, 2);
  h.wait(5000);
  assert.equal(h.painter.due(Date.now()), false, "the renewal that was due now would restart the scrolling text");
  h.wait(RENEW_MS - 5000 - 1);
  assert.equal(h.painter.due(Date.now()), false);
  h.wait(1);
  assert.equal(h.painter.due(Date.now()), true, "a full period after the page was drawn");
});

test("a renewal hold longer than a renewal period lasts until its own end", async (t) => {
  const h = harness(t);
  await h.show([line("summary", "Settings")]);
  const until = Date.now() + RENEW_MS + 30_000;
  h.setHold(until);
  await h.show([line("summary", "A long page of scrolling text")]);
  h.wait(RENEW_MS + 30_000 - 1);
  assert.equal(h.painter.due(Date.now()), false);
  h.wait(1);
  assert.equal(Date.now(), until);
  assert.equal(h.painter.due(Date.now()), true);
});

test("a renewal hold longer than a lease still lets every lease be renewed before it runs out", async (t) => {
  const h = harness(t);
  await h.show([line("summary", "Settings")]);
  h.setHold(Date.now() + LEASE_MS + 60_000);
  await h.show([line("summary", "A page that stays up longer than a lease")]);
  h.wait(LEASE_MS - LEASE_MARGIN_MS);
  assert.equal(h.painter.due(Date.now()), true);
});

test("a draw made during a renewal hold sends every widget, not only the one that changed", async (t) => {
  const h = harness(t);
  await h.show([line("title", "REPORT"), line("summary", "Settings", 8)]);
  const title = sent(h.draws[0]).drawn[0];
  h.setHold(Date.now() + 15_000);
  await h.show([line("title", "REPORT"), line("summary", "NOW: 50F, feels 46F. Clear.", 8)]);
  assert.ok(sent(h.draws[1]).drawn.includes(title), "the unchanged title's lease is renewed with the page");
});

test("without a hold, a draw between renewals leaves the next renewal where it was", async (t) => {
  const h = harness(t);
  await h.show([line("value", "Celsius")]);
  h.wait(RENEW_MS - 5000);
  await h.show([line("value", "Fahrenheit")]);
  h.wait(5000);
  assert.equal(h.painter.due(Date.now()), true);
});

test("a draw the bar did not accept is repeated a second later with the same widgets", async (t) => {
  const h = harness(t);
  h.accept(false);
  await h.show([line("title", "SETTINGS")]);
  assert.equal(h.draws.length, 1);
  const doubtful = sent(h.draws[0]).drawn;
  h.accept(true);
  h.wait(REFUSED_RETRY_MS - 1);
  await h.show([line("title", "SETTINGS")]);
  assert.equal(h.draws.length, 1, "not before the second is up");
  h.wait(1);
  assert.equal(h.painter.due(Date.now()), true);
  await h.show([line("title", "SETTINGS")]);
  const retry = sent(h.draws[1]);
  assert.deepEqual(retry.retired, [], "the attempted widgets are still wanted");
  assert.deepEqual(retry.drawn, doubtful, "a retry must not accumulate another generation of IDs");
});

test("after a refused draw, going back to the view last accepted draws it again", async (t) => {
  const h = harness(t);
  await h.show([line("value", "Fahrenheit")]);
  h.accept(false);
  // The bar may have shown this draw even though it did not say so.
  await h.show([line("value", "Celsius")]);
  h.accept(true);
  h.wait(REFUSED_RETRY_MS);
  await h.show([line("value", "Fahrenheit")]);
  const redrawn = h.draws.slice(2).some((draw) => draw.elements.some((element) => element.text === "Fahrenheit"));
  assert.ok(redrawn, "the bar may still show Celsius");
});

test("when the bar accepts again after a refusal, a complete snapshot follows at once", async (t) => {
  const h = harness(t);
  const view = [line("title", "SETTINGS"), line("value", "Celsius", 8)];
  h.accept(false);
  await h.show(view);
  h.accept(true);
  h.wait(REFUSED_RETRY_MS);
  await h.show(view);
  assert.equal(h.draws.length, 3, "the refused draw, its retry, then the snapshot");
  assert.deepEqual(sent(h.draws[2]), { drawn: sent(h.draws[1]).drawn, retired: [] }, "every widget, renewed");
});

test("an outage retains only the previous and pending screens, then restores the newest intent", async (t) => {
  const h = harness(t);
  await h.show([0, 1, 2].map((row) => line(`old-${row}`, "OLD", row * 8)));
  const previous = sent(h.draws[0]).drawn;
  h.accept(false);
  for (let screen = 0; screen < 100; screen++) {
    await h.show([0, 1, 2].map((row) => line(`new-${row}`, `screen ${screen}`, row * 8)));
    h.wait(REFUSED_RETRY_MS + 100);
  }
  assert.equal(h.draws.length, 101, "it keeps trying");
  const pending = sent(h.draws[1]).drawn;
  for (const draw of h.draws.slice(1)) {
    assert.deepEqual(sent(draw).drawn, pending, "only the unresolved snapshot is retried");
    assert.deepEqual(sent(draw).retired, previous.slice().reverse(), "every possible old widget is retired");
  }
  h.accept(true);
  await h.show([line("latest", "LATEST")]);
  assert.ok(h.draws.at(-1)!.elements.some((element) => element.type === "text" && element.text === "LATEST"));
});

test("an element whose lease has run out on the bar is not retired again", async (t) => {
  const h = harness(t);
  await h.show([line("old", "first")]);
  const [old] = sent(h.draws[0]).drawn;
  h.wait(REFUSED_RETRY_MS);
  h.accept(false);
  await h.show([line("new", "second")]);
  const [doubtful] = sent(h.draws[1]).drawn;
  assert.deepEqual(sent(h.draws[1]).retired, [old]);
  // Only the previous screen expires: the pending new widget has 500 ms left.
  h.wait(LEASE_MS - REFUSED_RETRY_MS / 2);
  h.accept(true);
  await h.show([line("new", "second")]);
  assert.deepEqual(sent(h.draws[2]), { drawn: [doubtful], retired: [] });
});

test("the scene's retirements lead the draw, ahead of the view's own widgets", async (t) => {
  const h = harness(t);
  t.mock.method(h.engine, "retirements", () => [retirement(line("layer-rain", "rain"))]);
  await h.show([line("title", "SETTINGS")]);
  const [title] = sent(h.draws[0]).drawn;
  assert.deepEqual(
    h.draws[0].elements.map((element) => element.id),
    ["layer-rain", title],
    "the firmware applies elements in order",
  );
});

test("an accepted draw confirms the scene's retirements to the engine", async (t) => {
  const h = harness(t);
  t.mock.method(h.engine, "retirements", () => [retirement(line("layer-rain", "rain"))]);
  const retired = t.mock.method(h.engine, "retired");
  await h.show([line("title", "SETTINGS")]);
  assert.equal(retired.mock.callCount(), 1);
});

test("a refused draw leaves the scene's retirements unconfirmed", async (t) => {
  const h = harness(t);
  t.mock.method(h.engine, "retirements", () => [retirement(line("layer-rain", "rain"))]);
  const retired = t.mock.method(h.engine, "retired");
  h.accept(false);
  await h.show([line("title", "SETTINGS")]);
  assert.equal(retired.mock.callCount(), 0);
});

test("nothing is sent once the app has stopped", async (t) => {
  const h = harness(t);
  await h.show([line("title", "SETTINGS")]);
  h.stop();
  await h.show([line("title", "GOODBYE")]);
  assert.equal(h.draws.length, 1);
});

test("uncovering artwork removes every old label before its opaque background", async (t) => {
  const h = harness(t);
  const cover: Element = {
    id: "front-bg",
    type: "rectangle",
    display: "front",
    width: 72,
    height: 16,
    fill_colors: ["#000000FF"],
  };
  await h.show([cover, line("action", "TURN WHEEL"), line("caption", "SEE FORECAST", 8)]);
  const visible = new Map(h.draws.at(-1)!.elements.map((element) => [element.id, element]));
  await h.show([]);
  for (const element of h.draws.at(-1)!.elements) {
    if (element.display_until === "1") visible.delete(element.id);
    const labels = [...visible.values()].some((item) => item.type === "text");
    const covered = [...visible.values()].some((item) => item.type === "rectangle");
    assert.ok(!labels || covered, "a draw is applied element by element; leftover text must never sit over the scene");
  }
  assert.equal(visible.size, 0);
});

test("changing screens removes old labels before drawing new ones, keeping the cover", async (t) => {
  const h = harness(t);
  const cover: Element = {
    id: "front-bg",
    type: "rectangle",
    display: "front",
    width: 72,
    height: 16,
    fill_colors: ["#000000FF"],
  };
  await h.show([cover, line("old-heading", "SETTINGS"), line("old-value", "Celsius", 8)]);
  const visible = new Map(h.draws.at(-1)!.elements.map((element) => [element.id, element]));
  await h.show([cover, line("new-heading", "HOUSE")]);
  for (const element of h.draws.at(-1)!.elements) {
    if (element.display_until === "1") visible.delete(element.id);
    else visible.set(element.id, element);
    const values = [...visible.values()];
    const old = values.some((item) => item.text === "SETTINGS" || item.text === "Celsius");
    const next = values.some((item) => item.text === "HOUSE");
    assert.ok(!(old && next), "successive screens must never overlap during an element-by-element draw");
    assert.ok(
      values.some((item) => item.type === "rectangle"),
      "the artwork stays covered throughout",
    );
  }
});
