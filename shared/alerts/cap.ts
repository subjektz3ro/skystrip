// SPDX-License-Identifier: GPL-2.0-or-later
// Which CAP alerts count as warnings worth interrupting for. A product's name
// does not establish its severity: only actual, active warnings and
// emergencies qualify.
import { isoInstant, MAX_TIMESTAMP_CHARS } from "../util/time.ts";

/** One alert from the feed, validated. Times are milliseconds since the epoch. */
export interface CapAlert {
  identifier: string;
  /** Identifiers of the earlier messages this one updates, sorted. */
  references: string[];
  event: string;
  headline: string;
  status: string;
  messageType: string;
  severity: string;
  urgency: string;
  certainty: string;
  effective: number;
  onset: number | null;
  expires: number;
  ends: number | null;
}

// CAP's scales, least pressing first; an alert ranks by its position.
const SEVERITY = ["unknown", "minor", "moderate", "severe", "extreme"];
const URGENCY = ["unknown", "past", "future", "expected", "immediate"];
const CERTAINTY = ["unknown", "unlikely", "possible", "likely", "observed"];

/** Words that mark a message as a rehearsal rather than a real warning. */
const REHEARSAL = /\b(?:test|drill|exercise)\b/i;

// Longest accepted field values, in characters.
const MAX_IDENTIFIER = 512;
export const MAX_EVENT = 256;
const MAX_HEADLINE = 1024;
/** Status, message type, severity, urgency and certainty are single words. */
const MAX_CODE = 32;

/** The most earlier messages one alert may reference. */
export const MAX_REFERENCES = 64;
/** A reference written as "sender,identifier,sent" carries this much besides its identifier. */
const REFERENCE_OVERHEAD = 96;

/** The value as a plain object. Throws for anything else. */
function requiredRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid CAP object");
  return value as Record<string, unknown>;
}

/**
 * The trimmed string, which may be empty. Throws unless it is a string within
 * `limit` and free of control characters.
 */
function boundedText(value: unknown, limit: number): string {
  if (typeof value !== "string") throw new Error("Invalid CAP string");
  const valueText = value.trim();
  // eslint-disable-next-line no-control-regex -- control characters are exactly what is rejected here
  if (valueText.length > limit || /[\x00-\x1f\x7f]/.test(valueText)) throw new Error("Invalid CAP text");
  return valueText;
}

/** As `boundedText`, and throws when nothing is left after trimming. */
function requiredText(value: unknown, limit: number): string {
  const valueText = boundedText(value, limit);
  if (!valueText) throw new Error("Invalid CAP text");
  return valueText;
}

/**
 * An ISO 8601 timestamp with an explicit zone, as milliseconds since the
 * epoch. Throws unless it names a real calendar date and time.
 */
function requiredTime(value: unknown): number {
  const instant = isoInstant(requiredText(value, MAX_TIMESTAMP_CHARS));
  if (Number.isNaN(instant)) throw new Error("Invalid CAP timestamp");
  return instant;
}

/** As `requiredTime`, or null when the field is absent or empty. */
function optionalTime(value: unknown): number | null {
  return value == null || value === "" ? null : requiredTime(value);
}

/**
 * The identifier of a feature's properties or of a reference object, under
 * whichever name the feed used.
 */
function identifierOf(object: Record<string, unknown>): unknown {
  return "identifier" in object ? object.identifier : "id" in object ? object.id : object["@id"];
}

/**
 * The identifiers an alert refers to, without duplicates and sorted. The feed
 * gives them as a list of strings or objects; CAP XML gives one string of
 * space-separated "sender,identifier,sent" triples.
 */
function references(value: unknown): string[] {
  if (value == null || value === "") return [];
  let values: unknown[];
  if (typeof value === "string") {
    values = requiredText(value, MAX_REFERENCES * (MAX_IDENTIFIER + REFERENCE_OVERHEAD))
      .split(/\s+/)
      .map((item) => {
        const parts = item.split(",");
        return parts.length === 3 ? parts[1] : item;
      });
  } else if (Array.isArray(value)) {
    values = value;
  } else {
    throw new Error("Invalid CAP references");
  }
  if (values.length > MAX_REFERENCES) throw new Error("Too many CAP references");
  const result: string[] = [];
  for (const item of values) {
    const reference = typeof item === "string" ? item : identifierOf(requiredRecord(item));
    const identifier = requiredText(reference, MAX_IDENTIFIER);
    if (!result.includes(identifier)) result.push(identifier);
  }
  return result.sort((left, right) => compare(left.toLowerCase(), right.toLowerCase()));
}

/**
 * One feature of the alert feed as an alert that is in force at `now`, or
 * null. Tests, drills, cancellations, and alerts not yet effective or already
 * over are not alerts.
 */
