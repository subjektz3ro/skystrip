// SPDX-License-Identifier: GPL-2.0-or-later
// The one request that asks for a place's warnings, and what counts as an answer.
import assert from "node:assert/strict";
import test from "node:test";
import type { TestContext } from "node:test";
import { fetchAlerts } from "../../shared/alerts/fetch.ts";
import { CapState } from "../../shared/alerts/cap-state.ts";
import { PLACE } from "../helpers/weather.ts";

const NO_WARNINGS = '{"features":[]}';

/** The alert service answering every request with `body` and `status`. */
function alertService(t: TestContext, body = NO_WARNINGS, status = 200) {
  return t.mock.method(globalThis, "fetch", async () => new Response(body, { status }));
}

/** The one request made for `PLACE`'s warnings. */
async function request(t: TestContext) {
  const fetch = alertService(t);
  await fetchAlerts(PLACE, () => true);
  const [url, options] = fetch.mock.calls[0].arguments as unknown as [
    string,
    { headers: Record<string, string>; dispatcher?: unknown },
  ];
  return { url: new URL(url), options };
}

test("warnings are asked for at the place's point, for actual Severe and Extreme alerts", async (t) => {
  const { url } = await request(t);
  assert.equal(url.origin, "https://api.weather.gov");
  assert.equal(url.searchParams.get("point"), "41.9742,-87.9073");
  assert.equal(url.searchParams.get("status"), "actual");
  assert.equal(url.searchParams.get("severity"), "Severe,Extreme");
});

test("the request names the app and carries no device certificate", async (t) => {
  const { options } = await request(t);
  assert.equal(options.dispatcher, undefined);
  assert.match(options.headers["User-Agent"], /^WeatherStrip\//);
});

test("a complete reply with no features is an answer: there are no warnings", async (t) => {
  alertService(t);
  const state = new CapState();
  state.commit(await fetchAlerts(PLACE, () => true), Date.now());
  assert.equal(state.current, null);
});

test("a reply cut off mid-stream is an error", async (t) => {
  alertService(t, '{"features":[');
  await assert.rejects(
    fetchAlerts(PLACE, () => true),
    /Incomplete/,
  );
});

test("an HTTP error is an error, whatever the body says", async (t) => {
  alertService(t, '{"features":[', 503);
  await assert.rejects(
    fetchAlerts(PLACE, () => true),
    /unavailable/,
  );
});

test("a poll superseded while it was in flight is an error even when the reply is complete", async (t) => {
  alertService(t);
  await assert.rejects(
    fetchAlerts(PLACE, () => false),
    /unavailable/,
  );
});

/** Countries the National Weather Service does not cover, for places recorded in them. */
const ABROAD = ["DE", "CA", "JP", "MX"];

test("a place outside the US is never asked about", async (t) => {
  const fetch = alertService(t);
  for (const country of ABROAD) await fetchAlerts({ ...PLACE, country }, () => true);
  assert.equal(fetch.mock.callCount(), 0, "no request leaves the bar");
});

test("a place outside the US never has warnings", async (t) => {
  alertService(t);
  const state = new CapState();
  for (const country of ABROAD) {
    state.commit(await fetchAlerts({ ...PLACE, country }, () => true), Date.now());
    assert.equal(state.current, null, country);
  }
});

test("a place in a US territory is asked about", async (t) => {
  const fetch = alertService(t);
  await fetchAlerts({ ...PLACE, country: "PR" }, () => true);
  assert.equal(fetch.mock.callCount(), 1);
});
