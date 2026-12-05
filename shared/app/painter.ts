// SPDX-License-Identifier: GPL-2.0-or-later
// Keeps the menus, readouts and status text on the bar in step with the view.
//
// The firmware applies a draw one element at a time and a reply can be lost
// after the draw landed, so the painter:
//   - sends one request at a time and repaints only the newest view;
//   - reuses a widget whenever only its text changed, because replacing the
//     opaque background would expose the scene underneath for a moment;
//   - remembers every element that may be on the bar until a draw retiring it
//     has been accepted, or its lease has run out;
//   - renews all leases once a minute. While a report page holds renewals off,
//     so as not to restart its scrolling text, a change of page renews them.
import type { AlertPresenter } from "../alerts/presenter.ts";
import { drawBody, LEASE_MS, LEASE_SECONDS, RENEW_MS, retirement } from "../display/channel.ts";
import type { DisplayChannel, Element } from "../display/channel.ts";
import type { SceneEngine } from "../scene/engine.ts";
import { contentChanged, sameWidget } from "../display/ui-elements.ts";

const REFUSED_RETRY_MS = 1000;
/** A renewal is never put off so long that a lease could run out first. */
const LEASE_MARGIN_MS = 5000;
const FAILED_RETRY_MS = 5000;

interface PainterView {
  elements: Element[];
  /** See `stableLayout`; "" when widgets may come and go. */
  layout: string;
}

interface PainterOptions {
  application: string;
  channel: DisplayChannel;
  engine: SceneEngine;
  warning: AlertPresenter;
  view(now: number): PainterView;
  /** Leases are not renewed before this time; 0 when there is no hold. */
  renewalHold(): number;
  stopped(): boolean;
  logError(error: unknown): void;
}

export interface Painter {
  /** A draw is in flight or its result is unknown, so the intended view may still be covered. */
  readonly pending: boolean;
  /** Asks for the current view to be drawn; calls made during a draw coalesce. */
  request(): void;
  /** True when a lease renewal or a retry is waiting for the next tick. */
  due(now: number): boolean;
  /** Resolves once the draw in progress, if any, has finished. */
  settled(): Promise<void>;
}

interface Tracked {
  element: Element;
  until: number;
}

/**
 * Every element that may be on the bar, oldest first. An element stays here
 * until the bar accepts a draw without it or its lease runs out, so one whose
 * reply was lost is still retired later.
 */
class OnBar {
  private readonly items: Tracked[] = [];

  /** Drops entries whose lease has run out: the bar has let go of them too. */
  expire(now: number): void {
    while (this.items.length && this.items[0].until <= now) this.items.shift();
  }

  /** Records `elements` as possibly on the bar until their lease ends. */
  hold(elements: Element[], now: number): void {
    elements.forEach((element, position) => {
      // An element usually keeps its place; search only when it moved.
      const there = this.items[position];
      const known = there?.element.id === element.id ? there : this.items.find((e) => e.element.id === element.id);
      if (known) {
        known.element = element;
        known.until = now + LEASE_MS;
      } else {
        this.items.push({ element, until: now + LEASE_MS });
      }
    });
  }

  /** Retirements for everything held that is not named in `ids`. */
  retire(ids: string[]): Element[] {
    // Backgrounds are painted first. Retire in reverse order so old text
    // disappears before its cover exposes the scene beneath it.
    return this.items
      .filter((entry) => !ids.includes(entry.element.id))
      .reverse()
      .map((entry) => retirement(entry.element));
  }

  /** The bar accepted a draw: only `elements` remain on it. */
  accepted(elements: Element[], now: number): void {
    this.items.length = 0;
    for (const element of elements) this.items.push({ element, until: now + LEASE_MS });
  }
}

/** The newest view as it goes to the bar: wire objects that keep their ids where they can. */
class Outgoing {
  /** The elements as they are sent. */
  items: Element[] = [];
  /** Which of `items` are new, or changed since the bar last accepted them. */
  pending: boolean[] = [];
  /** Key of the view the elements came from. */
  key = "";
  private view: Element[] = [];
  private layout = "";
  /** Counts adoptions; fresh ids take the count, so they never repeat. */
  private serial = 0;

  /** Adopts the newest view once the previous snapshot is confirmed. */
  adopt(view: PainterView, key: string): void {
    const suffix = `-${++this.serial}`;
    const sameShape = view.layout === this.layout && view.elements.length === this.items.length;
    if (view.layout && sameShape) this.editText(view.elements);
    else this.replace(view.elements, suffix);
    this.view = view.elements;
    this.layout = view.layout;
    this.key = key;
  }

