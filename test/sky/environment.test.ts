// SPDX-License-Identifier: GPL-2.0-or-later
// The sun, the moon's phase and lunar eclipses, checked against well-known
// astronomical events. Tolerances are generous: these tests pin the
// equations to the sky, not to a particular ephemeris. Moonrise and moonset
// are checked against events computed independently with Astral.
import assert from "node:assert/strict";
import test from "node:test";
import fixture from "../fixtures/lunar-horizon.json" with { type: "json" };
import {
  eclipseState,
  environmentAt,
  lunarPhase,
  lunarPosition,
  solarElevation,
} from "../../shared/sky/environment.ts";
import { HOUR, MINUTE } from "../../shared/util/time.ts";

const EQUINOX_NOON = Date.UTC(2026, 2, 20, 12);
const JUNE_SOLSTICE_NOON = Date.UTC(2026, 5, 21, 12);
const DECEMBER_SOLSTICE_NOON = Date.UTC(2026, 11, 21, 12);

/**
 * Greatest eclipse of the total lunar eclipse of 14 March 2025; totality ran
 * from 06:26 to 07:31 UTC.
 */
const TOTALITY = Date.UTC(2025, 2, 14, 6, 58);

test("the sun stands near the zenith at local noon on the equator at an equinox", () => {
  assert.ok(solarElevation(EQUINOX_NOON, 0, 0) > 85);
  // Local noon is six hours earlier 90 degrees east, and six hours later 90 degrees west.
  assert.ok(solarElevation(EQUINOX_NOON - 6 * HOUR, 0, 90) > 85);
  assert.ok(solarElevation(EQUINOX_NOON + 6 * HOUR, 0, -90) > 85);
});

test("the sun is far below the horizon at local midnight on the equator at an equinox", () => {
  assert.ok(solarElevation(EQUINOX_NOON - 12 * HOUR, 0, 0) < -85);
});

test("the sun is on the horizon at sunrise on the equator at an equinox", () => {
  const sunrise = solarElevation(EQUINOX_NOON - 6 * HOUR, 0, 0);
  assert.ok(Math.abs(sunrise) < 4, String(sunrise));
});

test("the noon sun at an equinox stands as high as the latitude is far from the pole", () => {
  for (const latitude of [-60, -30, 30, 45, 60]) {
    const elevation = solarElevation(EQUINOX_NOON, latitude, 0);
    assert.ok(Math.abs(elevation - (90 - Math.abs(latitude))) < 2, `${latitude}: ${elevation}`);
  }
});

test("the sun is overhead on each tropic at its own solstice", () => {
  assert.ok(solarElevation(JUNE_SOLSTICE_NOON, 23.44, 0) > 88);
  assert.ok(solarElevation(DECEMBER_SOLSTICE_NOON, -23.44, 0) > 88);
  assert.ok(solarElevation(JUNE_SOLSTICE_NOON, -23.44, 0) < 45, "and low over the other one");
});

test("the high Arctic has a midnight sun in June", () => {
  assert.ok(solarElevation(JUNE_SOLSTICE_NOON - 12 * HOUR, 80, 0) > 5);
});

test("the high Arctic has no sun at noon in December", () => {
  assert.ok(solarElevation(DECEMBER_SOLSTICE_NOON, 80, 0) < -5);
});

test("the sun's elevation stays finite at the poles", () => {
  for (const latitude of [-90, 90]) assert.ok(Number.isFinite(solarElevation(EQUINOX_NOON, latitude, 0)));
});

/** How far `phase` is from `expected` on the 28-step cycle, the short way round. */
function phaseDistance(phase: number, expected: number): number {
  const apart = Math.abs(phase - expected) % 28;
  return Math.min(apart, 28 - apart);
}

test("lunar phase runs from 0 at new moon through 14 at full moon to 28", () => {
  const known: [string, number, number][] = [
    ["new moon, 29 March 2025", Date.UTC(2025, 2, 29, 10, 58), 0],
    ["first quarter, 6 March 2025", Date.UTC(2025, 2, 6, 16, 32), 7],
    ["full moon, 14 March 2025", Date.UTC(2025, 2, 14, 6, 55), 14],
    ["last quarter, 22 March 2025", Date.UTC(2025, 2, 22, 11, 29), 21],
    ["new moon, 9 November 2026", Date.UTC(2026, 10, 9, 7, 2), 0],
    ["full moon, 24 November 2026", Date.UTC(2026, 10, 24, 14, 53), 14],
  ];
  for (const [name, at, expected] of known) {
    const phase = lunarPhase(at);
    assert.ok(phase >= 0 && phase < 28, `${name}: ${phase} is on the scale`);
    assert.ok(phaseDistance(phase, expected) < 1.5, `${name}: ${phase}`);
  }
});

test("lunar phase grows by about one step a day", () => {
  const start = Date.UTC(2025, 2, 1);
  for (let day = 0; day < 60; day++) {
    const step = lunarPhase(start + (day + 1) * 24 * HOUR) - lunarPhase(start + day * 24 * HOUR);
    // Either an ordinary day's growth, or the wrap from 28 back to 0 at new moon.
    assert.ok((step > 0.5 && step < 1.5) || (step < -26 && step > -28), `day ${day}: ${step}`);
  }
});

test("lunar phase is taken at the place's local date", () => {
  const at = Date.UTC(2025, 2, 14, 6, 55);
  assert.ok(lunarPhase(at, 12 * 3600) > lunarPhase(at, -12 * 3600), "a later local date is a later phase");
});

