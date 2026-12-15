// SPDX-License-Identifier: GPL-2.0-or-later
// Why a request failed, when the connection is to blame: the bar is off
// Wi-Fi, still joining it, or on Wi-Fi without the internet. Everything else
// is the service's.
import assert from "node:assert/strict";
import test from "node:test";
import { CONNECTION_LABELS, connectionProblem, connectionText, RECONNECT_HINT } from "../../shared/app/connection.ts";
import type { BarWifi } from "../../shared/display/wifi.ts";
import { ShownError } from "../../shared/util/errors.ts";

/** A bar that answers about its Wi-Fi as told, counting asks and logged errors. */
function bar(answer: BarWifi | Error) {
  const asker = {
    asks: 0,
    logged: [] as unknown[],
    async wifi() {
      asker.asks++;
      if (answer instanceof Error) throw answer;
      return answer;
    },
    logError(error: unknown) {
      asker.logged.push(error);
    },
  };
  return asker;
}

test("off Wi-Fi, any failure is the Wi-Fi's", async () => {
  assert.equal(await connectionProblem(bar("off"), Error("Open-Meteo unavailable (503)")), "wifi");
});

test("while the bar is joining Wi-Fi, any failure is put down to that", async () => {
  for (const message of ["Open-Meteo: DNS error", "Open-Meteo unavailable (503)"]) {
    assert.equal(await connectionProblem(bar("joining"), Error(message)), "joining", message);
  }
});

test("on Wi-Fi, a failed name lookup is the internet's", async () => {
  for (const message of ["Open-Meteo: DNS error", "DNS send", "DNS timeout"]) {
    assert.equal(await connectionProblem(bar("on"), Error(message)), "internet", message);
  }
});

test("on Wi-Fi, any other failure is the service's", async () => {
  assert.equal(await connectionProblem(bar("on"), Error("Inactivity timeout")), null);
});

test("when the bar can't say, the error decides and the bar's failure is logged", async () => {
  const unsure = bar(Error("Wi-Fi status unavailable (503)"));
  assert.equal(await connectionProblem(unsure, Error("Open-Meteo: DNS error")), "internet");
  assert.equal(unsure.logged.length, 1);
  assert.equal(await connectionProblem(unsure, Error("socket error")), null);
});

test("a failure written for the display is never blamed on the connection, and the bar isn't asked", async () => {
  const offline = bar("off");
  assert.equal(await connectionProblem(offline, new ShownError("Enter a US ZIP")), null);
  assert.equal(offline.asks, 0);
});

test("each problem's words", () => {
  assert.equal(connectionText("wifi"), "Bar is not on Wi-Fi");
  assert.equal(connectionText("joining"), "Bar is joining Wi-Fi");
  assert.equal(connectionText("internet"), "Bar can't reach the internet");
  assert.deepEqual(CONNECTION_LABELS, { wifi: "NO WI-FI", joining: "JOINING WI-FI", internet: "NO INTERNET" });
  assert.equal(RECONNECT_HINT, "Reconnect it in the bar's settings");
});