  /**
   * The elements to send: every one on a renewal, otherwise those the bar has
   * yet to accept. A renewed animation waits for its running loop to end, as
   * the scene engine's do; otherwise the firmware restarts it and it jumps.
   */
  encode(renew: boolean): string[] {
    const out: string[] = [];
    for (let i = 0; i < this.items.length; i++) {
      const element = this.items[i];
      if (this.pending[i]) {
        out.push(JSON.stringify(element));
      } else if (renew) {
        const json = JSON.stringify(element);
        out.push(element.type === "animation" ? json.slice(0, -1) + ',"await_previous_end":true}' : json);
      }
    }
    return out;
  }

  /** The bar accepted every element. */
  accepted(): void {
    this.pending = this.items.map(() => false);
  }

  /**
   * Within a stable layout only text differs, so the wire objects are updated
   * in place instead of allocating a second copy of the screen.
   */
  private editText(view: Element[]): void {
    for (let i = 0; i < view.length; i++) {
      const before = this.items[i];
      const after = view[i];
      if (before.type !== "text" || after.type !== "text" || before.text === after.text) continue;
      before.text = after.text;
      this.pending[i] = true;
    }
  }

  /**
   * New wire objects for `view`. A widget whose shape or style changed gets a
   * fresh id, because the firmware ignores geometry and colour changes to an
   * existing one; any other keeps its wire object, as copying every widget is
   * slow on the bar.
   */
  private replace(view: Element[], suffix: string): void {
    const pending: boolean[] = [];
    this.items = view.map((element, position) => {
      const index = this.indexOf(element.id, position);
      if (index < 0 || !sameWidget(this.view[index], element)) {
        pending[position] = true;
        return { ...element, id: element.id + suffix, timeout: LEASE_SECONDS };
      }
      const wire = this.items[index];
      pending[position] = contentChanged(this.view[index], element);
      // sameWidget above established that these have the same type.
      if (wire.type === "text") wire.text = (element as typeof wire).text;
      else if (wire.type === "xpmbitmap") wire.data = (element as typeof wire).data;
      return wire;
    });
    this.pending = pending;
  }

  /** Where the widget `id` was in the last view; a widget usually keeps its place. */
  private indexOf(id: string, position: number): number {
    return this.view[position]?.id === id ? position : this.view.findIndex((old) => old.id === id);
  }
}

/** When the painter draws next. */
interface Schedule {
  /** A draw loop is running. */
  busy: boolean;
  /** The view may have changed since the loop last looked. */
  dirty: boolean;
  /** No draw before this after a refusal or a failure; 0 when nothing waits. */
  retry: number;
  /** Every lease is renewed from this time. */
  renew: number;
  /** The draw loop in progress. */
  work: Promise<void> | null;
}

function viewKey(view: PainterView): string {
  if (!view.layout) return JSON.stringify(view.elements);
  return view.layout + JSON.stringify(view.elements.map((e) => (e.type === "text" ? e.text : "")));
}

class UiPainter implements Painter {
  private readonly opts: PainterOptions;
  private readonly next = new Outgoing();
  private readonly onBar = new OnBar();
  private readonly queue: Schedule = { busy: false, dirty: false, retry: 0, renew: 0, work: null };
  /** A lost reply requires the whole outgoing snapshot to be confirmed before adopting another. */
  private unknown = false;
  /** Key of the last view the bar accepted. */
  private ackKey = "";

  constructor(opts: PainterOptions) {
    this.opts = opts;
  }

  get pending(): boolean {
    return this.queue.busy || this.unknown;
  }

  request(): void {
    this.queue.dirty = true;
    if (!this.queue.busy && !this.opts.stopped()) {
      this.queue.work = this.paint().catch(this.opts.logError);
    }
  }

  due(now: number): boolean {
    const { retry, renew } = this.queue;
    return now >= renew || (retry > 0 && now >= retry);
  }

  settled(): Promise<void> {
    return this.queue.work || Promise.resolve();
  }

  /** Draws until the view stops changing, one request at a time. */
  private async paint(): Promise<void> {
    const { opts, queue } = this;
    queue.busy = true;
    opts.channel.uiPending = true;
    try {
      while (queue.dirty && !opts.stopped()) {
        await opts.channel.idle();
        if (opts.stopped()) break;
        queue.dirty = false;
        const now = Date.now();
        if (now < queue.retry || !(await this.paintOnce(now))) break;
      }
    } finally {
      queue.busy = false;
      opts.channel.uiPending = false;
      // The channel is free again: let a waiting scene update use it now
      // instead of at the next one-second tick.
      if (!opts.stopped()) opts.engine.tick(Date.now());
    }
  }