test("the moon is in the umbra at the height of the total eclipse of 14 March 2025", () => {
  const eclipse = eclipseState(TOTALITY);
  assert.ok(eclipse);
  assert.equal(eclipse.in_umbra, true);
  assert.ok(eclipse.obscuration > 0.99, "totally covered");
  assert.ok(Math.abs(eclipse.umbra_dx) < 0.5, "at greatest eclipse the shadow is neither arriving nor leaving");
  assert.ok(eclipse.umbra_r > 2 && eclipse.umbra_r < 3.5, "the umbra is about 2.7 moons wide there");
});

test("the same eclipse is partial an hour and a half earlier, the shadow still arriving", () => {
  const partial = eclipseState(Date.UTC(2025, 2, 14, 5, 30)); // partial phase: 05:09 to 06:26 UTC
  assert.ok(partial?.in_umbra);
  assert.ok(partial.obscuration > 0.05 && partial.obscuration < 0.6, String(partial.obscuration));
  assert.ok(partial.umbra_dx < 0, "the shadow is still arriving");
});

test("an hour before its partial phase, the same eclipse is only penumbral", () => {
  const penumbral = eclipseState(Date.UTC(2025, 2, 14, 4, 30)); // penumbral from 03:57 UTC
  assert.ok(penumbral);
  assert.equal(penumbral.in_umbra, false);
  assert.equal(penumbral.obscuration, 0);
});

test("other total lunar eclipses are found too", () => {
  for (const greatest of [Date.UTC(2025, 8, 7, 18, 11), Date.UTC(2026, 2, 3, 11, 33)]) {
    const eclipse = eclipseState(greatest);
    assert.ok(eclipse?.in_umbra && eclipse.obscuration > 0.99, new Date(greatest).toISOString());
  }
});

test("there is no eclipse on an ordinary full-moon night, nor before or after one", () => {
  assert.equal(eclipseState(Date.UTC(2025, 3, 13, 0, 22)), null, "the full moon of 13 April 2025");
  assert.equal(eclipseState(Date.UTC(2025, 2, 14, 3)), null, "an hour before the penumbra arrives");
  assert.equal(eclipseState(Date.UTC(2025, 2, 14, 12)), null, "two hours after it has left");
  assert.equal(eclipseState(Date.UTC(2025, 2, 29, 10, 58)), null, "a new moon");
});

test("an eclipse is reported only where the moon is above the horizon", () => {
  // At 06:58 UTC the eclipsed moon was high over Chicago and below the horizon in Delhi.
  const chicago = environmentAt(TOTALITY, 41.97, -87.9, -18000);
  assert.ok(chicago.lunar.elevation > chicago.lunar.horizon);
  assert.equal(chicago.eclipse?.in_umbra, true);

  const delhi = environmentAt(TOTALITY, 28.6, 77.2, 19800);
  assert.ok(delhi.lunar.elevation < delhi.lunar.horizon);
  assert.equal(delhi.eclipse, null);
});

test("the moon crosses the local horizon within three minutes of each independent moonrise and moonset", () => {
  for (const item of fixture.events) {
    const above = (timestamp: number) => {
      const p = environmentAt(timestamp, item.latitude, item.longitude, item.offset).lunar;
      return p.elevation > p.horizon;
    };
    const label = JSON.stringify(item);
    const rising = item.kind === "rise";
    // Astral's hourly interpolation and refraction convention differ from
    // the instantaneous USNO upper-limb horizon. A three-minute bracket
    // covers that documented difference, including grazing Alaskan events.
    assert.equal(above(item.timestamp - 3 * MINUTE), !rising, label + " before");
    assert.equal(above(item.timestamp + 3 * MINUTE), rising, label + " after");
  }
});

test("the moon's position does not depend on the place's UTC offset", () => {
  for (const item of fixture.events) {
    assert.deepEqual(
      environmentAt(item.timestamp, item.latitude, item.longitude, 0).lunar,
      environmentAt(item.timestamp, item.latitude, item.longitude, item.offset).lunar,
      "a timezone offset cannot move the physical moon: " + JSON.stringify(item),
    );
  }
});

test("the moon's position stays finite and on its arc at both poles all year", () => {
  for (const latitude of [-90, 90]) {
    for (let month = 0; month < 12; month++) {
      const p = lunarPosition(Date.UTC(2026, month, 15), latitude, -156);
      assert.ok(Number.isFinite(p.elevation) && Number.isFinite(p.horizon), `${latitude}, month ${month}`);
      assert.ok(p.arc >= 0 && p.arc <= 1, `${latitude}, month ${month}: arc ${p.arc}`);
    }
  }
});

// Independent Astral hourly samples at a public rounded northern Alaska
// location put the moon below the horizon all of Jan 15, above on Jun 15.
for (const [day, month, offset, visible] of [
  ["15 January", 0, -32400, false],
  ["15 June", 5, -28800, true],
] as const) {
  test(`in northern Alaska the moon stays ${visible ? "up" : "down"} all of ${day}`, () => {
    for (let hour = 0; hour < 24; hour++) {
      const p = lunarPosition(Date.UTC(2026, month, 15, hour) - offset * 1000, 71, -156);
      assert.equal(p.elevation > p.horizon, visible, `local hour ${hour}`);
    }
  });
}

test("an impossible place or time is refused", () => {
  const at = Date.UTC(2026, 0, 1);
  for (const [latitude, longitude, offset] of [
    [91, 0, 0],
    [0, 181, 0],
    [0, 0, 14 * 3600 + 1],
    [NaN, 0, 0],
  ]) {
    assert.throws(() => environmentAt(at, latitude, longitude, offset), /Invalid sky location or time/);
  }
  assert.throws(() => environmentAt(Infinity, 0, 0, 0), /Invalid sky location or time/);
});
