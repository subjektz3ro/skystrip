// SPDX-License-Identifier: GPL-2.0-or-later
// The fake clock itself, which the app harness and the scene engine's suite
// rely on: the order in which it runs timers and the promise callbacks they
// queue.
import assert from "node:assert/strict";
import test from "node:test";
import { fakeClock } from "./clock.ts";

/**
 * Sets a timer, due in a second, that records its name when it runs and again
 * from a promise callback it queues.
 */
function recordingTimer(name: string, events: string[]) {
  setTimeout(() => {
    events.push(name);
    void Promise.resolve().then(() => events.push(`${name}'s promise callback`));
  }, 1000);
}

test("of two timers due at the same instant, the second runs after the promise callbacks the first queued", async (t) => {
  const clock = fakeClock(t, 0);
  const events: string[] = [];
  recordingTimer("first", events);
  recordingTimer("second", events);
  await clock.advance(1000);
  assert.deepEqual(events, ["first", "first's promise callback", "second", "second's promise callback"]);
});
