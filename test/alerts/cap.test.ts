// SPDX-License-Identifier: GPL-2.0-or-later
// Which features of the alert feed count as warnings in force, and when an
// acknowledgement of one still covers the message that replaces it.
import assert from "node:assert/strict";
import test from "node:test";
import { keepCapAcknowledgement, parseCapFeature } from "../../shared/alerts/cap.ts";
import { ALERT_NOW, reference, tornadoWarning } from "../helpers/alerts.ts";

/** The feature as an alert in force, or null. */
const parsed = (id = "a", properties: Record<string, unknown> = {}) =>
  parseCapFeature(tornadoWarning(id, properties), ALERT_NOW);

test("a message that is not an actual alert in force is passed over", () => {
  const cases: [string, Record<string, unknown>][] = [
    ["an event named as a test", { event: "Test Tornado Warning" }],
    ["a cancellation", { messageType: "Cancel" }],
    ["an exercise", { status: "Exercise" }],
    ["one not yet effective", { effective: "2026-11-27T00:01:00Z" }],
    ["an expiry on a day the month does not have", { expires: "2026-02-31T20:00:00Z" }],
    ["a reference whose identifier is null", { references: [{ identifier: null, id: "valid" }] }],
    ["an identifier that is empty", { id: "" }],
  ];
  for (const [name, properties] of cases) assert.equal(parsed("a", properties), null, name);
});

/** The warning "a" as the feed would send it without these fields of its properties. */
function lacking(...fields: string[]) {
  const feature = tornadoWarning("a");
  const properties: Record<string, unknown> = feature.properties;
  for (const field of fields) delete properties[field];
  return feature;
}

test("a warning is known by its CAP identifier, which is how a later message refers to it", () => {
  assert.equal(parsed("a")?.identifier, "urn:oid:2.49.0.1.840.0.a.001.1");
});

test("a warning whose properties carry no identifier is known by the feed's address for it", () => {
  assert.equal(
    parseCapFeature(lacking("id", "@id"), ALERT_NOW)?.identifier,
    "https://api.weather.gov/alerts/urn:oid:2.49.0.1.840.0.a.001.1",
  );
});

test("a feature with no identifier anywhere is passed over", () => {
  assert.equal(parseCapFeature({ ...lacking("id", "@id"), id: null }, ALERT_NOW), null);
});

test("a message whose headline marks it as a test, drill or exercise is not a warning", () => {
  for (const headline of [
    "THIS IS A TEST",
    "Test message, please disregard",
    "Statewide tornado drill at 10 AM",
    "Tornado Warning (exercise only)",
  ]) {
    assert.equal(parsed("a", { headline }), null, headline);
  }
});

test("a headline that only contains such a word inside another, or is missing, is still a warning", () => {
  for (const headline of [
    "Tornado Warning issued November 26 at 5:55PM CST",
    "Protest route flooding",
    "Latest update",
    undefined,
  ]) {
    assert.ok(parsed("a", { headline }), String(headline));
  }
});

/** A Severe warning that is expected and likely, so every measure of it has room to rise. */
const MODEST = { severity: "Severe", urgency: "Expected", certainty: "Likely" };

/**
 * Whether an acknowledgement of the modest warning still covers an update of it
 * that differs in `change`.
 */
function acknowledgementKept(change: Record<string, unknown>): boolean {
  const previous = parsed("a", MODEST)!;
  const next = parsed("b", { ...MODEST, ...change, references: [reference("a")], messageType: "Update" })!;
  return keepCapAcknowledgement(previous, next);
}

test("an acknowledgement covers an update that is no more pressing", () => {
  assert.equal(acknowledgementKept({}), true, "an unchanged update");
  assert.equal(acknowledgementKept({ urgency: "Future" }), true, "urgency falls");
  assert.equal(acknowledgementKept({ certainty: "Possible" }), true, "certainty falls");
});

test("an acknowledged warning comes back when its severity, urgency or certainty rises under the same event name", () => {
  assert.equal(acknowledgementKept({ severity: "Extreme" }), false, "severity rises");
  assert.equal(acknowledgementKept({ urgency: "Immediate" }), false, "urgency rises");
  assert.equal(acknowledgementKept({ certainty: "Observed" }), false, "certainty rises");
});

test("an update may name the message it replaces by a reference object, a bare identifier or a CAP triple", () => {
  const earlier = "urn:oid:2.49.0.1.840.0.a.001.1";
  const forms: [string, unknown][] = [
    ["an object, as the feed sends", [reference("a")]],
    ["a bare identifier", [earlier]],
    ["sender,identifier,sent, as CAP XML writes it", `w-nws.webmaster@noaa.gov,${earlier},2026-11-26T17:55:00-06:00`],
  ];
  for (const [form, references] of forms) {
    const update = parsed("b", { references, messageType: "Update" })!;
    assert.equal(keepCapAcknowledgement(parsed("a"), update), true, form);
  }
});
