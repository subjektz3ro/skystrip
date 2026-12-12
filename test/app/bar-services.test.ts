// SPDX-License-Identifier: GPL-2.0-or-later
// The app started as the bar starts it, with its own services rather than the
// harness's: what reaches the network says whose drawing it is, and quitting
// clears only that drawing. The weather model answers; every other service is
// unavailable.
import assert from "node:assert/strict";
import test from "node:test";
import type { TestContext } from "node:test";
import { setImmediate as settle } from "node:timers/promises";
import { startApp } from "../../shared/app/app.ts";
import { APP_ID } from "../../shared/util/identity.ts";
import { fakeClock } from "../helpers/clock.ts";
import { modelReply, PLACE } from "../helpers/weather.ts";

const BAR = "bar.test";
const DRAW_URL = `http://${BAR}/api/display/draw`;

interface Request {
  url: string;
  method?: string;
  body?: string;
}

/**
 * The bar's globals for a saved place: its address, storage, input and a
 * network on which the bar's own display and the weather model answer, and
 * every other service is unavailable. Returns the requests made and a way to
 * press a button.
 */
function bar(t: TestContext) {
  const now = Date.UTC(2026, 10, 29, 18, 15);
  const clock = fakeClock(t, now);
  const stored = new Map([["location-v1", JSON.stringify(PLACE)]]);
  let handler: (event: BusyInputEvent) => void = () => {};
  let released = 0;
  Object.assign(globalThis, {
    __BUSY_ADDR__: BAR,
    listen: (_type: string, onInput: (event: BusyInputEvent) => void) => {
      handler = onInput;
      return () => {
        released++;
      };
    },
  });
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: { getItem: (key: string) => stored.get(key) ?? null, setItem: () => {}, clear: () => {} },
  });
  t.after(() => {
    for (const name of ["__BUSY_ADDR__", "listen", "localStorage"]) Reflect.deleteProperty(globalThis, name);
  });
  t.mock.method(console, "error", () => {});
  const requests: Request[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit = {}) => {
    requests.push({ url: String(url), method: init.method, body: init.body as string | undefined });
    if (String(url).startsWith("https://api.open-meteo.com/")) return new Response(JSON.stringify(modelReply(now)));
    return new Response("{}", { status: String(url).startsWith(`http://${BAR}/`) ? 200 : 503 });
  });
  return {
    requests,
    advance: clock.advance,
    press: (key: string) => handler({ key, action: "short" } as BusyInputEvent),
    released: () => released,
  };
}

test("with the bar's own services, every draw, the scene's included, is made under the app's own name", async (t) => {
  const device = bar(t);
  startApp();
  await settle();
  await device.advance(2000);
  const draws = device.requests.filter((request) => request.url === DRAW_URL && request.method === "POST");
  const scene = draws.filter((draw) => draw.body!.includes('"type":"animation"'));
  assert.ok(scene.length > 0, "the scene engine drew");
  for (const draw of draws) assert.equal(JSON.parse(draw.body!).application_name, APP_ID);
});

test("with the bar's own services, quitting clears the app's own drawing and nothing else", async (t) => {
  const device = bar(t);
  startApp();
  await settle();
  await device.advance(2000);
  device.press("back");
  await device.advance(10);
  const clears = device.requests.filter((request) => request.method === "DELETE");
  assert.equal(clears.length, 1);
  assert.ok(clears[0].url.endsWith("application_name=" + encodeURIComponent(APP_ID)), clears[0].url);
  assert.equal(device.released(), 1, "and the input listener is released");
});

test("with the bar's own services, a failed weather poll asks the bar's own Wi-Fi status", async (t) => {
  const device = bar(t);
  const asked: string[] = [];
  // The weather model is down too, and the bar's status answers without a state.
  t.mock.method(globalThis, "fetch", async (url: string) => {
    asked.push(String(url));
    return new Response("{}", { status: String(url).startsWith(`http://${BAR}/`) ? 200 : 503 });
  });
  startApp();
  await settle();
  await device.advance(2000);
  assert.ok(asked.includes(`http://${BAR}/api/wifi/status`), asked.join(" | "));
});
