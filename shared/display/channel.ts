// SPDX-License-Identifier: GPL-2.0-or-later
// Every draw goes through one channel, one request at a time. Menus and
// readouts take the next free slot; a scene update that finds the channel
// busy is skipped and sent later, never queued.
import type { DisplayDrawParams } from "@busy-app/busy-lib";

/** One drawable widget, as the firmware's display API accepts it. */
export type Element = DisplayDrawParams["elements"][number];

/** How long the firmware keeps an element without hearing about it again. */
export const LEASE_SECONDS = 120;
export const LEASE_MS = LEASE_SECONDS * 1000;
/** Leases are renewed at half their length, so one lost renewal is harmless. */
export const RENEW_MS = LEASE_MS / 2;
/** Mid-range: above the firmware's idle apps, below a focus session. */
const DRAW_PRIORITY = 50;

/**
 * The body of a draw request. `elements` are already serialised: each one is
 * turned into JSON once, when it changes, and that text is reused on every
 * renewal, because re-serialising a scene every minute is costly on the bar.
 * `fields` are further top-level members, as JSON text ending in a comma.
 */
export function drawBody(application: string, elements: string[], fields = ""): string {
  return `{"application_name":${JSON.stringify(application)},"priority":${DRAW_PRIORITY},${fields}"elements":[${elements.join(",")}]}`;
}

/** A draw that tells the firmware to drop an element it may be showing. */
export function retirement(element: Element): Element {
  return { ...element, timeout: undefined, display_until: "1" };
}

/** The bar's own display endpoint; the address is filled in at build time. */
const drawUrl = () => "http://" + __BUSY_ADDR__ + "/api/display/draw";
const YIELD_MS = 5000;
// After a failure, wait 5 s, doubling with each further failure up to 80 s.
const FIRST_BACKOFF_MS = 5000;
const MAX_BACKOFF_STEPS = 5;

interface Reply {
  status: number;
  ok: boolean;
  text: string;
}

async function post(body: string): Promise<Reply> {
  const response = await fetch(drawUrl(), { method: "POST", headers: { "Content-Type": "application/json" }, body });
  return { status: response.status, ok: response.ok, text: await response.text() };
}

/** The firmware's own explanation of a rejected draw, when it gives one. */
function errorDetail(text: string): string {
  try {
    const value = JSON.parse(text);
    return typeof value.error === "string" ? ": " + value.error.slice(0, 160) : "";
  } catch {
    return "";
  }
}

export class DisplayChannel {
  /** Set while the painter has something to send; scene updates wait for it. */
  uiPending = false;
  private pending: Promise<void> | null = null;
  private retryAt = 0;
  private failures = 0;
  private logError: (error: unknown) => void;

  constructor(logError: (error: unknown) => void) {
    this.logError = logError;
  }

  /** Resolves when no request is in flight. */
  idle(): Promise<void> {
    return this.pending || Promise.resolve();
  }

  /** Whether a draw would be sent now. `ui` draws are not held back by `uiPending`. */
  available(ui = false): boolean {
    return !this.pending && Date.now() >= this.retryAt && (ui || !this.uiPending);
  }

  /** Removes everything this app has drawn. */
  async clear(application: string): Promise<void> {
    await this.idle();
    const url = drawUrl() + "?application_name=" + encodeURIComponent(application);
    const response = await fetch(url, { method: "DELETE" });
    await response.text();
    if (!response.ok) throw new Error(`Display cleanup unavailable (${response.status})`);
  }

  /**
   * Sends one draw. Returns true only when the bar accepted it; false means
   * it was not sent, was refused, or failed, and the caller should try later.
   */
  async draw(body: string, ui = false): Promise<boolean> {
    if (!this.available(ui)) return false;
    let accepted = false;
    const channel = this;
    this.pending = (async () => {
      try {
        const reply = await post(body);
        if (reply.status === 409) {
          // A focus session or another app owns the display: yield, then ask again.
          channel.retryAt = Date.now() + YIELD_MS;
          return;
        }
        if (!reply.ok) throw new Error(`Display unavailable (${reply.status})${errorDetail(reply.text)}`);
        channel.failures = 0;
        channel.retryAt = 0;
        accepted = true;
      } catch (error) {
        channel.failures = Math.min(MAX_BACKOFF_STEPS, channel.failures + 1);
        channel.retryAt = Date.now() + FIRST_BACKOFF_MS * Math.pow(2, channel.failures - 1);
        channel.logError(error);
      }
    })();
    try {
      await this.pending;
    } finally {
      this.pending = null;
    }
    return accepted;
  }
}
