// SPDX-License-Identifier: GPL-2.0-or-later
// The hours the wheel may step through, how a turn moves between them, and
// how an hour is labelled in the place's own time.
import assert from "node:assert/strict";
import test from "node:test";
import { availableHours, hourLabel, moveHour } from "../../shared/weather/forecast.ts";
import { HOUR } from "../../shared/util/time.ts";
import { clearHours } from "../helpers/weather.ts";

/** 12:15 in Chicago on 29 November 2026. */
const NOW = Date.UTC(2026, 10, 29, 18, 15);
/** The first whole forecast hour after `NOW`. */
const FIRST = Date.UTC(2026, 10, 29, 19);

/** Twenty-four clear hours from `FIRST`, fresh objects on every call. */
const dayAhead = () => clearHours(FIRST, 24, () => ({ tempC: 5 }));

/** What the wheel may step through when `hours` was fetched `age` milliseconds ago. */
const scrubbable = (hours = dayAhead(), age = 0) => availableHours(hours, NOW - age, NOW);

test("a forecast fetched just now offers all twenty-four hours", () => {
  assert.equal(scrubbable().length, 24);
});

test("one detent forward from live selects the first hour", () => {
  assert.equal(moveHour(scrubbable(), null, 1)?.start, FIRST);
});

test("a turn back from live stays live", () => {
  assert.equal(moveHour(scrubbable(), null, -1), null);
});

test("a turn back from the first hour returns to live", () => {
  assert.equal(moveHour(scrubbable(), FIRST, -1), null);
});

test("a turn past the end stops on the final hour", () => {
  const hours = dayAhead();
  assert.equal(moveHour(scrubbable(hours), null, 1000)?.start, hours[23].start);
});

test("a forecast older than two hours offers nothing", () => {
  assert.equal(scrubbable(dayAhead(), 3 * HOUR).length, 0);
});

test("a forecast dated in the future offers nothing", () => {
  assert.equal(scrubbable(dayAhead(), -1).length, 0);
});

test("a missing hour ends the timeline just before it", () => {
  const gapped = dayAhead().filter((_, i) => i !== 2);
  assert.equal(scrubbable(gapped).length, 2);
});

test("an hour that appears twice ends the timeline just before it", () => {
  const hours = dayAhead();
  assert.equal(scrubbable([...hours, hours[1]]).length, 1);
});

test("a first hour with no scene leaves nothing to step through", () => {
  const hours = dayAhead();
  assert.equal(scrubbable([{ ...hours[0], scene: null }, ...hours.slice(1)]).length, 0);
});

// The same forecast asked for again as the clock moves on, as the wheel does on every detent.

test("once the first hour has begun, the timeline starts at the next", () => {
  const hours = dayAhead();
  assert.equal(availableHours(hours, NOW, NOW)[0].start, FIRST, "before it begins");
  assert.equal(availableHours(hours, NOW, FIRST)[0].start, FIRST + HOUR, "once it has begun");
});

test("the last hour leaves the timeline as it begins, though no hour follows it", () => {
  const lastHour = clearHours(FIRST, 1, () => ({ tempC: 5 }));
  assert.equal(availableHours(lastHour, NOW, NOW).length, 1, "before it begins");
  assert.equal(availableHours(lastHour, NOW, FIRST).length, 0, "once it has begun");
});

test("an hour joins the timeline an hour before it begins", () => {
  const fromSecondHour = clearHours(FIRST + HOUR, 23, () => ({ tempC: 5 }));
  assert.equal(availableHours(fromSecondHour, NOW, NOW).length, 0, "more than an hour ahead");
  assert.equal(availableHours(fromSecondHour, NOW, FIRST).length, 23, "an hour ahead");
});

// Provider hours fall at :30 or :45 UTC in these zones.
const FRACTIONAL_ZONES = [
  ["Asia/Kolkata", 19800],
  ["Asia/Kathmandu", 20700],
] as const;

for (const [zone, offset] of FRACTIONAL_ZONES) {
  const now = Date.UTC(2026, 10, 29, 12, 12);
  /** Twenty-five hours on the zone's own hour boundaries, the first one in progress at `now`. */
  const localHours = () => {
    const first = Math.floor((now + offset * 1000) / HOUR) * HOUR - offset * 1000;
    return clearHours(first, 25, () => ({ tempC: 20 }));
  };

  test("a zone on a fractional offset keeps all twenty-four future hours: " + zone, () => {
    assert.equal(availableHours(localHours(), now, now).length, 24);
  });

  test("a missing hour ends a fractional-offset timeline just before it: " + zone, () => {
    const gapped = localHours().filter((_, i) => i !== 4);
    assert.equal(availableHours(gapped, now, now).length, 3);
  });

  test("a repeated hour ends a fractional-offset timeline just before it: " + zone, () => {
    const rows = localHours();
    assert.equal(availableHours([...rows, rows[2]], now, now).length, 1);
  });
}

/** An hour after US clocks fell back on 1 November 2026: 2 AM in Chicago, on -6. */
const AFTER_FALL_BACK = Date.UTC(2026, 10, 1, 8);

test("an hour is labelled in the given offset, with the date in front when asked for", () => {
  assert.equal(hourLabel(AFTER_FALL_BACK, -21600, { date: true }), "11/1 2AM");
});

test("a UTC label says so", () => {
  assert.equal(hourLabel(AFTER_FALL_BACK, 0, { utc: true }), "8AM UTC");
});
