// SPDX-License-Identifier: GPL-2.0-or-later
// Optional foliage work cannot hold up the first weather or outlive its place.
import assert from "node:assert/strict";
import test from "node:test";
import type { LiveWeather } from "../../shared/weather/client.ts";
import type { Place } from "../../shared/model/place.ts";
import { appHarness, deferred, weather } from "../helpers/app.ts";
import { openLocationMethod } from "../helpers/onboarding.ts";

test("weather and settings remain usable while foliage history is pending", async (t) => {
  const h = appHarness(t);
  const pending = deferred<void>();
  h.refreshFoliage.mock.mockImplementation(async (_place: Place, live: LiveWeather, valid: () => boolean) => {
    await pending.promise;
    if (valid()) live.foliage = 0;
  });
  await h.start();
  assert.ok(h.scenes.length > 0, "the weather scene is published first");
  assert.equal(h.refreshFoliage.mock.callCount(), 0);
  await h.advance(1000);
  assert.equal(h.refreshFoliage.mock.callCount(), 1);
  assert.ok(!h.texts("front").includes("PEEKING OUTSIDE"));
  assert.ok(h.texts("back").some((text) => text.startsWith("Local weather:")));
  await h.press("ok");
  assert.ok(h.texts("back").includes("SETTINGS 1/9"));
  await h.press("back");
  assert.ok(!h.texts("front").includes("PEEKING OUTSIDE"));
  pending.resolve();
  await h.advance(0);
  assert.equal(h.scenes.at(-1)?.foliage, 0);
  assert.equal(h.scenes.at(-1)?.weather.temp_c, 10);
});

test("due warnings are checked before optional foliage, using the same serial queue", async (t) => {
  const h = appHarness(t);
  const order: string[] = [];
  const pending = deferred<Response>();
  h.metadata.mock.mockImplementation(() => ({ coverage: true, timezone: "America/Chicago" }));
  h.fetchWeather.mock.mockImplementation(async () => {
    order.push("weather");
    return weather();
  });
  h.fetch.mock.mockImplementation(async () => {
    order.push("warnings");
    return pending.promise;
  });
  h.refreshFoliage.mock.mockImplementation(async () => {
    order.push("foliage");
  });
  await h.start();
  await h.advance(3000);
  assert.deepEqual(order, ["weather", "warnings"], "foliage must not start a second network job");
  pending.resolve(new Response('{"features":[]}'));
  await h.advance(1000);
  assert.deepEqual(order, ["weather", "warnings", "foliage"]);
});

test("opening the location editor invalidates a pending foliage reply", async (t) => {
  const h = appHarness(t);
  const pending = deferred<void>();
  let valid = () => true;
  h.refreshFoliage.mock.mockImplementation(async (_place: Place, _live: LiveWeather, wanted: () => boolean) => {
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
