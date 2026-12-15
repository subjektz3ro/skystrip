// SPDX-License-Identifier: GPL-2.0-or-later
// The bar's own answer about its Wi-Fi: one request to its web server, read
// whole, of which only the state is kept, as on, joining or off.
import assert from "node:assert/strict";
import test from "node:test";
import type { TestContext } from "node:test";
import { barWifi } from "../../shared/display/wifi.ts";

Object.assign(globalThis, { __BUSY_ADDR__: "bar.test" });

const STATUS_URL = "http://bar.test/api/wifi/status";

/** A bar whose Wi-Fi status endpoint answers `reply`. Returns every URL asked. */
function answering(t: TestContext, reply: () => Response): string[] {
  const urls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    urls.push(String(url));
    return reply();
  });
  return urls;
}

test("the bar's state reads as on, joining or off", async (t) => {
  let state = "connected";
  const urls = answering(t, () => Response.json({ state, ssid: "Home", rssi: -60 }));
  assert.equal(await barWifi(), "on");
  assert.deepEqual(urls, [STATUS_URL]);
  // A bar that is joining at startup, or rejoining after a drop, is on its way.
  for (state of ["connecting", "reconnecting"]) assert.equal(await barWifi(), "joining", state);
  for (state of ["disconnected", "disconnecting"]) assert.equal(await barWifi(), "off", state);
});

test("a refused or unreadable answer throws, without the reply's text", async (t) => {
  let reply = new Response('{"error":"Wi-Fi operation failed","ssid":"Home"}', { status: 503 });
  answering(t, () => reply);
  await assert.rejects(barWifi(), { message: "Wi-Fi status unavailable (503)" });
  reply = new Response("Not found", { status: 404 });
  await assert.rejects(barWifi(), { message: "Wi-Fi status unavailable (404)" });
  for (const body of ["{}", "not json", '{"state":3}']) {
    reply = new Response(body);
    await assert.rejects(barWifi(), { message: "Wi-Fi status unavailable" }, body);
  }
});
