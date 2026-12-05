// SPDX-License-Identifier: GPL-2.0-or-later
// The warning in force and its acknowledgement, across polls, expiry and
// polls that fail part-way.
import assert from "node:assert/strict";
import test from "node:test";
import { parseCapFeature } from "../../shared/alerts/cap.ts";
import { CapCandidates, CapState } from "../../shared/alerts/cap-state.ts";
import { projectCap } from "../../shared/alerts/cap-stream.ts";
import { MINUTE } from "../../shared/util/time.ts";
import { ALERT_NOW, capIdentifier, reference, tornadoWarning } from "../helpers/alerts.ts";

/** The most warnings one poll may hold. */
const MAX_CANDIDATES = 12;
/** The most characters the warnings one poll holds may take as JSON. */
const MAX_CANDIDATE_CHARS = 8192;
/** The longest headline a warning may have. */
const MAX_HEADLINE = 1024;

/** One poll's worth of features, staged. */
function candidates(...features: unknown[]) {
  const result = new CapCandidates();
  for (const value of features) result.offer(value, ALERT_NOW);
  return result;
}

/** A state whose last poll found these features. */
function stateAfter(...features: unknown[]) {
  const state = new CapState();
  state.commit(candidates(...features), ALERT_NOW);
  return state;
}

/** A poll that went over the memory budget, and the error that reported it. */
function overBudget() {
  const many = new CapCandidates();
  let error: unknown;
  try {
    for (let i = 0; i <= MAX_CANDIDATES; i++) many.offer(tornadoWarning(String(i)), ALERT_NOW);
  } catch (caught) {
    error = caught;
  }
  return { many, error };
}

test("a warning found by a poll becomes the current one", () => {
  assert.equal(stateAfter(tornadoWarning()).current?.identifier, capIdentifier("a"));
});

test("acknowledging a warning a second time changes nothing", () => {
  const state = stateAfter(tornadoWarning());
  assert.equal(state.acknowledge(), true, "the first acknowledgement");
  assert.equal(state.acknowledge(), false);
});

test("a routine update to a warning nobody acknowledged still asks to be acknowledged", () => {
  const state = stateAfter(tornadoWarning());
  const routine = tornadoWarning("b", { references: [reference("a")], messageType: "Update" });
  state.commit(candidates(routine), ALERT_NOW);
  assert.equal(state.acknowledged, false);
});

test("a routine update to an acknowledged warning stays acknowledged", () => {
  const state = stateAfter(tornadoWarning());
  state.acknowledge();
  const routine = tornadoWarning("b", {
    references: [reference("a")],
    messageType: "Update",
    headline: "Updated timing",
    expires: "2026-11-27T03:00:00Z",
  });
  state.commit(candidates(routine), ALERT_NOW);
  assert.equal(state.acknowledged, true);
});

test("an update that names another event of the same rank must be acknowledged again", () => {
  const state = stateAfter(tornadoWarning("b"));
  state.acknowledge();
  // Still an observed, Extreme, Immediate warning: only the hazard has changed.
  const otherHazard = tornadoWarning("c", { references: [reference("b")], event: "Severe Thunderstorm Warning" });
  state.commit(candidates(otherHazard), ALERT_NOW);
  assert.equal(state.acknowledged, false);
});

test("an update that escalates the warning to an emergency must be acknowledged again", () => {
  const state = stateAfter(tornadoWarning("b"));
  state.acknowledge();
  const escalation = tornadoWarning("c", { references: [reference("b")], event: "Tornado Emergency" });
  state.commit(candidates(escalation), ALERT_NOW);
  assert.equal(state.acknowledged, false);
});

test("a warning from a new episode must be acknowledged in its own right", () => {
  const state = stateAfter(tornadoWarning("c"));
  state.acknowledge();
  state.commit(candidates(tornadoWarning("new")), ALERT_NOW);
  assert.equal(state.acknowledged, false);
  assert.equal(state.acknowledge(), true);
});

/** An acknowledged Extreme warning ending in ten minutes, over a Severe one expiring in twenty. */
function twoWarnings() {
  const state = stateAfter(
    tornadoWarning("a", { ends: "2026-11-27T00:10:00Z" }),
    tornadoWarning("b", { severity: "Severe", expires: "2026-11-27T00:20:00Z" }),
  );
  state.acknowledge();
  return state;
}

