// SPDX-License-Identifier: GPL-2.0-or-later
// A warning as the National Weather Service alert feed carries it.

/** The moment the alert fixtures are in force at: midnight UTC on 27 November 2026. */
export const ALERT_NOW = Date.parse("2026-11-27T00:00:00Z");

/**
 * The CAP identifier of the message a test calls `name`. The feed's own have
 * a 40-digit hash where the name is.
 */
export function capIdentifier(name: string): string {
  return `urn:oid:2.49.0.1.840.0.${name}.001.1`;
}

/** The feed's address for that message. */
function messageUrl(name: string): string {
  return "https://api.weather.gov/alerts/" + capIdentifier(name);
}

/**
 * How the feed names the earlier message `name` in the `references` of one
 * that updates it: by address and by CAP identifier, with who sent it and when.
 */
export function reference(name: string) {
  return {
    "@id": messageUrl(name),
    identifier: capIdentifier(name),
    sender: "w-nws.webmaster@noaa.gov",
    sent: "2026-11-26T17:55:00-06:00",
  };
}

/**
 * One feature of the feed: an observed, Extreme tornado warning that took
 * effect five minutes before `ALERT_NOW` and expires two hours after it.
 * `properties` replaces or adds single fields.
 *
 * The feed names a message two ways, and so does this: the feature's `id` and
 * the properties' `@id` are its address, and the properties' `id` is its CAP
 * identifier.
 */
export function tornadoWarning(name = "a", properties: Record<string, unknown> = {}) {
  return {
    type: "Feature",
    id: messageUrl(name),
    properties: {
      "@id": messageUrl(name),
      id: capIdentifier(name),
      event: "Tornado Warning",
      headline: "Tornado Warning",
      status: "Actual",
      messageType: "Alert",
      severity: "Extreme",
      urgency: "Immediate",
      certainty: "Observed",
      effective: "2026-11-26T23:55:00Z",
      expires: "2026-11-27T02:00:00Z",
      ...properties,
    },
  };
}
