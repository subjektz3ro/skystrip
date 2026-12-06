// SPDX-License-Identifier: GPL-2.0-or-later
// Which places the National Weather Service is asked about at all.
import assert from "node:assert/strict";
import test from "node:test";
import { nwsCovers } from "../../shared/weather/nws.ts";

/** Whether a place at these coordinates, with this much else recorded, is asked about. */
const covered = (lat: number, lon: number, rest: { country?: string } = {}) => nwsCovers({ lat, lon, ...rest });

test("a place recorded as in the US or a US territory is covered, wherever its coordinates are", () => {
  assert.ok(covered(52.52, 13.4, { country: "US" }), "US, at Berlin's coordinates");
  assert.ok(covered(13.47, 144.75, { country: "GU" }), "GU");
  for (const country of ["PR", "VI", "MP", "AS"]) assert.ok(covered(0, 0, { country }), country);
});

test("a place recorded as in another country is not covered, even at US coordinates", () => {
  assert.ok(!covered(41.97, -87.9, { country: "DE" }), "DE, at Chicago's coordinates");
  assert.ok(!covered(43.65, -79.38, { country: "CA" }), "CA");
});

test("without a country, a point inside the US or a territory is covered", () => {
  const inside = { Chicago: [41.88, -87.63], Anchorage: [61.22, -149.9], Honolulu: [21.31, -157.86] };
  const territories = { "San Juan": [18.47, -66.11], Guam: [13.47, 144.75], "Pago Pago": [-14.28, -170.7] };
  for (const [name, [lat, lon]] of Object.entries({ ...inside, ...territories })) assert.ok(covered(lat, lon), name);
});

test("with neither country nor ZIP, a point anywhere else is not covered", () => {
  const outside = { Berlin: [52.52, 13.4], Sydney: [-33.87, 151.21], Tokyo: [35.68, 139.69], Nairobi: [-1.29, 36.82] };
  for (const [name, [lat, lon]] of Object.entries(outside)) assert.ok(!covered(lat, lon), name);
  assert.ok(!covered(19.43, -99.13), "Mexico City");
});
