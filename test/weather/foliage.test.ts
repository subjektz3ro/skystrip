// SPDX-License-Identifier: GPL-2.0-or-later
// Partial, misdated or corrupt history must not change the tree state.
import assert from "node:assert/strict";
import test from "node:test";
import { parseFoliage } from "../../shared/weather/foliage.ts";
import { DAY } from "../../shared/util/time.ts";

const today = Date.UTC(2026, 11, 3) / DAY;
function history(offset = 0) {
  return {
    utc_offset_seconds: offset,
    daily: {
      time: Array.from({ length: 400 }, (_, i) => ((today - 400 + i) * DAY) / 1000 - offset),
      temperature_2m_mean: Array<number>(400).fill(0),
    },
  };
}

test("history spans 400 complete local days, including fractional-hour zones", () => {
  for (const offset of [-43200, -21600, 0, 19800, 20700, 50400]) {
    assert.deepEqual(parseFoliage(history(offset), today, 42), { stage: 0, frozen: false });
  }
});

test("a hard week freezes the lake: every day below 0 °C and the week -5 °C or colder", () => {
  const frozen = (week: number[]) => {
    const value = history();
    value.daily.temperature_2m_mean.splice(-7, 7, ...week);
    return parseFoliage(value, today, 42).frozen;
  };
  assert.equal(frozen([-5, -5, -5, -5, -5, -5, -5]), true);
  assert.equal(frozen([-12, -9, -4, -2, -1, -3, -4]), true, "a colder start carries milder days");
  assert.equal(frozen([-8, -8, -8, -8, -8, -8, 0.5]), false, "a single thaw breaks it");
  assert.equal(frozen([-4.9, -4.9, -4.9, -4.9, -4.9, -4.9, -4.9]), false, "cold, but not hard enough");
  assert.equal(frozen([-20, -20, -20, -20, -20, -20, 0]), false, "0 °C is not below freezing");
});

test("malformed or incomplete daily history is rejected", () => {
  const good = history();
  const invalid: unknown[] = [
    null,
    {},
    { ...good, utc_offset_seconds: 50401 },
    { ...good, utc_offset_seconds: NaN },
    { ...good, daily: {} },
    { ...good, daily: { ...good.daily, time: [] } },
    { ...good, daily: { ...good.daily, temperature_2m_mean: [] } },
  ];
  for (const value of [null, "0", NaN, -91, 61]) {
    const temperatures: unknown[] = [...good.daily.temperature_2m_mean];
    temperatures[37] = value;
    invalid.push({ ...good, daily: { ...good.daily, temperature_2m_mean: temperatures } });
  }
  for (const value of [null, "0", NaN, good.daily.time[36], good.daily.time[37] + 3600]) {
    const times: unknown[] = [...good.daily.time];
    times[37] = value;
    invalid.push({ ...good, daily: { ...good.daily, time: times } });
  }
  for (const candidate of invalid) assert.throws(() => parseFoliage(candidate, today, 42), /history unavailable/);
  assert.throws(
    () => parseFoliage(good, today + 1, 42),
    /history unavailable/,
    "yesterday's response cannot mark today complete",
  );
});