export function parseCapFeature(value: unknown, now: number): CapAlert | null {
  try {
    const feature = requiredRecord(value);
    const properties = requiredRecord(feature.properties);
    if ("type" in feature && feature.type !== "Feature") return null;
    const alert: CapAlert = {
      // The feed names a message twice. Its properties carry the CAP
      // identifier, which is what a later message's references repeat; the
      // feature's own `id` is the feed's address for it, a different string.
      // Episodes are matched on identifiers, so the address stands in only
      // when the properties give none, absent or null. One they give that is
      // empty or not a string makes the feature malformed, as a bad reference
      // does, and it is passed over.
      identifier: requiredText(identifierOf(properties) ?? feature.id, MAX_IDENTIFIER),
      event: requiredText(properties.event, MAX_EVENT),
      headline: properties.headline == null ? "" : boundedText(properties.headline, MAX_HEADLINE),
      status: requiredText(properties.status, MAX_CODE),
      messageType: requiredText(properties.messageType, MAX_CODE),
      severity: requiredText(properties.severity, MAX_CODE),
      urgency: requiredText(properties.urgency, MAX_CODE),
      certainty: requiredText(properties.certainty, MAX_CODE),
      effective: requiredTime(properties.effective),
      onset: optionalTime(properties.onset),
      expires: requiredTime(properties.expires),
      ends: optionalTime(properties.ends),
      references: references(properties.references),
    };
    if (
      alert.status.toLowerCase() !== "actual" ||
      !["alert", "update"].includes(alert.messageType.toLowerCase()) ||
      REHEARSAL.test(alert.event) ||
      REHEARSAL.test(alert.headline) ||
      alert.effective > now ||
      capDeadline(alert) <= now
    ) {
      return null;
    }
    return alert;
  } catch {
    // Everything that can throw above is one of this module's own checks: a
    // field is missing, of the wrong type, too long, or not a real time. A
    // feature like that cannot be ranked or given a deadline, so it is passed
    // over like any other entry that is not a warning, and the rest of the
    // poll stands. Nothing here reads the network or shared state, so no
    // other kind of failure can be hidden by this.
    return null;
  }
}

/** When the alert stops applying: the earlier of its expiry and the end of the event. */
export function capDeadline(alert: CapAlert): number {
  return alert.ends === null ? alert.expires : Math.min(alert.expires, alert.ends);
}

/**
 * The product class named by the event's last word: 2 for an Emergency, 1 for a
 * Warning, 0 for anything else.
 */
function product(alert: CapAlert): number {
  const word = alert.event.toLowerCase().split(/\s+/).pop();
  return word === "emergency" ? 2 : word === "warning" ? 1 : 0;
}

/**
 * Whether the alert earns the warning card: a Warning or Emergency of Severe or
 * Extreme severity.
 */
export function visualCap(alert: CapAlert): boolean {
  return ["severe", "extreme"].includes(alert.severity.toLowerCase()) && product(alert) > 0;
}

function extremeCap(alert: CapAlert): boolean {
  return visualCap(alert) && alert.severity.toLowerCase() === "extreme";
}

function compare(left: string | number, right: string | number): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** How pressing an alert is, most significant measure first; higher is more pressing. */
function ranks(alert: CapAlert): number[] {
  return [
    Number(extremeCap(alert)),
    SEVERITY.indexOf(alert.severity.toLowerCase()),
    product(alert),
    URGENCY.indexOf(alert.urgency.toLowerCase()),
    CERTAINTY.indexOf(alert.certainty.toLowerCase()),
  ];
}

/** The ranks, then fields that only make the order total and repeatable. */
function sortKey(alert: CapAlert): (string | number)[] {
  return [
    ...ranks(alert),
    alert.effective,
    alert.expires,
    alert.identifier.toLowerCase(),
    alert.event.toLowerCase(),
    alert.headline.toLowerCase(),
  ];
}

/** Orders alerts from least to most pressing; 0 only for alerts alike in every compared field. */
export function compareCap(left: CapAlert, right: CapAlert): number {
  const leftKey = sortKey(left);
  const rightKey = sortKey(right);
  for (let i = 0; i < leftKey.length; i++) {
    const result = compare(leftKey[i], rightKey[i]);
    if (result) return result;
  }
  for (let i = 0; i < Math.min(left.references.length, right.references.length); i++) {
    const result = compare(left.references[i], right.references[i]);
    if (result) return result;
  }
  return compare(left.references.length, right.references.length);
}

/**
 * Whether two messages belong to one event: they share an identifier, directly
 * or through a reference.
 */
function sameCapEpisode(left: CapAlert, right: CapAlert): boolean {
  const ids = [left.identifier, ...left.references];
  return [right.identifier, ...right.references].some((id) => ids.includes(id));
}

/**
 * Whether an acknowledgement of `previous` still covers `next`: the same
 * episode and event, and no measure of it has become more pressing.
 */
export function keepCapAcknowledgement(previous: CapAlert | null, next: CapAlert): boolean {
  if (!previous || !sameCapEpisode(previous, next) || previous.event.toLowerCase() !== next.event.toLowerCase()) {
    return false;
  }
  const previousRanks = ranks(previous);
  return ranks(next).every((rank, i) => rank <= previousRanks[i]);
}
