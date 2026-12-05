// SPDX-License-Identifier: GPL-2.0-or-later
// How a warning's end is worded on its card.
import assert from "node:assert/strict";
import test from "node:test";
import { deadlineLabel } from "../../shared/alerts/deadline.ts";
import type { CapAlert } from "../../shared/alerts/cap.ts";
import { verifiedLocalTime } from "../../shared/location/local-time.ts";

/** 1:30 in Chicago on 8 March 2026, half an hour before clocks go forward. */
const NOW = Date.parse("2026-03-08T07:30:00Z");
const CHICAGO_STANDARD = -21600;

/** Local time in Chicago, from a provider that reports `offset` at `NOW`. */
const chicago =
  (offset = CHICAGO_STANDARD) =>
  (at: number) =>
    verifiedLocalTime("America/Chicago", offset, NOW, at);
/** A place whose zone the tables do not know. */
const unknownZone = (at: number) => verifiedLocalTime("Unrecognized/Timezone", 0, NOW, at);

/** A warning that expires tomorrow; `ends` is when its event is over, if the feed said. */
const warning = (ends: string | null) =>
  ({ expires: Date.parse("2026-03-09T08:30:00Z"), ends: ends && Date.parse(ends) }) as CapAlert;

/** A warning whose event ends an hour from `NOW`, a day before it expires. */
const endingToday = () => warning("2026-03-08T08:30:00Z");

test("the deadline is the earlier of end and expiry, in the offset in force at that time", () => {
  assert.equal(deadlineLabel(endingToday(), NOW, chicago()), "UNTIL 3:30 AM");
});

test("the 24-hour clock gives the deadline with a leading zero and no AM or PM", () => {
  assert.equal(deadlineLabel(endingToday(), NOW, chicago(), "24"), "UNTIL 03:30");
});

test("a deadline on another day carries its date", () => {
  assert.equal(deadlineLabel(warning(null), NOW, chicago()), "UNTIL 3/9 3:30 AM");
});

test("a provider offset that disagrees with the zone's rules gives the deadline in UTC", () => {
  assert.equal(deadlineLabel(warning(null), NOW, chicago(-18000)), "UNTIL 3/9 8:30 AM UTC");
});

test("a deadline the zone's rules do not reach is given in UTC, though now is known", () => {
  const knownUntilTomorrow = (at: number) =>
    at < Date.parse("2026-03-09T00:00:00Z") ? chicago()(at) : unknownZone(at);
  assert.equal(deadlineLabel(warning(null), NOW, knownUntilTomorrow), "UNTIL 3/9 8:30 AM UTC");
});

test("an unknown zone gives the deadline in UTC", () => {
  assert.equal(deadlineLabel(warning(null), NOW, unknownZone), "UNTIL 3/9 8:30 AM UTC");
});
