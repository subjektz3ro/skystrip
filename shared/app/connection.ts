// SPDX-License-Identifier: GPL-2.0-or-later
// Why a request failed, when the connection is to blame. Off Wi-Fi and on a
// Wi-Fi without internet, every request fails the same way, at the name
// lookup, so the bar itself is asked whether it is on Wi-Fi.
import { ShownError } from "../util/errors.ts";

/** What kept a request from its service: the bar's Wi-Fi, or the internet beyond it. */
export type ConnectionProblem = "wifi" | "internet";

/** The front display's words for each problem. */
export const CONNECTION_LABELS: Record<ConnectionProblem, string> = { wifi: "NO WI-FI", internet: "NO INTERNET" };

/**
 * What to do about a lost Wi-Fi. The firmware stops rejoining after the
 * router refuses it once, so someone has to reconnect the bar.
 */
export const RECONNECT_HINT = "Reconnect it in the bar's settings";

/** The rear display's line for each problem. */
export function connectionText(problem: ConnectionProblem): string {
  return problem === "wifi" ? "Bar is not on Wi-Fi" : "Bar can't reach the internet";
}

/** The firmware reports a failed name lookup as "DNS error", "DNS send" or "DNS timeout". */
export function lookupFailed(error: unknown): boolean {
  return error instanceof Error && /\bDNS\b/.test(error.message);
}

/** What `connectionProblem` needs from the app. */
interface WifiAsker {
  onWifi(): Promise<boolean>;
  logError(error: unknown): void;
}

/**
 * Why `error` happened, if the connection is to blame: "wifi" when the bar
 * says it is off Wi-Fi, "internet" when it is on Wi-Fi, or cannot say, but the
 * name lookup failed. Null for any other failure, which is the service's, and
 * for an error written for the display, about which the bar is not asked.
 */
export async function connectionProblem(asker: WifiAsker, error: unknown): Promise<ConnectionProblem | null> {
  if (error instanceof ShownError) return null;
  // A bar that cannot say leaves the error to decide.
  let onWifi = true;
  try {
    onWifi = await asker.onWifi();
  } catch (statusError) {
    asker.logError(statusError);
  }
  if (!onWifi) return "wifi";
  return lookupFailed(error) ? "internet" : null;
}
