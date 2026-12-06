// SPDX-License-Identifier: GPL-2.0-or-later
// The warning card's part of each draw: its frames, its removal, and the LED
// reminder, including when a reply is lost.
import assert from "node:assert/strict";
import test from "node:test";
import { AlertPresenter } from "../../shared/alerts/presenter.ts";
import { alertBitmap, alertPlan } from "../../shared/alerts/card.ts";

const EVENT = "Tornado Warning";
const EXPIRY = "UNTIL 5:30 PM";
/** The card plays at five frames a second. */
const FRAME_MS = 200;
/** The LED colour is sent again every five seconds: every 25th frame. */
const FRAMES_PER_REMINDER = 25;
const RED = "#FF2222FF";

/** A presenter showing an unacknowledged tornado warning. */
function warned() {
  const display = new AlertPresenter();
  display.update(EVENT, EXPIRY, false);
  return display;
}

/** A presenter whose card the bar accepted at time 0, and which was then acknowledged. */
function acknowledged() {
  const display = warned();
  display.complete(display.prepare(0), true, 0);
  display.update(EVENT, EXPIRY, true);
  return display;
}

test("the card plays its frames in order, one every 200 milliseconds, and starts again after the last", () => {
  const display = warned();
  const plan = alertPlan(EVENT, EXPIRY);
  for (let frame = 0; frame < plan.frames + 1; frame++) {
    const now = frame * FRAME_MS;
    const attempt = display.prepare(now);
    const card = attempt.elements[0];
    assert.ok(card.type === "xpmbitmap");
    assert.equal(card.data, alertBitmap(plan, frame), `frame ${frame}`);
    display.complete(attempt, true, now);
    assert.equal(display.due(now + FRAME_MS - 1), false, `nothing is due before frame ${frame + 1}`);
  }
});

test("the LED colour goes out with the first frame and every five seconds after", () => {
  const display = warned();
  const plan = alertPlan(EVENT, EXPIRY);
  for (let frame = 0; frame < plan.frames + 1; frame++) {
    const now = frame * FRAME_MS;
    const attempt = display.prepare(now);
    assert.equal(Boolean(attempt.led), frame % FRAMES_PER_REMINDER === 0, `frame ${frame}`);
    display.complete(attempt, true, now);
  }
});

test("acknowledging a warning retires its card", () => {
  const retire = acknowledged().prepare(10000);
  assert.equal(retire.elements[0].display_until, "1");
  assert.equal(retire.elements[0].timeout, undefined);
});

/** What an acknowledged warning sends with its card's retirement, and five seconds after it. */
function afterRetirement() {
  const display = acknowledged();
  const retire = display.prepare(10000);
  display.complete(retire, true, 10000);
  return { retire, reminder: display.prepare(15000) };
}

test("an acknowledged warning keeps the red LED", () => {
  const { retire, reminder } = afterRetirement();
  assert.equal(retire.led, RED, "with the card's retirement");
  assert.equal(reminder.led, RED, "and after it");
});

test("once an acknowledged warning's card is gone, nothing but the LED is sent", () => {
  assert.equal(afterRetirement().reminder.elements.length, 0);
});

test("a retirement the bar accepts after the warning has ended is not sent again", () => {
  const display = acknowledged();
  const retire = display.prepare(10000);
  display.update(null, "", false); // the warning ends while the retirement is in flight
  display.complete(retire, true, 10001);
  assert.deepEqual(display.prepare(10002).elements, []);
});

test("once the warning is over nothing more is due", () => {
  const display = acknowledged();
  display.complete(display.prepare(10000), true, 10000);
  display.update(null, "", false);
  assert.equal(display.due(20000), false);
});

/** A card whose draw got no reply, acknowledged while that draw was in flight. */
function acknowledgedDuringLostDraw() {
  const display = warned();
  const posted = display.prepare(0);
  display.update(EVENT, EXPIRY, true);
  display.complete(posted, false, 100);
  return { display, posted };
}

test("a card whose draw got no reply is retired all the same, as it may have landed", () => {
  const { display, posted } = acknowledgedDuringLostDraw();
  const retire = display.prepare(101);
  assert.equal(retire.elements[0].id, posted.elements[0].id);
  assert.equal(retire.elements[0].display_until, "1");
});

test("the retirement is sent again until the bar accepts it", () => {
  const { display } = acknowledgedDuringLostDraw();
  display.complete(display.prepare(101), false, 102);
  assert.equal(display.prepare(103).elements[0].display_until, "1");
});

for (const accepted of [true, false]) {
  test(`a delayed ${accepted ? "accepted" : "lost"} card reply retains ownership until its possible expiry`, () => {
    const display = warned();
    const attempt = display.prepare(0);
    display.update(EVENT, EXPIRY, true);
    display.complete(attempt, accepted, 4000);
    const retire = display.prepare(21000);
    assert.equal(retire.elements[0]?.display_until, "1", "a card applied at 4 s can remain until 24 s");
    display.complete(retire, false, 22000);
    assert.deepEqual(display.prepare(24000).elements, [], "a failed retirement does not renew the card's lease");
  });
}

test("after the bar accepts the retirement the card is not mentioned again", () => {
  const { display } = acknowledgedDuringLostDraw();
  display.complete(display.prepare(104), true, 104);
  assert.equal(display.prepare(20104).elements.length, 0);
});

test("a late reply for a retired card does not hold back a new warning", () => {
  const { display, posted } = acknowledgedDuringLostDraw();
  display.complete(display.prepare(104), true, 104);
  display.update("Flash Flood Emergency", "UNTIL 6:30 PM", false);
  display.complete(posted, true, 20105);
  assert.equal(display.due(20105), true);
  assert.equal(display.prepare(20105).elements[0].display_until, undefined);
});
