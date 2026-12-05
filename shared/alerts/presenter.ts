// SPDX-License-Identifier: GPL-2.0-or-later
// Puts the warning card on the display and takes it off again. The card goes
// out in the painter's draws, on the one display channel. An element the bar
// may have accepted is remembered until the bar accepts its retirement, even
// when a reply is lost or the warning is acknowledged during the request.
import { ALERT_LEASE_SECONDS, alertElement, alertPlan } from "./card.ts";
import type { AlertPlan } from "./card.ts";
import { retirement } from "../display/channel.ts";
import type { Element } from "../display/channel.ts";

/** The notification LED's colour while a warning is in force, as #rrggbbaa. */
const REMINDER_LED = "#FF2222FF";
/** The LED colour is sent again this often, in milliseconds. */
const REMINDER_INTERVAL_MS = 5000;

/** What one draw should carry for the warning, handed back to `complete` with the outcome. */
interface Attempt {
  /** The warning state the attempt was prepared for; a reply for an older one changes less. */
  version: number;
  frame: number;
  /** True when `elements` removes the card instead of drawing it. */
  retire: boolean;
  elements: Element[];
  /** LED colour to send with this draw, when the reminder is due. */
  led?: string;
}

/**
 * Decides what each draw sends for the current warning: the next frame of its
 * card, the removal of a card that is no longer wanted, and the LED reminder
 * that stays on after the card has been acknowledged.
 */
export class AlertPresenter {
  /** The card being shown, or null when there is no warning or it was acknowledged. */
  private plan: AlertPlan | null = null;
  /** The labels and acknowledgement last given to `update`, to detect a change. */
  private key = "";
  private version = 0;
  private frame = 0;
  /** Time at which the next frame is due, in milliseconds. */
  private nextFrame = 0;
  /** A warning is in force, acknowledged or not, so the LED is lit. */
  private reminder = false;
  private nextLed = 0;
  /** The card frame that may be on the display, with the time its lease runs out. */
  private possiblyDrawn: Element | null = null;
  private leaseEnd = 0;

  /** Whether a card is showing, which covers the scene. */
  get active(): boolean {
    return this.plan !== null;
  }

  /** The card's two lines as drawn, or undefined when no card is showing. */
  get labels(): { event: string; expiry: string } | undefined {
    return this.plan ? { event: this.plan.event, expiry: this.plan.expiry } : undefined;
  }

  /** Sets the warning to show; `event` is null for none. Returns whether anything changed. */
  update(event: string | null, expiry: string, acknowledged: boolean): boolean {
    const key = event === null ? "" : JSON.stringify([event, expiry, acknowledged]);
    if (this.key === key) return false;
    this.key = key;
    this.version++;
    this.plan = event && !acknowledged ? alertPlan(event, expiry) : null;
    this.reminder = event !== null;
    this.frame = 0;
    this.nextFrame = 0;
    this.nextLed = 0;
    return true;
  }

  /** Whether a draw is needed now: a frame, a removal, or the LED reminder. */
  due(now: number): boolean {
    return Boolean(
      (this.plan && now >= this.nextFrame) ||
      (!this.plan && this.possiblyDrawn && now < this.leaseEnd) ||
      (this.reminder && now >= this.nextLed),
    );
  }

  /**
   * The warning's part of a draw at `now`. Nothing advances until `complete`
   * reports the outcome.
   */
  prepare(now: number): Attempt {
    let elements: Element[] = [];
    let retire = false;
    if (this.plan && now >= this.nextFrame) {
      const element = alertElement(this.plan, this.frame);
      this.possiblyDrawn = element;
      this.leaseEnd = now + ALERT_LEASE_SECONDS * 1000;
      elements = [element];
    } else if (!this.plan && this.possiblyDrawn) {
      if (now < this.leaseEnd) {
        retire = true;
        elements = [retirement(this.possiblyDrawn)];
      } else {
        // The lease has run out: the firmware has dropped the card by itself.
        this.possiblyDrawn = null;
      }
    }
    return {
      version: this.version,
      frame: this.frame,
      retire,
      elements,
      led: this.reminder && now >= this.nextLed ? REMINDER_LED : undefined,
    };
  }

  /**
   * Records the outcome of a draw. An accepted removal always counts; frame
   * and LED timing advance only if the warning has not changed since.
   */
  complete(attempt: Attempt, accepted: boolean, now: number): void {
    if (attempt.elements.length && !attempt.retire) this.leaseEnd = now + ALERT_LEASE_SECONDS * 1000;
    if (!accepted) return;
    if (attempt.retire) this.possiblyDrawn = null;
    if (attempt.version !== this.version) return;
    if (attempt.led) this.nextLed = now + REMINDER_INTERVAL_MS;
    if (attempt.elements.length && !attempt.retire && this.plan) {
      this.frame = (attempt.frame + 1) % this.plan.frames;
      this.nextFrame = now + 1000 / this.plan.fps;
    }
  }
}
