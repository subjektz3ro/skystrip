// SPDX-License-Identifier: GPL-2.0-or-later
// Weather warnings through the whole app: polling, the card over the scene,
// acknowledgement, expiry, and what a warning does to everything else.
import assert from "node:assert/strict";
import test from "node:test";
import type { TestContext } from "node:test";
import { DOUBLE_PRESS_MS, SCRUB_REST_MS } from "../../shared/app/scene-flow.ts";
import { HOUR, MINUTE } from "../../shared/util/time.ts";
import { ALERT_NOW, reference, tornadoWarning } from "../helpers/alerts.ts";
import { appHarness, weather } from "../helpers/app.ts";
import type { AppHarness } from "../helpers/app.ts";

/**
 * The app asks for warnings every three minutes, and waits twice as long after
 * each failure in a row.
 */
const POLL_MS = 3 * MINUTE;
/** The app polls for weather every fifteen minutes. */
const WEATHER_POLL_MS = 15 * MINUTE;
/** Launch is at the moment the warning fixture is in force at. */
const START = ALERT_NOW;
/** A reply cut off mid-stream, which the app must treat as a failed poll. */
const TRUNCATED = '{"features":[';
/** The id of the warning card on the front display. */
const CARD = "weather-alert";

const collection = (...features: unknown[]) => JSON.stringify({ features });

interface Launch {
  /** Start with this in the warnings feed; by default one tornado warning, "a". */
  feed?: string;
  /**
   * Give the app weather it can draw a scene from. Off by default: most tests
   * only watch the card.
   */
  scene?: boolean;
}

/**
 * The running app at a place the warnings service covers. `feed.body` is what
 * the next poll is answered with, and `feed.polls` records when each one was made.
 */
async function launch(t: TestContext, options: Launch = {}) {
  const h = appHarness(t, { now: START });
  h.metadata.mock.mockImplementation(() => ({ coverage: true, timezone: "America/Chicago" }));
  if (!options.scene) {
    // A current reading, but nothing a scene could be drawn from.
    h.fetchWeather.mock.mockImplementation(async () => {
      const live = weather();
      Object.assign(live.model, {
        timezone: undefined,
        scene: null,
        hours: [],
        current: { ...live.model.current, tempC: 5, feelsC: 4 },
      });
      return live;
    });
  }
  const feed = { body: options.feed ?? collection(tornadoWarning("a")), polls: [] as number[] };
  h.fetch.mock.mockImplementation(async (url) => {
    assert.match(String(url), /^https:\/\/api.weather.gov\/alerts\/active/);
    feed.polls.push(Date.now());
    return new Response(feed.body);
  });
  await h.start();
  // The first poll goes out on the first one-second tick.
  await h.advance(1000);
  assert.equal(feed.polls.length, 1);
  return { h, feed };
}

const sceneNamed = (h: AppHarness, name: string) => [...h.visible.values()].some((e) => e.text?.startsWith(name));

/** The minutes between each poll made so far and the one before it. */
const gaps = (feed: { polls: number[] }) =>
  feed.polls.slice(1).map((at, i) => Math.round((at - feed.polls[i]) / MINUTE));

test("a warning for the place is shown over the scene", async (t) => {
  const { h } = await launch(t);
  assert.ok(h.visible.has(CARD));
});

test("the scene is paused beneath a warning", async (t) => {
  const { h } = await launch(t);
  assert.equal(h.paused(), true);
});

test("a failed poll is reported as an error", async (t) => {
  const { h, feed } = await launch(t);
  feed.body = TRUNCATED;
  await h.advance(POLL_MS + 1000);
  assert.equal(feed.polls.length, 2);
  assert.equal(h.errors.length, 1);
});

test("a failed poll leaves the warning showing", async (t) => {
  const { h, feed } = await launch(t);
  feed.body = TRUNCATED;
  await h.advance(POLL_MS + 1000);
  assert.equal(feed.polls.length, 2);
  assert.ok(h.visible.has(CARD));
  assert.ok(h.texts("back").includes("Warning updates unavailable"));
});

