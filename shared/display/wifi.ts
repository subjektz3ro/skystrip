// SPDX-License-Identifier: GPL-2.0-or-later
// Whether the bar is on Wi-Fi, as its own web server says. It is asked after a
// request fails, to tell the bar's Wi-Fi from the internet beyond, and again
// while the bar is off Wi-Fi or joining it.

/** The bar's own Wi-Fi status endpoint; the address is filled in at build time. */
const statusUrl = () => "http://" + __BUSY_ADDR__ + "/api/wifi/status";

/**
 * The bar's Wi-Fi as the app needs it: on, off, or on its way (joining at
 * startup, or rejoining after a drop).
 */
export type BarWifi = "on" | "joining" | "off";

/**
 * The bar's own account of its Wi-Fi: "on" when it reports itself connected,
 * "joining" while it is connecting or reconnecting, and "off" when it is
 * disconnected or disconnecting. Throws when the bar refuses or garbles the
 * answer. The reply also names the network and the bar's address; only its
 * state is read, and no error repeats the reply.
 */
export async function barWifi(): Promise<BarWifi> {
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
  if (state === "connected") return "on";
  return state === "connecting" || state === "reconnecting" ? "joining" : "off";
}
