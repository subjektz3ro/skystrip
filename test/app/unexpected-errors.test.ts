// SPDX-License-Identifier: GPL-2.0-or-later
// An error that nothing else catches, thrown inside the one-second tick or
// while an input event is handled: it is logged, and the next tick or event
// is handled as usual, instead of the error ending in the firmware's handler.
import assert from "node:assert/strict";
import test from "node:test";
import type { TestContext } from "node:test";
import { CapState } from "../../shared/alerts/cap-state.ts";
import { APP_NAME } from "../../shared/util/identity.ts";
import { appHarness } from "../helpers/app.ts";

/** How often the app ticks. */
const TICK_MS = 1000;
/** The message of the error the tests throw. */
const FAILURE = "Unexpected failure";

/** The running app on the live scene. */
async function running(t: TestContext) {
  const h = appHarness(t);
  await h.start();
  return h;
}

/**
 * Makes the next call that drops expired warnings throw: the tick and the
 * handling of an input event both begin with one. Returns the mock, which
 * counts every such call from now on, the one that throws included.
 */
function failNextExpiry(t: TestContext) {
  const expire = t.mock.method(CapState.prototype, "expire");
  expire.mock.mockImplementationOnce(() => {
    throw Error(FAILURE);
  });
  return expire;
}

test("a throw inside one second's tick is logged, and the next second's tick still runs", async (t) => {
  const h = await running(t);
  const expire = failNextExpiry(t);
  await assert.doesNotReject(h.advance(TICK_MS), "the error goes no further than the tick");
  assert.deepEqual(h.errors, [`${APP_NAME}: ${FAILURE}`]);
  await h.advance(TICK_MS);
  assert.equal(expire.mock.callCount(), 2, "the next second's tick expires warnings again");
});

test("a throw while an input event is handled is logged, and the next event is still handled", async (t) => {
  const h = await running(t);
  failNextExpiry(t);
  await assert.doesNotReject(h.press("ok"), "the error goes no further than the input handler");
  assert.deepEqual(h.errors, [`${APP_NAME}: ${FAILURE}`]);
  await h.press("ok");
  assert.deepEqual(h.texts("front"), ["1/9 UNITS", "Fahrenheit"], "the second press opens Settings");
});
