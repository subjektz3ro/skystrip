// SPDX-License-Identifier: GPL-2.0-or-later
// Why a request failed, when the connection is to blame. Off Wi-Fi, while
// joining it and on a Wi-Fi without internet, every request fails the same
// way, at the name lookup, so the bar itself is asked about its Wi-Fi.
import type { BarWifi } from "../display/wifi.ts";
import { ShownError } from "../util/errors.ts";

/**
 * What kept a request from its service: the bar is off Wi-Fi, it is still
 * joining (at startup, or rejoining after a drop), or the internet beyond its
 * Wi-Fi is out of reach.
 */
export type ConnectionProblem = "wifi" | "joining" | "internet";

/** The front display's words for each problem. */
export const CONNECTION_LABELS: Record<ConnectionProblem, string> = {
  wifi: "NO WI-FI",
  joining: "JOINING WI-FI",
  internet: "NO INTERNET",
};

/**
 * What to do about a lost Wi-Fi. The firmware stops rejoining after the
 * router refuses it once, so someone has to reconnect the bar.
 */
export const RECONNECT_HINT = "Reconnect it in the bar's settings";

/**
 * What to try when name lookups go on failing while the bar is on Wi-Fi.
 * Firmware up to 1.6.2-rc loses a socket at every Wi-Fi reconnect; when none
 * is left, no lookup succeeds until the bar restarts.
 */
export const RESTART_HINT = "Restarting the bar may fix it";
/** How long the internet has to stay out of reach before the rear suggests a restart. */
export const RESTART_HINT_AFTER_MS = 10 * 60 * 1000;

/** The rear display's line for each problem. */
export function connectionText(problem: ConnectionProblem): string {
  if (problem === "wifi") return "Bar is not on Wi-Fi";
  return problem === "joining" ? "Bar is joining Wi-Fi" : "Bar can't reach the internet";
}

/** The firmware reports a failed name lookup as "DNS error", "DNS send" or "DNS timeout". */
export function lookupFailed(error: unknown): boolean {
  return error instanceof Error && /\bDNS\b/.test(error.message);
}

/** What `connectionProblem` needs from the app. */
interface WifiAsker {
  wifi(): Promise<BarWifi>;
  logError(error: unknown): void;
}

/**
 * Why `error` happened, if the connection is to blame: "wifi" when the bar
 * says it is off Wi-Fi, "joining" while it is on its way, "internet" when it
 * is on Wi-Fi, or cannot say, but the name lookup failed. Null for any other
 * failure, which is the service's, and for an error written for the display,
 * about which the bar is not asked.
 */
export async function connectionProblem(asker: WifiAsker, error: unknown): Promise<ConnectionProblem | null> {
  if (error instanceof ShownError) return null;
  // A bar that cannot say leaves the error to decide.
  let wifi: BarWifi = "on";
  try {
    wifi = await asker.wifi();
  } catch (statusError) {
    asker.logError(statusError);
  }
  if (wifi === "off") return "wifi";
  if (wifi === "joining") return "joining";
  return lookupFailed(error) ? "internet" : null;
}