test("a failed first warning poll is visible without covering the live scene", async (t) => {
  const { h } = await launch(t, { feed: TRUNCATED, scene: true });
  assert.ok(h.texts("back").includes("Warning updates unavailable"));
  assert.ok(h.scenes.length > 0);
  assert.equal(h.visible.has(CARD), false);
  assert.ok(!h.texts("front").includes("Warning updates unavailable"));
});

test("warning-feed failure is visible when scene weather is incomplete", async (t) => {
  const { h } = await launch(t, { feed: TRUNCATED });
  assert.ok(h.texts("back").includes("Scene weather incomplete"));
  assert.ok(h.texts("back").includes("Warning updates unavailable"));
});

test("a successful warnings poll clears the outage message", async (t) => {
  const { h, feed } = await launch(t, { feed: TRUNCATED, scene: true });
  assert.ok(h.texts("back").includes("Warning updates unavailable"));
  feed.body = collection();
  await h.advance(6 * MINUTE + 1000);
  assert.ok(!h.texts("back").includes("Warning updates unavailable"));
  assert.ok(h.texts("back").includes("House"));
});

test("confirmed absence of NWS coverage clears an earlier warning-feed outage", async (t) => {
  const { h } = await launch(t, { feed: TRUNCATED, scene: true });
  h.metadata.mock.mockImplementation(() => ({ coverage: false, timezone: null }));
  await h.advance(WEATHER_POLL_MS);
  assert.ok(!h.texts("back").includes("Warning updates unavailable"));
});

/**
 * The running app after four failed polls in a row; the fifth, due 48 minutes
 * after the fourth, will succeed.
 */
async function afterFourFailures(t: TestContext) {
  const { h, feed } = await launch(t, { feed: TRUNCATED });
  await h.advance((6 + 12 + 24) * MINUTE + 5000);
  feed.body = collection();
  return { h, feed };
}

test("after each failed poll the app waits twice as long before the next", async (t) => {
  const { h, feed } = await afterFourFailures(t);
  await h.advance(48 * MINUTE + 5000);
  assert.deepEqual(gaps(feed), [6, 12, 24, 48]);
});

test("a successful poll after failures brings polling back to every three minutes", async (t) => {
  const { h, feed } = await afterFourFailures(t);
  await h.advance(48 * MINUTE + 5000);
  await h.advance(3 * MINUTE + 5000);
  assert.equal(gaps(feed).at(-1), 3);
});

test("the backoff stops growing at forty-eight minutes", async (t) => {
  const { h, feed } = await launch(t, { feed: TRUNCATED });
  await h.advance((6 + 12 + 24 + 48 + 48) * MINUTE + 5000);
  assert.deepEqual(gaps(feed), [6, 12, 24, 48, 48]);
});

test("the first press on a warning only acknowledges it", async (t) => {
  const { h } = await launch(t);
  await h.press("start");
  await h.advance(DOUBLE_PRESS_MS);
  assert.equal(h.visible.has(CARD), false);
  assert.ok(!sceneNamed(h, "Forest"), "acknowledgement must not also switch scenes");
});

test("once a warning is acknowledged, the next press acts as usual", async (t) => {
  const { h } = await launch(t);
  await h.press("start");
  await h.advance(DOUBLE_PRESS_MS);
  await h.press("start");
  await h.advance(DOUBLE_PRESS_MS);
  assert.ok(sceneNamed(h, "Forest"));
});

test("an acknowledged warning does not come back when the scene changes", async (t) => {
  const { h } = await launch(t);
  await h.press("start");
  await h.advance(DOUBLE_PRESS_MS);
  await h.press("start");
  await h.advance(DOUBLE_PRESS_MS);
  await h.advance(24000);
  assert.equal(h.visible.has(CARD), false);
});

test("a warning card stays on the bar for as long as the warning lasts", async (t) => {
  const { h } = await launch(t);
  // Past the card's own lease and before the minute's renewal: its frames and
  // the reminder light's draws keep it there.
  await h.advance(40_000);
  assert.ok(h.visible.has(CARD));
});

test("a warning card is redrawn about five times a second, so it animates", async (t) => {
  const { h } = await launch(t);
  const before = h.draws.length;
  await h.advance(2000);
  const frames = h.draws.slice(before).filter((draw) => draw.elements.some((e) => e.id === CARD && !e.display_until));
  assert.ok(frames.length >= 8, `${frames.length} frames in two seconds`);
});

