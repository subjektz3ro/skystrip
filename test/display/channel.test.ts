// SPDX-License-Identifier: GPL-2.0-or-later
// The display channel on its own: every draw is a request to the bar's own
// web server, one at a time; how it waits when another app holds the display
// or the bar refuses a draw; and the request that clears the app's drawing.
import assert from "node:assert/strict";
import test from "node:test";
import type { TestContext } from "node:test";
import { DisplayChannel } from "../../shared/display/channel.ts";

Object.assign(globalThis, { __BUSY_ADDR__: "bar.test" });

const DRAW_URL = "http://bar.test/api/display/draw";
/** How long the channel stays away after the bar says another app owns the display. */
const YIELD_MS = 5000;
/** The wait after a first failure; it doubles with each further one. */
const FIRST_BACKOFF_MS = 5000;

interface Request {
  url: string;
  init: RequestInit;
  reply(response: Response): void;
  fail(error: Error): void;
}

/** A channel whose requests stay unanswered until the test replies, on a clock the test moves. */
function harness(t: TestContext) {
  let now = Date.UTC(2026, 0, 1);
  t.mock.method(Date, "now", () => now);
  const requests: Request[] = [];
  t.mock.method(globalThis, "fetch", (url: string, init: RequestInit) => {
    return new Promise<Response>((reply, fail) => requests.push({ url, init, reply, fail }));
  });
  const errors: unknown[] = [];
  const channel = new DisplayChannel((error) => errors.push(error));
  return {
    channel,
    errors,
    requests,
    wait(ms: number) {
      now += ms;
    },
    /** Sends a draw and answers it with `status`. */
    async drawAnswered(status: number, body: string | null = null) {
      const sent = channel.draw("{}");
      requests.at(-1)!.reply(new Response(body, { status }));
      return sent;
    },
    /** Sends a draw whose request never reaches the bar. */
    async drawUnreachable() {
      const sent = channel.draw("{}");
      requests.at(-1)!.fail(Error("Connection reset"));
      return sent;
    },
  };
}

test("a draw is posted to the bar's display endpoint as JSON", async (t) => {
  const h = harness(t);
  const sent = h.channel.draw('{"elements":[]}');
  assert.equal(h.requests.length, 1);
  assert.equal(h.requests[0].url, DRAW_URL);
  assert.equal(h.requests[0].init.method, "POST");
  assert.deepEqual(h.requests[0].init.headers, { "Content-Type": "application/json" });
  assert.equal(h.requests[0].init.body, '{"elements":[]}');
  h.requests[0].reply(new Response(null, { status: 200 }));
  await sent;
});

test("a draw the bar answers with a 200 is accepted, and the channel is free again", async (t) => {
  const h = harness(t);
  assert.equal(await h.drawAnswered(200), true);
  assert.equal(h.channel.available(), true);
  assert.deepEqual(h.errors, []);
});

test("only one draw is in flight: an overlapping one is skipped, not queued", async (t) => {
  const h = harness(t);
  const first = h.channel.draw("first");
  assert.equal(h.channel.available(), false);
  assert.equal(h.channel.available(true), false, "not even for the menus");
  assert.equal(await h.channel.draw("overlap"), false);
  assert.equal(await h.channel.draw("overlap", true), false);
  assert.equal(h.requests.length, 1);
  h.requests[0].reply(new Response(null, { status: 200 }));
  assert.equal(await first, true);
  assert.equal(h.requests.length, 1, "the skipped draws are not sent afterwards");
});

test("idle resolves at once when nothing is in flight", async (t) => {
  const h = harness(t);
  await h.channel.idle();
  assert.equal(h.requests.length, 0);
});

test("idle resolves only when the draw in flight ends", async (t) => {
  const h = harness(t);
  const sent = h.channel.draw("{}");
  let idle = false;
  const waiting = h.channel.idle().then(() => {
    idle = true;
  });
  await Promise.resolve();
  assert.equal(idle, false);
  h.requests[0].reply(new Response(null, { status: 200 }));
  await waiting;
  assert.equal(idle, true);
  assert.equal(await sent, true);
});

test("scene draws wait while a menu draw is pending", async (t) => {
  const h = harness(t);
  h.channel.uiPending = true;
  assert.equal(h.channel.available(), false);
  assert.equal(await h.channel.draw("scene"), false);
  assert.equal(h.requests.length, 0);
  h.channel.uiPending = false;
  assert.equal(h.channel.available(), true, "and go ahead once it has been sent");
});

test("menu draws go ahead while a menu draw is pending", async (t) => {
  const h = harness(t);
  h.channel.uiPending = true;
  assert.equal(h.channel.available(true), true);
  const menu = h.channel.draw("menu", true);
  h.requests[0].reply(new Response(null, { status: 200 }));
  assert.equal(await menu, true);
});

test("a 409, another app owning the display, is not reported as an error", async (t) => {
  const h = harness(t);
  assert.equal(await h.drawAnswered(409), false);
  assert.deepEqual(h.errors, [], "being busy is not a failure");
});

test("while another app owns the display, the channel yields to it for five seconds", async (t) => {
  const h = harness(t);
  assert.equal(await h.drawAnswered(409), false);
  assert.equal(h.channel.available(), false);
  assert.equal(h.channel.available(true), false, "menus yield too");
  assert.equal(await h.channel.draw("too soon"), false);
  assert.equal(h.requests.length, 1, "nothing is sent while yielding");
  h.wait(YIELD_MS - 1);
  assert.equal(h.channel.available(), false);
  h.wait(1);
  assert.equal(h.channel.available(), true);
  assert.equal(await h.drawAnswered(200), true);
});

