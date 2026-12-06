// SPDX-License-Identifier: GPL-2.0-or-later
// Waiting feedback uses native widgets, so motion needs no JavaScript redraws.
import assert from "node:assert/strict";
import test from "node:test";
import { loadingElements, waitingElement } from "../../shared/display/loading.ts";
import { sameWidget } from "../../shared/display/ui-elements.ts";

for (const phase of ["PEEKING OUTSIDE", "PAINTING", "HOUSE", "1PM"]) {
  test(`the ${phase} wait names its phase above a looping native indicator`, () => {
    const [label, activity] = loadingElements(phase);
    assert.equal(label.type, "text");
    assert.ok(label.type === "text" && label.text === phase);
    assert.equal(label.y, 0);
    assert.ok(activity.type === "animation" && "stock_path" in activity);
    assert.equal(activity.stock_path, "shared/spinner_front_8x8.anim");
    assert.equal(activity.loop, true);
    assert.equal(activity.y, 8);
    assert.ok(activity.x! >= 0 && activity.x! + 8 <= 72);
    assert.ok(activity.y! + 8 <= 16);
  });
}

test("weather, preparation and retry keep the same activity widget without restarting it", () => {
  const weather = loadingElements("PEEKING OUTSIDE");
  const preparing = loadingElements();
  const retrying = loadingElements("PAINTING", true);
  assert.ok(retrying[0].type === "text" && retrying[0].text === "TRYING AGAIN");
  for (const next of [preparing, retrying]) {
    assert.equal(sameWidget(weather[0], next[0]), true);
    assert.deepEqual(weather[1], next[1]);
  }
});

test("the native counter shows time since this attempt, including waits longer than an hour", () => {
  const at = Date.UTC(2026, 11, 4, 12, 0, 0, 750);
  const counter = waitingElement(at);
  assert.equal(counter.type, "countdown");
  assert.ok(counter.type === "countdown");
  assert.equal(counter.timestamp, String(Math.floor(at / 1000)));
  assert.equal(counter.direction, "time_since");
  assert.equal(counter.show_hours, "when_non_zero");
  assert.equal(counter.display, "back");
  assert.equal(sameWidget(counter, waitingElement(at)), true);
  assert.equal(sameWidget(counter, waitingElement(at + 60_000)), false, "a new attempt gets a new time origin");
});
