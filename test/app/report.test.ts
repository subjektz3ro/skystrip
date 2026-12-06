// SPDX-License-Identifier: GPL-2.0-or-later
// The written report, opened by pressing Start twice on the scene: a page on
// the current weather, then one on the rest of today. Pages turn by
// themselves, or with Start; any other button closes the report.
import assert from "node:assert/strict";
import test from "node:test";
import type { TestContext } from "node:test";
import { SCRUB_REST_MS } from "../../shared/app/scene-flow.ts";
import { LEASE_SECONDS, RENEW_MS } from "../../shared/display/channel.ts";
import { appHarness, snowAhead, weather } from "../helpers/app.ts";
import { PLACE } from "../helpers/weather.ts";
import type { AppHarness, Drawn } from "../helpers/app.ts";
import { reportIdentity } from "../../shared/display/weather.ts";

/**
 * The current weather page stays up for half a minute before the report turns
 * to the rest of today.
 */
const FIRST_PAGE_MS = 30_000;
/** Longer than any page stays up, and shorter than a lease. */
const LONGER_THAN_A_PAGE_MS = 100_000;

/** The running app, with snow in the forecast. */
async function launch(t: TestContext) {
  const h = appHarness(t);
  h.fetchWeather.mock.mockImplementation(async () => snowAhead());
  await h.start();
  return h;
}

/** Presses Start twice, quickly enough to open the report. */
async function openReport(h: AppHarness) {
  await h.press("start");
  await h.advance(100);
  await h.press("start");
}

/** The ids of the report's summary elements on the bar. */
const summaryIds = (h: AppHarness) =>
  [...h.visible.values()].filter((element) => element.text?.startsWith("NOW:")).map((element) => element.id);

test("two quick presses of Start open the report on the current weather", async (t) => {
  const h = await launch(t);
  await openReport(h);
  assert.ok(h.texts().includes("CURRENT WEATHER"));
  assert.ok(h.texts().some((text) => text.startsWith("NOW: 50F, feels 46F.")));
});

/** The front-display summary whose text starts with `start`, as the bar shows it. */
const frontSummary = (h: AppHarness, start: string) =>
  [...h.visible.values()].find((element) => element.display === "front" && element.text?.startsWith(start)) as
    (Drawn & { font?: string }) | undefined;

test("the report's first page identifies current weather beside the outlined Play/Pause key", async (t) => {
  const h = await launch(t);
  await openReport(h);
  assert.equal(h.onBar("cue-start").length, 0, "the large tutorial cue does not cover the weather");
  assert.equal(h.onBar("report-identity")[0]?.data, (reportIdentity("partly", "NOW") as Drawn).data);
  const [hint, ...others] = h.onBar("hint-start-0");
  assert.equal(others.length, 0, "one Start hint");
  assert.deepEqual([hint?.x, hint?.y, hint?.display], [53, 0, "front"]);
  const summary = frontSummary(h, "NOW:");
  assert.equal(summary?.y, 8, "the summary scrolls along the bottom row");
  assert.notEqual(summary?.font, "condensed", "in the font the front menus use");
});

test("the report's second page changes its weather identity and keeps the Start hint", async (t) => {
  const h = await launch(t);
  await openReport(h);
  await h.press("start");
  assert.equal(h.onBar("hint-start-0").length, 1);
  assert.equal(h.onBar("report-identity").length, 1, "the new header replaces the old one");
  assert.equal(h.onBar("report-identity")[0]?.data, (reportIdentity("snow", "TODAY") as Drawn).data);
  assert.equal(frontSummary(h, "REST OF TODAY:")?.y, 8, "the summary stays on the bottom row");
  assert.ok(h.texts("back").includes("Start: close. Turn: forecast"));
});

test("a report opened on a forecast hour describes the present, not that hour", async (t) => {
  const h = await launch(t);
  await h.turn(5);
  await h.advance(SCRUB_REST_MS);
  assert.equal(h.scenes.at(-1)!.weather.temp_c, -5, "the hour on show is five degrees below freezing");
  await openReport(h);
  assert.ok(h.texts().some((text) => text.startsWith("NOW: 50F, feels 46F.")));
});

test("opening the report puts the live scene back behind it", async (t) => {
  const h = await launch(t);
  await h.turn(5);
  await h.advance(SCRUB_REST_MS);
  await openReport(h);
  assert.equal(h.scenes.at(-1)!.preview, false);
});

