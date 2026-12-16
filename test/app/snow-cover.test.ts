// SPDX-License-Identifier: GPL-2.0-or-later
// The snow record is optional work after a poll: the weather is shown first,
// and the scene is drawn again once the record says what snow lies.
import assert from "node:assert/strict";
import test from "node:test";
import type { LiveWeather } from "../../shared/weather/client.ts";
import type { Place } from "../../shared/model/place.ts";
import { appHarness, deferred } from "../helpers/app.ts";
import { openLocationMethod } from "../helpers/onboarding.ts";

test("the scene is drawn again with the snow the record says still lies", async (t) => {
  const h = appHarness(t);
  h.setConditions({ temp_c: -2, snow_depth_m: 0 });
  const pending = deferred<void>();
  h.refreshSnowCover.mock.mockImplementation(async (_place: Place, live: LiveWeather, valid: () => boolean) => {
    await pending.promise;
    if (valid() && live.model.scene) live.model.scene.snow_depth_m = 0.06;
  });
  await h.start();
  assert.equal(h.scenes.at(-1)?.weather.snow_depth_m, 0, "the weather scene is published first");
  assert.equal(h.refreshSnowCover.mock.callCount(), 0);
  await h.advance(1000);
  assert.equal(h.refreshSnowCover.mock.callCount(), 1);
  pending.resolve();
  await h.advance(0);
  assert.equal(h.scenes.at(-1)?.weather.snow_depth_m, 0.06);
});

test("the snow record follows the daily history in the same optional job", async (t) => {
  const h = appHarness(t);
  const order: string[] = [];
  h.refreshFoliage.mock.mockImplementation(async () => {
    order.push("history");
  });
  h.refreshSnowCover.mock.mockImplementation(async () => {
    order.push("snow record");
  });
  await h.start();
  await h.advance(1000);
  assert.deepEqual(order, ["history", "snow record"]);
});

test("opening the location editor invalidates a pending snow record", async (t) => {
  const h = appHarness(t);
  const pending = deferred<void>();
  let valid = () => true;
  h.refreshSnowCover.mock.mockImplementation(async (_place: Place, _live: LiveWeather, wanted: () => boolean) => {
    valid = wanted;
    await pending.promise;
  });
  await h.start();
  await h.advance(1000);
  assert.equal(valid(), true);
  await openLocationMethod(h, "zip");
  assert.equal(valid(), false);
  const count = h.scenes.length;
  pending.resolve();
  await h.advance(0);
  assert.equal(h.scenes.length, count, "the cancelled job cannot refresh the old scene");
});
