// SPDX-License-Identifier: GPL-2.0-or-later
// The place read back from the bar's storage.
import assert from "node:assert/strict";
import { test } from "node:test";
import { storedPlace } from "../../shared/location/saved-place.ts";

// A public airport fixture, not anyone's home.
const AIRPORT = { zip: "60666", name: "Chicago O'Hare, IL", lat: 41.9742, lon: -87.9073 };

test("a saved place survives a round trip", () => {
  assert.deepEqual(storedPlace(AIRPORT), AIRPORT);
});

test("a saved place with a malformed coordinate or ZIP is rejected", () => {
  assert.equal(storedPlace({ ...AIRPORT, lat: null }), null, "no latitude");
  assert.equal(storedPlace({ ...AIRPORT, lon: Infinity }), null, "an infinite longitude");
  assert.equal(storedPlace({ ...AIRPORT, zip: "10001<script>" }), null, "more than a ZIP");
});

test("a saved place must be on the globe: the poles and the date line are, a tenth of a degree beyond is not", () => {
  const corner = { ...AIRPORT, lat: -90, lon: 180 };
  assert.deepEqual(storedPlace(corner), corner, "the South Pole on the date line");
  assert.equal(storedPlace({ ...AIRPORT, lat: 90.1 }), null, "north of the North Pole");
  assert.equal(storedPlace({ ...AIRPORT, lon: -180.1 }), null, "west of the date line");
});

test("a saved place whose name leaves nothing the bar can draw is rejected", () => {
  for (const name of ["   ", "\n", "☃"]) {
    assert.equal(storedPlace({ zip: "", name, lat: 0, lon: 0 }), null, JSON.stringify(name));
  }
});