test("Start turns the report to the rest of today", async (t) => {
  const h = await launch(t);
  await openReport(h);
  await h.press("start");
  assert.ok(h.texts().includes("REST OF TODAY"));
  assert.ok(h.texts().some((text) => text.includes("Snow 2PM-midnight (90%)")));
  assert.ok(!h.texts().includes("CURRENT WEATHER"));
});

test("the rest of today is in the place's own time when only the saved place names its zone", async (t) => {
  const h = appHarness(t, { stored: [["location-v1", JSON.stringify({ ...PLACE, timezone: "America/Chicago" })]] });
  h.fetchWeather.mock.mockImplementation(async () => {
    const live = snowAhead();
    live.model.timezone = undefined;
    return live;
  });
  h.metadata.mock.mockImplementation(() => ({ coverage: true, timezone: null }));
  await h.start();
  await openReport(h);
  await h.press("start");
  assert.ok(h.texts().includes("REST OF TODAY"));
  assert.ok(!h.texts().some((text) => text.includes("Local time unavailable")));
});

test("Back takes the report off the bar at once", async (t) => {
  const h = await launch(t);
  await openReport(h);
  const summary = summaryIds(h);
  assert.equal(summary.length, 1);
  await h.press("back");
  await h.advance(FIRST_PAGE_MS);
  assert.ok(!h.texts().includes("CURRENT WEATHER"));
  assert.ok(
    summary.every((id) => !h.visible.has(id)),
    "retired, not left to run out its lease",
  );
  assert.deepEqual(h.errors, []);
  assert.equal(h.onBar("report-identity").length, 0, "the header is retired with the report");
});

test("Back on the report's second page closes it", async (t) => {
  const h = await launch(t);
  await openReport(h);
  await h.press("start");
  await h.press("back");
  await h.advance(LONGER_THAN_A_PAGE_MS);
  assert.ok(!h.texts().includes("REST OF TODAY"));
});

test("the report turns to the rest of today by itself", async (t) => {
  const h = await launch(t);
  await openReport(h);
  await h.advance(FIRST_PAGE_MS);
  assert.ok(h.texts().includes("REST OF TODAY"));
});

test("the report closes by itself after its last page", async (t) => {
  const h = await launch(t);
  await openReport(h);
  await h.advance(FIRST_PAGE_MS);
  await h.advance(LONGER_THAN_A_PAGE_MS);
  assert.ok(!h.texts().includes("REST OF TODAY"));
  assert.deepEqual(h.writes, []);
  assert.deepEqual(h.errors, []);
});

test("a lease renewal that falls due during a report page waits, so the scrolling text is not restarted", async (t) => {
  const h = await launch(t);
  // Leases were last renewed at launch; the next renewal is due five seconds into the page.
  await h.advance(RENEW_MS - 5000);
  await openReport(h);
  assert.ok(h.texts().includes("CURRENT WEATHER"));
  const summaryDraws = () =>
    h.draws.filter((draw) => draw.elements.some((e) => e.text?.startsWith("NOW:") && e.display_until !== "1")).length;
  assert.equal(summaryDraws(), 1);
  await h.advance(10_000);
  assert.ok(h.texts().includes("CURRENT WEATHER"), "the page is still up");
  assert.equal(summaryDraws(), 1, "sending the summary again would start its scroll from the beginning");
});

test("the rear display's background stays on the bar through a report and after it", async (t) => {
  const h = await launch(t);
  // Leases were last renewed at launch; the report opens five seconds before the next renewal.
  await h.advance(RENEW_MS - 5000);
  await openReport(h);
  const background = () => [...h.visible.keys()].some((id) => id.startsWith("back-bg"));
  // Second by second for longer than a lease, while the pages turn and the report closes.
  for (let second = 1; second <= LEASE_SECONDS + 30; second++) {
    await h.advance(1000);
    assert.ok(background(), `${second} s after the report opened`);
  }
});

test("without a current reading the report still opens on the forecast, rather than a retry", async (t) => {
  const h = appHarness(t);
  h.fetchWeather.mock.mockImplementation(async () => ({
    ...weather(),
    model: { ...weather().model, current: null, scene: null },
  }));
  await h.start();
  await openReport(h);
  assert.ok(h.texts().includes("CURRENT WEATHER"));
  assert.equal(h.onBar("report-identity")[0]?.data, (reportIdentity("unknown", "NOW") as Drawn).data);
  await h.press("start");
  assert.ok(h.texts().includes("REST OF TODAY"));
  assert.equal(h.fetchWeather.mock.callCount(), 1, "Start did not ask for the weather again");
  assert.deepEqual(h.writes, []);
});