test("a rejected draw is reported with the firmware's reason", async (t) => {
  const h = harness(t);
  assert.equal(await h.drawAnswered(400, JSON.stringify({ error: "Unknown element type" })), false);
  assert.equal(h.errors.length, 1);
  assert.equal((h.errors[0] as Error).message, "Display unavailable (400): Unknown element type");
});

test("a rejected draw is not retried for five seconds", async (t) => {
  const h = harness(t);
  assert.equal(await h.drawAnswered(400, JSON.stringify({ error: "Unknown element type" })), false);
  assert.equal(h.channel.available(), false);
  assert.equal(h.channel.available(true), false);
  assert.equal(await h.channel.draw("too soon", true), false);
  assert.equal(h.requests.length, 1, "nothing is sent during the backoff");
  h.wait(FIRST_BACKOFF_MS - 1);
  assert.equal(h.channel.available(), false);
  h.wait(1);
  assert.equal(h.channel.available(), true);
});

test("a rejection without a readable reason is reported by its status alone", async (t) => {
  const h = harness(t);
  for (const body of ["not json", JSON.stringify({ error: 42 }), ""]) {
    assert.equal(await h.drawAnswered(503, body), false);
    assert.equal((h.errors.at(-1) as Error).message, "Display unavailable (503)");
    h.wait(10 * 60_000);
  }
});

test("a long reason from the firmware is cut short", async (t) => {
  const h = harness(t);
  await h.drawAnswered(500, JSON.stringify({ error: "x".repeat(1000) }));
  assert.equal((h.errors[0] as Error).message, "Display unavailable (500): " + "x".repeat(160));
});

test("a draw that never reaches the bar is reported", async (t) => {
  const h = harness(t);
  assert.equal(await h.drawUnreachable(), false);
  assert.equal((h.errors[0] as Error).message, "Connection reset");
});

test("a draw that never reaches the bar is backed off like a rejected one", async (t) => {
  const h = harness(t);
  assert.equal(await h.drawUnreachable(), false);
  assert.equal(h.channel.available(), false);
  h.wait(FIRST_BACKOFF_MS);
  assert.equal(h.channel.available(), true);
});

test("the backoff doubles with each failure in a row, up to eighty seconds", async (t) => {
  const h = harness(t);
  for (const seconds of [5, 10, 20, 40, 80, 80, 80]) {
    assert.equal(await h.drawAnswered(500), false);
    h.wait(seconds * 1000 - 1);
    assert.equal(h.channel.available(), false, `still backing off just before ${seconds} s`);
    h.wait(1);
    assert.equal(h.channel.available(), true, `free again after ${seconds} s`);
  }
  assert.equal(h.errors.length, 7);
});

test("an accepted draw ends the backoff, so the next failure starts from five seconds again", async (t) => {
  const h = harness(t);
  for (let failure = 0; failure < 3; failure++) {
    await h.drawAnswered(500);
    h.wait(60_000);
  }
  assert.equal(await h.drawAnswered(200), true);
  assert.equal(h.channel.available(), true);
  assert.equal(await h.drawAnswered(500), false);
  h.wait(FIRST_BACKOFF_MS);
  assert.equal(h.channel.available(), true);
});

test("clear asks the bar to delete everything the named app has drawn", async (t) => {
  const h = harness(t);
  const cleared = h.channel.clear("weatherstrip & co");
  await Promise.resolve();
  assert.equal(h.requests.length, 1);
  assert.equal(h.requests[0].url, DRAW_URL + "?application_name=weatherstrip%20%26%20co");
  assert.deepEqual(h.requests[0].init, { method: "DELETE" });
  h.requests[0].reply(new Response("{}", { status: 200 }));
  await cleared;
  assert.deepEqual(h.errors, []);
});

test("clear waits for the draw in flight, so the two never overlap", async (t) => {
  const h = harness(t);
  const draw = h.channel.draw("{}");
  const cleared = h.channel.clear("weatherstrip");
  await Promise.resolve();
  assert.equal(h.requests.length, 1, "only the draw has been sent");
  h.requests[0].reply(new Response(null, { status: 200 }));
  assert.equal(await draw, true);
  await Promise.resolve();
  assert.equal(h.requests.length, 2);
  assert.equal(h.requests[1].init.method, "DELETE");
  h.requests[1].reply(new Response(null, { status: 200 }));
  await cleared;
});

/** Asks the bar to clear the app's drawing, and has the request end as `end` says. */
async function clearEnding(h: ReturnType<typeof harness>, end: (request: Request) => void) {
  const cleared = h.channel.clear("weatherstrip");
  await Promise.resolve();
  end(h.requests[0]);
  return cleared;
}

const refuse = (request: Request) => request.reply(new Response("{}", { status: 503 }));
const cutOff = (request: Request) => request.fail(Error("Connection reset"));

test("clear rejects with the status when the bar refuses", async (t) => {
  const h = harness(t);
  await assert.rejects(clearEnding(h, refuse), { message: "Display cleanup unavailable (503)" });
});

test("clear rejects with the cause when the bar is unreachable", async (t) => {
  const h = harness(t);
  await assert.rejects(clearEnding(h, cutOff), { message: "Connection reset" });
});

for (const [why, end] of [
  ["the bar refuses", refuse],
  ["the bar is unreachable", cutOff],
] as const) {
  test(`a clear that fails because ${why} is left to the caller to report`, async (t) => {
    const h = harness(t);
    await clearEnding(h, end).catch(() => {});
    assert.deepEqual(h.errors, [], "the caller decides what to do about a failed cleanup");
  });
}