test("when the current warning ends, the next most pressing one takes its place without a poll", () => {
  const state = twoWarnings();
  state.expire(ALERT_NOW + 10 * MINUTE);
  assert.equal(state.current?.identifier, capIdentifier("b"));
});

test("a warning that takes an expired one's place has not been acknowledged", () => {
  const state = twoWarnings();
  state.expire(ALERT_NOW + 10 * MINUTE);
  assert.equal(state.acknowledged, false);
});

test("when the last warning expires there is none", () => {
  const state = twoWarnings();
  state.expire(ALERT_NOW + 10 * MINUTE);
  state.expire(ALERT_NOW + 20 * MINUTE);
  assert.equal(state.current, null);
});

test("a poll that finds nothing clears the warning", () => {
  const state = stateAfter(tornadoWarning());
  state.commit(candidates(), ALERT_NOW);
  assert.equal(state.current, null);
});

test("clearing the state, as for a new place, drops the warning and its acknowledgement", () => {
  const state = stateAfter(tornadoWarning());
  state.acknowledge();
  state.clear();
  assert.equal(state.current, null);
  assert.equal(state.acknowledged, false);
});

test("only a Severe or Extreme Warning or Emergency becomes the current warning", () => {
  const state = stateAfter(
    tornadoWarning("a", { event: "Super-warning" }),
    tornadoWarning("b", { severity: "Moderate" }),
  );
  assert.equal(state.current, null);
});

/**
 * The event of the current warning after a poll that found a Tornado Emergency
 * and a Tornado Warning, alike in every other field but their identifiers.
 */
function currentEvent(emergencyId: string, warningId: string) {
  const emergency = tornadoWarning(emergencyId, { event: "Tornado Emergency" });
  return stateAfter(tornadoWarning(warningId), emergency).current?.event;
}

test("an Emergency becomes the current warning ahead of a Warning alike in every other measure", () => {
  // Both ways round, so that the order of the identifiers cannot be what decides.
  assert.equal(currentEvent("a", "b"), "Tornado Emergency");
  assert.equal(currentEvent("b", "a"), "Tornado Emergency");
});

test("a poll cut off mid-stream leaves the current warning in force", async () => {
  const state = stateAfter(tornadoWarning());
  const staged = new CapCandidates();
  const response = new Response('{"features":[' + JSON.stringify(tornadoWarning("b")) + ",");
  await assert.rejects(async () => {
    await projectCap(response, (value) => staged.offer(value, ALERT_NOW));
    state.commit(staged, ALERT_NOW);
  });
  assert.equal(state.current?.identifier, capIdentifier("a"));
});

test("twelve warnings fit a poll's memory budget", () => {
  const twelve = Array.from({ length: MAX_CANDIDATES }, (_, i) => tornadoWarning(String(i)));
  assert.doesNotThrow(() => candidates(...twelve), /budget/);
});

test("a thirteenth warning puts a poll over its memory budget", () => {
  assert.throws(() => {
    throw overBudget().error;
  }, /budget/);
});

/**
 * Eight warnings that come to exactly `chars` characters of JSON as the poll
 * holds them, padded in their headlines.
 */
function warningsOfSize(chars: number) {
  const names = ["a", "b", "c", "d", "e", "f", "g", "h"];
  const bare = names.map((name) => parseCapFeature(tornadoWarning(name, { headline: "" }), ALERT_NOW));
  let padding = chars - JSON.stringify(bare).length;
  return names.map((name) => {
    const length = Math.min(padding, MAX_HEADLINE);
    padding -= length;
    return tornadoWarning(name, { headline: "x".repeat(length) });
  });
}

test("warnings that fill a poll's memory budget to the character fit it", () => {
  assert.doesNotThrow(() => candidates(...warningsOfSize(MAX_CANDIDATE_CHARS)), /budget/);
});

test("warnings one character over a poll's memory budget put it over, however few they are", () => {
  assert.throws(() => candidates(...warningsOfSize(MAX_CANDIDATE_CHARS + 1)), /budget/);
});

test("a poll that went over budget cannot be committed", () => {
  const state = stateAfter(tornadoWarning());
  assert.throws(() => state.commit(overBudget().many, ALERT_NOW), /invalidated/);
});

test("a poll that went over budget leaves the warning in force as it was", () => {
  const state = stateAfter(tornadoWarning());
  try {
    state.commit(overBudget().many, ALERT_NOW);
  } catch {
    // Refused, as the test before this one shows.
  }
  assert.equal(state.current?.identifier, capIdentifier("a"));
});
