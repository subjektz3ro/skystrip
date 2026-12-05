// SPDX-License-Identifier: GPL-2.0-or-later
// The warning card: its two lines in the panel font, and the bitmap frames
// that scroll them.
import assert from "node:assert/strict";
import test from "node:test";
import { alertBitmap, alertElement, alertPlan, alertText } from "../../shared/alerts/card.ts";
import { composite } from "../helpers/xpm.ts";

const thunderstormCard = () => alertPlan("Severe Thunderstorm Warning", "UNTIL 9:00 PM");

/** A card for an event far too long to scroll past, which ends in "Emergency". */
const overlongCard = () => alertPlan("W".repeat(240) + " Emergency", "UNTIL 11/28 11:55 PM");

test("card text is upper case in the panel font's characters, with accents folded and other symbols dropped", () => {
  assert.equal(alertText("Sévère ① ﬂóð Ōcean Warning"), "SEVERE 1 FLOD OCEAN WARNING");
});

test("letters that have no accent to drop are spelt as they are in place names", () => {
  assert.equal(alertText("Łódź Øresund Straße"), "LODZ ORESUND STRASSE");
});

test("text with no character the font has is a question mark", () => {
  assert.equal(alertText("☁️雪⚠️"), "?");
});

test("an event too long to scroll past is replaced by its hazard class", () => {
  assert.equal(overlongCard().event, "WEATHER EMERGENCY");
});

test("a card is two lines of five-row glyphs", () => {
  const plan = overlongCard();
  assert.equal(plan.rows.length, 2);
  assert.equal(plan.rows[0].length, 5);
});

test("even the longest card scrolls past in at most 240 frames", () => {
  assert.ok(overlongCard().frames <= 240);
});

test("even the longest card holds under 6000 pixels of text", () => {
  assert.ok(overlongCard().rows.flat().join("").length < 6000);
});

test("an event or a deadline longer than the feed allows is refused", () => {
  assert.throws(() => alertPlan("W".repeat(257), "UNTIL 9:00 PM"), /labels/, "a 257-character event");
  assert.throws(() => alertPlan("Tornado Warning", "W".repeat(65)), /labels/, "a 65-character deadline");
});

test("text over 1024 characters is refused", () => {
  assert.throws(() => alertText("A".repeat(1025)), /budget/);
});

test("the card is a single bitmap in front of everything else", () => {
  const first = alertElement(thunderstormCard(), 0);
  assert.equal(first.type, "xpmbitmap");
  assert.equal(first.z_index, 40);
});

test("a frame's bitmap is under 1400 characters", () => {
  assert.ok(alertBitmap(thunderstormCard(), 0).length < 1400);
});

test("the frame after the last is the first again", () => {
  const plan = thunderstormCard();
  assert.deepEqual(composite([alertElement(plan, 0)]), composite([alertElement(plan, plan.frames)]));
});

test("a long line moves from one frame to the next", () => {
  const plan = thunderstormCard();
  assert.notDeepEqual(composite([alertElement(plan, 0)]), composite([alertElement(plan, 1)]));
});

test("a negative or fractional frame number is refused", () => {
  const plan = thunderstormCard();
  assert.throws(() => alertBitmap(plan, -1), /frame/, "-1");
  assert.throws(() => alertBitmap(plan, 0.5), /frame/, "0.5");
});