test("an acknowledged warning's reminder light does not restart a report page's scrolling summary", async (t) => {
  const { h } = await launch(t, { scene: true });
  await h.turn(); // acknowledges the warning
  await h.press("start");
  await h.advance(100);
  await h.press("start");
  assert.ok(h.texts().includes("CURRENT WEATHER"), "the report is open");
  const summaryDraws = () =>
    h.draws.filter((draw) => draw.elements.some((e) => e.text?.startsWith("NOW:") && e.display_until !== "1")).length;
  const atOpen = summaryDraws();
  const before = h.draws.length;
  await h.advance(20_000);
  const reminders = h.draws.slice(before).filter((draw) => draw.led_notification_color).length;
  assert.ok(reminders >= 3, `${reminders} reminders went out while the page was up`);
  assert.ok(h.texts().includes("CURRENT WEATHER"), "the first page is still up");
  assert.equal(summaryDraws(), atOpen, "sending the summary again would restart its scroll");
});

test("a lost reply to a reminder light does not restart a report page's scrolling summary", async (t) => {
  const { h } = await launch(t, { scene: true });
  await h.turn(); // acknowledges the warning
  await h.press("start");
  await h.advance(100);
  await h.press("start");
  const summaryDraws = () =>
    h.draws.filter((draw) => draw.elements.some((e) => e.text?.startsWith("NOW:") && e.display_until !== "1")).length;
  const atOpen = summaryDraws();
  h.lose(); // the next draw is the reminder: it lands, but its reply is lost
  await h.advance(8000);
  assert.ok(h.texts().includes("CURRENT WEATHER"), "the first page is still up");
  assert.equal(summaryDraws(), atOpen);
});

test("an acknowledged card's removal is sent again when the bar refuses it", async (t) => {
  const { h } = await launch(t);
  h.refuse();
  await h.press("ok"); // acknowledges the warning; the draw that removes the card is refused
  await h.advance(1000);
  assert.ok(h.visible.has(CARD), "the bar refused the removal");
  h.refuse(false);
  await h.advance(2000);
  assert.equal(h.visible.has(CARD), false);
});

test("a routine update to an acknowledged warning stays acknowledged", async (t) => {
  const { h, feed } = await launch(t);
  await h.press("start");
  feed.body = collection(tornadoWarning("b", { references: [reference("a")], messageType: "Update" }));
  await h.advance(POLL_MS + 1000);
  assert.equal(feed.polls.length, 2);
  assert.equal(h.visible.has(CARD), false, "routine update preserves acknowledgement");
});

test("an escalation of an acknowledged warning is shown again", async (t) => {
  const { h, feed } = await launch(t);
  await h.press("start");
  assert.equal(h.visible.has(CARD), false);
  feed.body = collection(tornadoWarning("b", { references: [reference("a")], event: "Flash Flood Emergency" }));
  await h.advance(POLL_MS + 1000);
  assert.equal(feed.polls.length, 2);
  assert.ok(h.visible.has(CARD), "new escalation rearms");
});

test("a warning ends at its own deadline, even while polling is failing", async (t) => {
  const ends = new Date(START + 200_000).toISOString();
  const { h, feed } = await launch(t, { feed: collection(tornadoWarning("a", { ends })) });
  assert.ok(h.visible.has(CARD));
  feed.body = TRUNCATED;
  await h.advance(POLL_MS + 1000);
  assert.equal(feed.polls.length, 2);
  assert.ok(h.visible.has(CARD), "still in force after the failed poll");
  await h.advance(20_000);
  assert.equal(h.visible.has(CARD), false, "expiry is enforced without a successful next request");
});

/** The running app, quit just after a warning that lasted five seconds has ended. */
async function quitAfterWarningEnded(t: TestContext) {
  const launched = await launch(t, {
    feed: collection(tornadoWarning("a", { ends: new Date(START + 5000).toISOString() })),
  });
  const { h } = launched;
  await h.advance(5000);
  assert.equal(h.visible.has(CARD), false, "the warning has ended");
  await h.press("back");
  await h.advance(1);
  return launched;
}