  /**
   * Draws the newest view if the bar lacks it or a renewal is due. Returns
   * false to stop until the next tick.
   */
  private async paintOnce(now: number): Promise<boolean> {
    const { opts, next, onBar } = this;
    // A blocked channel cannot apply this snapshot. Retaining fresh IDs on
    // each idle retry wastes the heap before the first real retry can run.
    if (!opts.channel.available(true)) {
      this.queue.retry = now + REFUSED_RETRY_MS;
      return false;
    }
    const view = opts.view(now);
    const key = viewKey(view);
    const due = now >= this.queue.renew;
    // After a lost reply the bar may show something else, even a view whose
    // key matches the last one accepted, so it is drawn again regardless.
    if (!this.unknown && key === this.ackKey && !due && !opts.warning.due(now)) return true;
    // A hold puts off the next renewal, so a new view drawn while one is in
    // force renews every widget: one left unsent could outlive its lease. A
    // draw for the warning light alone sends nothing that would scroll again.
    const renew = due || (key !== this.ackKey && opts.renewalHold() > now);
    onBar.expire(now);
    // Settle the last attempted snapshot before adopting another. Reusing
    // its IDs keeps retries idempotent and bounds retained widgets to the
    // previous view plus this one, even through a long outage.
    if (!this.unknown && (key !== next.key || renew)) {
      next.adopt(view, key);
      onBar.hold(next.items, now);
    }
    try {
      return await this.send(renew, now);
    } catch (error) {
      this.unknown = true;
      this.queue.retry = now + FAILED_RETRY_MS;
      opts.logError(error);
      return false;
    }
  }

  /** Sends one draw. Returns false when painting should stop until the next tick. */
  private async send(renew: boolean, now: number): Promise<boolean> {
    const { opts, next, onBar, queue } = this;
    const ids = next.items.map((element) => element.id);
    const stale = onBar.retire(ids);
    const sceneRetirements = opts.engine.retirements();
    const alert = opts.warning.prepare(now);
    // Retire old labels before their replacements, but backgrounds last so
    // the scene stays covered while changed widgets replace the old ones.
    const widgets = next.encode(renew || this.unknown);
    const elements = sceneRetirements
      .concat(stale.filter((element) => element.type !== "rectangle"))
      .map((element) => JSON.stringify(element))
      .concat(
        widgets,
        stale
          .filter((element): boolean => element.type === "rectangle")
          .concat(alert.elements)
          .map((element) => JSON.stringify(element)),
      );
    // Every app view starts with the rear background: renew it to carry the LED
    // without restarting any scrolling label. Firmware rejects an empty batch.
    if (!elements.length && alert.led) elements.push(JSON.stringify(next.items[0]));
    const led = alert.led ? `"led_notification_color":"${alert.led}",` : "";
    const ok = await opts.channel.draw(drawBody(opts.application, elements, led), true);
    if (widgets.length) onBar.hold(next.items, Date.now());
    opts.warning.complete(alert, ok, Date.now());
    if (!ok) {
      // A draw that carried only the warning's own elements left the view as it
      // was; the warning presenter retries those itself.
      if (sceneRetirements.length || widgets.length || stale.length) this.unknown = true;
      queue.retry = now + REFUSED_RETRY_MS;
      return false;
    }
    if (sceneRetirements.length) opts.engine.retired();
    this.accepted(renew, now);
    return true;
  }

  /** The bar accepted the draw of `next`. */
  private accepted(renew: boolean, now: number): void {
    const { next, queue } = this;
    this.ackKey = next.key;
    next.accepted();
    this.onBar.accepted(next.items, Date.now());
    queue.retry = 0;
    if (renew) {
      const hold = this.opts.renewalHold();
      queue.renew = Math.min(Math.max(now + RENEW_MS, hold), now + LEASE_MS - LEASE_MARGIN_MS);
    }
    if (this.unknown) {
      // Transport is back: follow up with the complete latest view.
      this.unknown = false;
      queue.renew = 0;
      queue.dirty = true;
    }
  }
}

export function createPainter(opts: PainterOptions): Painter {
  return new UiPainter(opts);
}
