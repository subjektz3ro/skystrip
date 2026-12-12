// SPDX-License-Identifier: GPL-2.0-or-later
// The bar's own answer to whether it is on Wi-Fi: one request to its web
// server, read whole, of which only the state is kept.
import assert from "node:assert/strict";
import test from "node:test";
import type { TestContext } from "node:test";
import { barOnWifi } from "../../shared/display/wifi.ts";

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

test("the bar answers connected only when it is on Wi-Fi", async (t) => {
  let state = "connected";
  const urls = answering(t, () => Response.json({ state, ssid: "Home", rssi: -60 }));
  assert.equal(await barOnWifi(), true);
  assert.deepEqual(urls, [STATUS_URL]);
  for (state of ["disconnected", "connecting", "disconnecting", "reconnecting"]) {
    assert.equal(await barOnWifi(), false, state);
  }
});

test("a refused or unreadable answer throws, without the reply's text", async (t) => {
  let reply = new Response('{"error":"Wi-Fi operation failed","ssid":"Home"}', { status: 503 });
  answering(t, () => reply);
  await assert.rejects(barOnWifi(), { message: "Wi-Fi status unavailable (503)" });
  reply = new Response("Not found", { status: 404 });
  await assert.rejects(barOnWifi(), { message: "Wi-Fi status unavailable (404)" });
  for (const body of ["{}", "not json", '{"state":3}']) {
    reply = new Response(body);
    await assert.rejects(barOnWifi(), { message: "Wi-Fi status unavailable" }, body);
  }
});
