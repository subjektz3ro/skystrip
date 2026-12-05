// SPDX-License-Identifier: GPL-2.0-or-later
// Which warning is showing and which have been acknowledged, from one poll
// of the alert feed to the next. Nothing here fetches or draws.
import { capDeadline, compareCap, keepCapAcknowledgement, parseCapFeature, visualCap } from "./cap.ts";
import type { CapAlert } from "./cap.ts";

/** Most warnings one poll may hold. */
const MAX_CANDIDATES = 12;
/** Largest the held warnings may be as JSON, in characters. */
const MAX_CANDIDATE_CHARS = 8192;

/** Whether two alerts agree in every field that is shown, ranked or used to tell episodes apart. */
function same(left: CapAlert | null, right: CapAlert | null): boolean {
  if (!left || !right) return left === right;
  return (
    left.identifier === right.identifier &&
    left.event === right.event &&
    left.headline === right.headline &&
    left.severity === right.severity &&
    left.urgency === right.urgency &&
    left.certainty === right.certainty &&
    left.effective === right.effective &&
    left.expires === right.expires &&
    left.ends === right.ends &&
    left.references.length === right.references.length &&
    left.references.every((reference, i) => reference === right.references[i])
  );
}

/**
 * The warnings found by one poll, staged until the whole response has been
 * read.
 *
 * Keep only visual candidates. Moderate watches cannot become Severe without
 * a new CAP message, and retaining their long descriptions buys no capability.
 * Budget failure invalidates this entire poll; it cannot turn into all-clear.
 */
export class CapCandidates {
  private alerts: CapAlert[] = [];
  private invalid = false;

  /**
   * Considers one feature of the feed. Of two with the same identifier, the
   * more pressing is kept.
   */
  offer(value: unknown, now: number): void {
    const alert = parseCapFeature(value, now);
    if (!alert || !visualCap(alert)) return;
    const previous = this.alerts.findIndex((held) => held.identifier === alert.identifier);
    if (previous >= 0 && compareCap(this.alerts[previous], alert) >= 0) return;
    if (previous >= 0) this.alerts[previous] = alert;
    else this.alerts.push(alert);
    if (
      this.invalid ||
      this.alerts.length > MAX_CANDIDATES ||
      JSON.stringify(this.alerts).length > MAX_CANDIDATE_CHARS
    ) {
      this.invalid = true;
      this.alerts = [];
      throw new Error("CAP candidates exceed the memory budget");
    }
  }

  /**
   * The warnings still in force at `now`, most pressing first. Throws if the
   * poll went over budget.
   */
  finish(now: number): CapAlert[] {
    if (this.invalid) throw new Error("CAP candidate poll was invalidated");
    return this.alerts.filter((alert) => capDeadline(alert) > now).sort((left, right) => compareCap(right, left));
  }
}

/** The warning in force and whether the user has acknowledged it. */
export class CapState {
  private alerts: CapAlert[] = [];
  /** The most pressing warning in force, or null. */
  current: CapAlert | null = null;
  acknowledged = false;

  /**
   * Installs a ranked list. An acknowledgement survives only a change within
   * the same episode that is no more pressing.
   */
  private select(alerts: CapAlert[]): void {
    const next = alerts[0] || null;
    const previous = this.current;
    if (!next) this.acknowledged = false;
    else if (!same(previous, next)) this.acknowledged = this.acknowledged && keepCapAcknowledgement(previous, next);
    this.alerts = alerts;
    this.current = next;
  }

  /** Publishes a completed poll. */
  commit(candidates: CapCandidates, now: number): void {
    this.select(candidates.finish(now));
  }

  /** Drops warnings whose deadline has passed, between polls. */
  expire(now: number): void {
    this.select(this.alerts.filter((alert) => capDeadline(alert) > now));
  }

  /** Drops every warning: the place is outside coverage, or another place was chosen. */
  clear(): void {
    this.select([]);
  }

  /** Marks the current warning as seen; false if there is none or it already was. */
  acknowledge(): boolean {
    if (!this.current || this.acknowledged) return false;
    this.acknowledged = true;
    return true;
  }
}
