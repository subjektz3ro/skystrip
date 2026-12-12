// SPDX-License-Identifier: GPL-2.0-or-later
// Whether the bar is on Wi-Fi, as its own web server says. It is asked after a
// request fails, to tell the bar's Wi-Fi from the internet beyond, and once a
// minute while the bar is off Wi-Fi.

/** The bar's own Wi-Fi status endpoint; the address is filled in at build time. */
const statusUrl = () => "http://" + __BUSY_ADDR__ + "/api/wifi/status";

/**
 * True when the bar reports itself connected to Wi-Fi, false in any other
 * state (disconnected, connecting, disconnecting or reconnecting). Throws when
 * the bar refuses or garbles the answer. The reply also names the network and
 * the bar's address; only its state is read, and no error repeats the reply.
 */
export async function barOnWifi(): Promise<boolean> {
  const response = await fetch(statusUrl());
  const text = await response.text();
  if (!response.ok) throw new Error(`Wi-Fi status unavailable (${response.status})`);
  let state: unknown;
  try {
    state = JSON.parse(text).state;
  } catch {
    state = undefined;
  }
  if (typeof state !== "string") throw new Error("Wi-Fi status unavailable");
  return state === "connected";
}
