// SPDX-License-Identifier: GPL-2.0-or-later
// The saved place's time zone and offset, from the weather provider, the
// saved place or the National Weather Service, whichever has named one.
import assert from "node:assert/strict";
import test from "node:test";
import type { App } from "../../shared/app/context.ts";
import { clockAt, liveOffset, placeZone } from "../../shared/app/local-clock.ts";
import type { Place } from "../../shared/model/place.ts";
import type { LiveWeather } from "../../shared/weather/client.ts";
import { weather } from "../helpers/app.ts";

/** Noon in Chicago on 6 March 2026, two days before clocks go forward. */
const NOW = Date.UTC(2026, 2, 6, 18);
const CENTRAL_STANDARD = -6 * 3600;
const CENTRAL_DAYLIGHT = -5 * 3600;
const PLACE: Place = { zip: "", name: "Chicago", lat: 41.88, lon: -87.63 };

/**
 * The parts of the app these functions read: the last weather, the saved
 * place, and the zone the National Weather Service named for it.
 */
function app(live: LiveWeather | null, weatherServiceZone: string | null = null, savedZone?: string): App {
  const fake = {
    live,
    state: { place: { ...PLACE, timezone: savedZone } },
    weatherClient: { metadata: () => ({ coverage: null, timezone: weatherServiceZone }) },
  };
  return fake as unknown as App;
}

/** Weather reported with `offset` and, unless it is undefined, the provider's zone. */
function reported(offset: number, zone: string | undefined): LiveWeather {
  const live = weather(NOW, offset);
  live.model.timezone = zone;
  return live;
}

/** The live offset with `live` as the last weather. */
const liveOffsetOf = (live: LiveWeather) => liveOffset(app(live), live, NOW);

test("now is shown in the zone's own offset when the provider agrees with it", () => {
  assert.equal(liveOffsetOf(reported(CENTRAL_STANDARD, "America/Chicago")), CENTRAL_STANDARD);
});

test("now is shown in the provider's offset when the zone is unknown", () => {
  assert.equal(liveOffsetOf(reported(CENTRAL_STANDARD, undefined)), CENTRAL_STANDARD);
});

test("now is shown in the provider's offset when the zone table disagrees with it", () => {
  // London is on GMT in March; the provider says an hour ahead.
  assert.equal(liveOffsetOf(reported(3600, "Europe/London")), 3600);
});

test("a later hour is resolved by the zone's own rules across a change of clocks", () => {
  const afterChange = NOW + 3 * 24 * 3600 * 1000;
  assert.deepEqual(clockAt(app(reported(CENTRAL_STANDARD, "America/Chicago")), afterChange), {
    offset: CENTRAL_DAYLIGHT,
    utc: false,
  });
});

test("a later hour is labelled UTC when the zone is unknown", () => {
  assert.deepEqual(clockAt(app(reported(CENTRAL_STANDARD, undefined)), NOW + 3600_000), { offset: 0, utc: true });
});

test("the provider's zone is preferred to the place's own and the weather service's", () => {
  const known = app(reported(CENTRAL_STANDARD, "America/Chicago"), "America/Denver", "America/Phoenix");
  assert.equal(placeZone(known), "America/Chicago");
});

test("without the provider's zone, the place's own is used before the weather service's", () => {
  assert.equal(
    placeZone(app(reported(CENTRAL_STANDARD, undefined), "America/Denver", "America/Chicago")),
    "America/Chicago",
  );
});

test("the weather service's zone is used when nothing else names one", () => {
  assert.equal(placeZone(app(null, "America/Denver")), "America/Denver");
});

test("a zone saved with the place gives local time when the provider names none", () => {
  const savedOnly = app(reported(CENTRAL_STANDARD, undefined), null, "America/Chicago");
  assert.deepEqual(clockAt(savedOnly, NOW), { offset: CENTRAL_STANDARD, utc: false });
});

test("before any weather has arrived, the place's zone gives local time unchecked", () => {
  assert.deepEqual(clockAt(app(null, null, "America/Chicago"), NOW), { offset: CENTRAL_STANDARD, utc: false });
});

test("before any weather has arrived, a place with no known zone is in UTC", () => {
  assert.deepEqual(clockAt(app(null), NOW), { offset: 0, utc: true });
});