test("quitting after a warning has ended stops every timer, the card's included", async (t) => {
  const { h } = await quitAfterWarningEnded(t);
  assert.equal(h.intervals(), 0);
});

test("no warnings are polled for after quitting", async (t) => {
  const { h, feed } = await quitAfterWarningEnded(t);
  const polls = feed.polls.length;
  await h.advance(HOUR);
  assert.equal(feed.polls.length, polls);
});

/**
 * The running app with a scene under a warning, and the warning acknowledged by
 * a turn of the wheel.
 */
async function acknowledgedWithScene(t: TestContext) {
  const { h } = await launch(t, { scene: true });
  await h.turn(); // the first gesture only acknowledges
  return h;
}

test("the live scene under a warning is drawn as severe weather", async (t) => {
  const { h } = await launch(t, { scene: true });
  assert.equal(h.scenes.at(-1)!.weather.severe, true);
});

test("a forecast hour is never drawn with a warning's severity", async (t) => {
  const h = await acknowledgedWithScene(t);
  await h.turn();
  await h.advance(SCRUB_REST_MS);
  assert.equal(h.scenes.at(-1)!.preview, true);
  assert.equal(h.scenes.at(-1)!.weather.severe, false, "the warning describes now, not an hour from now");
});

test("back in the present, a warning's severity applies again", async (t) => {
  const h = await acknowledgedWithScene(t);
  await h.turn();
  await h.advance(SCRUB_REST_MS);
  await h.press("ok");
  assert.equal(h.scenes.at(-1)!.preview, false);
  assert.equal(h.scenes.at(-1)!.weather.severe, true);
});

test("a new warning brings a forecast preview back to the present", async (t) => {
  const { h, feed } = await launch(t, { scene: true, feed: collection() });
  await h.advance(POLL_MS - 10_000);
  await h.turn();
  await h.advance(SCRUB_REST_MS);
  assert.equal(h.scenes.at(-1)!.preview, true);
  feed.body = collection(tornadoWarning("a"));
  await h.advance(10_000);
  assert.equal(feed.polls.length, 2);
  assert.ok(h.visible.has(CARD));
  assert.equal(h.scenes.at(-1)!.preview, false, "the scene behind the warning is the live one");
  assert.equal(h.scenes.at(-1)!.weather.severe, true);
});

test("a new warning closes an open report", async (t) => {
  const { h, feed } = await launch(t, { scene: true, feed: collection() });
  await h.advance(POLL_MS - 10_000);
  await h.press("start");
  await h.advance(100);
  await h.press("start");
  assert.ok(h.texts().includes("CURRENT WEATHER"));
  feed.body = collection(tornadoWarning("a"));
  await h.advance(10_000);
  assert.ok(h.visible.has(CARD));
  await h.press("ok"); // acknowledge, to see what is behind the card
  await h.advance(1000);
  assert.ok(!h.texts().includes("CURRENT WEATHER"), "the report did not come back");
});

/**
 * The running app under a warning, after a weather poll that reported the place
 * outside warning coverage.
 */
async function coverageLost(t: TestContext) {
  const launched = await launch(t, { scene: true });
  const { h } = launched;
  assert.ok(h.visible.has(CARD), "a warning was showing");
  assert.equal(h.scenes.at(-1)!.weather.severe, true);
  // The weather service now reports that the warnings service does not cover this point.
  h.metadata.mock.mockImplementation(() => ({ coverage: false, timezone: "America/Chicago" }));
  await h.advance(WEATHER_POLL_MS);
  await h.advance(1000);
  assert.equal(h.fetchWeather.mock.callCount(), 2, "the weather poll has been made");
  return launched;
}

test("warnings are dropped when the place turns out to have no warning coverage", async (t) => {
  const { h } = await coverageLost(t);
  assert.equal(h.visible.has(CARD), false, "the warning has not expired, but nobody vouches for it now");
  assert.equal(h.scenes.at(-1)!.weather.severe, false);
});

test("a place without warning coverage is not asked about warnings again", async (t) => {
  const { feed } = await coverageLost(t);
  assert.equal(feed.polls.length, 1);
});
