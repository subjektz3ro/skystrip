// SPDX-License-Identifier: GPL-2.0-or-later
// Reading the timestamps providers send.
import assert from "node:assert/strict";
import test from "node:test";
import { isoInstant, realDateTime } from "../../shared/util/time.ts";

test("realDateTime accepts only moments that exist on the calendar and the clock", () => {
  const cases: [number[], boolean][] = [
    [[2026, 1, 1, 0, 0, 0], true],
    [[2026, 12, 31, 23, 59, 59], true],
    [[2028, 2, 29, 12, 0, 0], true], // a leap year
    [[2026, 2, 29, 12, 0, 0], false],
    [[2100, 2, 29, 12, 0, 0], false], // a century that is not a leap year
    [[2000, 2, 29, 12, 0, 0], true], // and one that is
    [[2026, 4, 31, 12, 0, 0], false],
    [[2026, 0, 10, 12, 0, 0], false],
    [[2026, 13, 10, 12, 0, 0], false],
    [[2026, 6, 0, 12, 0, 0], false],
    [[2026, 6, 15, 24, 0, 0], false],
    [[2026, 6, 15, 12, 60, 0], false],
    [[2026, 6, 15, 12, 0, 60], false],
  ];
  for (const [[year, month, day, hour, minute, second], real] of cases) {
    assert.equal(realDateTime(year, month, day, hour, minute, second), real, [year, month, day, hour].join("-"));
  }
});

test("an instant in UTC is read to the millisecond", () => {
  assert.equal(isoInstant("2026-11-28T17:51:30.25Z"), Date.UTC(2026, 10, 28, 17, 51, 30, 250));
});

test("an instant's offset is taken away to give UTC", () => {
  assert.equal(isoInstant("2026-11-28T11:51:00-06:00"), Date.UTC(2026, 10, 28, 17, 51));
  assert.equal(isoInstant("2026-11-29T03:21:00+09:30"), Date.UTC(2026, 10, 28, 17, 51), "a half-hour offset");
});

test("seconds may be left out", () => {
  assert.equal(isoInstant("2026-11-28T17:51Z"), Date.UTC(2026, 10, 28, 17, 51));
});

test("the date and time may be parted by a space", () => {
  assert.equal(isoInstant("2026-11-28 17:51Z"), Date.UTC(2026, 10, 28, 17, 51));
});

test("an instant without an offset is refused: its zone would be a guess", () => {
  assert.ok(Number.isNaN(isoInstant("2026-11-28T17:51:00")));
});

test("a date the calendar does not have is refused rather than rolled over", () => {
  assert.ok(Number.isNaN(isoInstant("2026-02-29T12:00:00Z")), "29 February in a common year");
  assert.ok(Number.isNaN(isoInstant("2026-04-31T12:00:00Z")), "31 April");
});

test("an offset of more than 23 hours or more than 59 minutes is refused", () => {
  assert.ok(Number.isNaN(isoInstant("2026-11-28T17:51:00+24:00")), "24 hours");
  assert.ok(Number.isNaN(isoInstant("2026-11-28T17:51:00+05:60")), "60 minutes");
});

test("an offset of 23 hours 59 minutes either side of UTC is read", () => {
  assert.equal(isoInstant("2026-11-28T23:59:00+23:59"), Date.UTC(2026, 10, 28), "ahead of UTC");
  assert.equal(isoInstant("2026-11-28T00:00:00-23:59"), Date.UTC(2026, 10, 28, 23, 59), "behind UTC");
});

/** A well-formed timestamp padded with zero fractions of a second to `length` characters. */
const paddedTo = (length: number) => "2026-11-28T17:51:30." + "0".repeat(length - 21) + "Z";

test("a timestamp of 64 characters is read", () => {
  assert.equal(isoInstant(paddedTo(64)), Date.UTC(2026, 10, 28, 17, 51, 30));
});

test("a timestamp longer than 64 characters is refused, however well formed", () => {
  assert.ok(Number.isNaN(isoInstant(paddedTo(65))));
});

test("year zero is refused", () => {
  assert.ok(Number.isNaN(isoInstant("0000-06-15T12:00:00Z")));
});

test("year one is the earliest year read", () => {
  assert.equal(new Date(isoInstant("0001-01-01T00:00:00Z")).getUTCFullYear(), 1);
});

test("a year below 100 is that year, not one in the 1900s", () => {
  assert.equal(new Date(isoInstant("0099-01-01T00:00:00Z")).getUTCFullYear(), 99);
});
