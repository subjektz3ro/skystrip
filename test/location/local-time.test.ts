// SPDX-License-Identifier: GPL-2.0-or-later
// Local time from the bundled IANA transition tables, checked against the
// platform's own time-zone database and, for changes too recent for it,
// against their published dates.
import assert from "node:assert/strict";
import test from "node:test";
import rules from "../../shared/data/us-timezones.json" with { type: "json" };
import { localOffset, verifiedLocalTime } from "../../shared/location/local-time.ts";

test("US offsets match the platform IANA database around every DST boundary, including territories", () => {
  for (const zone of Object.keys(rules.zones)) {
    const format = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longOffset" });
    for (const year of [2020, 2026, 2035, 2099]) {
      for (const month of [2, 10]) {
        for (let day = 1; day <= 15; day++) {
          for (let hour = 4; hour <= 13; hour++) {
            const now = Date.UTC(year, month, day, hour);
            const name = format.formatToParts(now).find((part) => part.type === "timeZoneName")!.value;
            const parts = /GMT([+-])(\d\d):(\d\d)/.exec(name);
            const expected = parts
              ? (Number(parts[2]) * 3600 + Number(parts[3]) * 60) * (parts[1] === "-" ? -1 : 1)
              : 0;
            assert.equal(localOffset(zone, now), expected, `${zone} ${new Date(now).toISOString()}`);
          }
        }
      }
    }
  }
});

for (const zone of [
  "Europe/London",
  "Europe/Berlin",
  "Australia/Sydney",
  "Australia/Lord_Howe",
  "Pacific/Auckland",
  "Pacific/Chatham",
  "Asia/Kolkata",
  "Asia/Kathmandu",
  "America/St_Johns",
  "America/Santiago",
  "Pacific/Apia",
  "Etc/GMT+12",
  "UTC",
]) {
  test("worldwide local offsets match independent IANA formatting: " + zone, () => {
    const fmt = new Intl.DateTimeFormat("en", { timeZone: zone, timeZoneName: "longOffset" });
    for (const year of [2020, 2026, 2030, 2040]) {
      for (let month = 0; month < 12; month++) {
        for (let day = 1; day <= 31; day += 3) {
          const at = Date.UTC(year, month, day, 1, 30);
          const name = fmt.formatToParts(at).find((p) => p.type === "timeZoneName")!.value;
          const match = /GMT([+-])(\d\d):(\d\d)/.exec(name);
          const expected = match ? (Number(match[2]) * 3600 + Number(match[3]) * 60) * (match[1] === "-" ? -1 : 1) : 0;
          assert.equal(localOffset(zone, at), expected, zone + " " + new Date(at).toISOString());
        }
      }
    }
  });
}

// Node's bundled ICU predates these IANA 2026 changes. Check authoritative
// transition facts, also covered by the Python tzdata oracle, instead.
test("recent IANA changes survive stale host ICU rules", () => {
  assert.equal(localOffset("Africa/Casablanca", Date.UTC(2026, 8, 19)), 3600, "Casablanca before 20 September");
  assert.equal(localOffset("Africa/Casablanca", Date.UTC(2026, 8, 22)), 0, "Casablanca after it");
  assert.equal(localOffset("America/Winnipeg", Date.UTC(2026, 10, 2)), -18000, "Winnipeg");
  assert.equal(localOffset("America/Havana", Date.UTC(2026, 10, 2)), -14400, "Havana");
});

test("a zone's offset is unknown beyond the last year its rules were bundled for", () => {
  assert.equal(localOffset("America/Chicago", Date.UTC(2100, 0, 1)), null);
});

// The worldwide table runs from 2020 to the end of 2040. Paris is on +1 in winter.
const WORLD_TABLE_END = Date.UTC(2041, 0, 1);

test("a zone outside the US is known to the last millisecond of the worldwide table, and not after it", () => {
  assert.equal(localOffset("Europe/Paris", WORLD_TABLE_END - 1), 3600, "the last millisecond of 2040");
  assert.equal(localOffset("Europe/Paris", WORLD_TABLE_END), null, "the first of 2041");
});

test("local time asked for beyond the worldwide table is UTC, though the provider's offset was verified", () => {
  assert.deepEqual(verifiedLocalTime("Europe/Paris", 3600, WORLD_TABLE_END - 1, WORLD_TABLE_END), {
    offset: 0,
    utc: true,
  });
});

// US clocks fall back at 07:00 UTC on 1 November 2026: Chicago is on -5 before it and -6 after.
const BEFORE_FALL_BACK = Date.UTC(2026, 10, 1, 5);
const AFTER_FALL_BACK = Date.UTC(2026, 10, 1, 8);

test("an hour beyond a clock change takes the offset in force at that hour", () => {
  assert.deepEqual(verifiedLocalTime("America/Chicago", -18000, BEFORE_FALL_BACK, AFTER_FALL_BACK), {
    offset: -21600,
    utc: false,
  });
});

test("without a zone the offset is UTC", () => {
  assert.deepEqual(verifiedLocalTime(null, -18000, BEFORE_FALL_BACK, AFTER_FALL_BACK), { offset: 0, utc: true });
});

test("a provider offset that disagrees with the bundled zone table falls back to UTC", () => {
  // The table has Chicago on -5 at this moment; the provider says -6.
  assert.deepEqual(verifiedLocalTime("America/Chicago", -21600, BEFORE_FALL_BACK, AFTER_FALL_BACK), {
    offset: 0,
    utc: true,
  });
});
