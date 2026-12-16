// SPDX-License-Identifier: GPL-2.0-or-later
// About, opened from Settings: a page for the app itself, then one crediting
// the source of each kind of data it shows.
import assert from "node:assert/strict";
import test from "node:test";
import type { TestContext } from "node:test";
import { ABOUT_PAGES } from "../../shared/app/about.ts";
import { MAIN_SETTINGS } from "../../shared/app/settings-menu.ts";
import { LEASE_MS } from "../../shared/display/channel.ts";
import manifest from "../../src/appmeta/manifest.json" with { type: "json" };
import { appHarness } from "../helpers/app.ts";
import type { AppHarness } from "../helpers/app.ts";

/** How far the wheel turns from the top of Settings to About. */
const ABOUT = MAIN_SETTINGS.findIndex((item) => item.action === "about");

/** From the top of Settings, opens About on its first page. */
async function openAbout(h: AppHarness) {
  await h.turn(ABOUT);
  await h.press("ok");
}

/** The running app with About open on its first page. */
async function launchAbout(t: TestContext) {
  const h = appHarness(t);
  await h.start();
  await h.press("ok");
  await openAbout(h);
  return h;
}

test("About opens on a page for the app itself, with its version", async (t) => {
  const h = await launchAbout(t);
  assert.ok(h.texts("back").includes("WeatherStrip " + manifest.version));
  assert.ok(h.texts("back").includes("Live weather scenes"));
});

test("each further About page credits one kind of data and its source", async (t) => {
  const h = await launchAbout(t);
  const credits = [
    ["WEATHER DATA", "Open-Meteo.com"],
    ["OBSERVATIONS & ALERTS", "US National Weather Service"],
    ["LOCATION DATA", "City: Open-Meteo / GeoNames"],
  ];
  for (const [kind, source] of credits) {
    await h.turn();
    assert.ok(h.texts("back").includes(kind), kind);
    assert.ok(h.texts("back").includes(source), source);
  }
});

test("the front display gives each About page's number, title and gist", async (t) => {
  const h = await launchAbout(t);
  for (const [i, page] of ABOUT_PAGES.entries()) {
    assert.deepEqual(h.texts("front"), [`${i + 1}/${ABOUT_PAGES.length} ${page.title}`, page.summary], page.title);
    await h.turn();
  }
});

test("the About pages wrap round in both directions", async (t) => {
  const h = await launchAbout(t);
  await h.turn(-9);
  assert.ok(h.texts("front").includes("Photon/GeoNames"), "back past the first page to the last");
  await h.turn(9);
  assert.ok(h.texts("front").includes(ABOUT_PAGES[0].summary), "on past the last page to the first");
});

test("About stays on the display while its leases are renewed", async (t) => {
  const h = await launchAbout(t);
  const cover = [...h.visible.keys()].find((id) => id.startsWith("front-bg"))!;
  await h.advance(LEASE_MS + 1000);
  assert.ok(h.visible.has(cover), "the opaque cover is renewed, not replaced");
  assert.ok(h.texts("front").includes(ABOUT_PAGES[0].summary));
});

test("leaving About returns to Settings with its unsaved changes still unsaved", async (t) => {
  const h = appHarness(t);
  await h.start();
  await h.press("ok");
  await h.press("ok"); // edit the units
  await h.turn(); // Celsius, not saved
  await h.press("ok");
  await openAbout(h);
  await h.press("back");
  await h.turn(-ABOUT);
  assert.ok(h.texts("front").includes("Celsius"));
  assert.deepEqual(h.writes, []);
});

test("About does not come back once Settings is closed", async (t) => {
  const h = await launchAbout(t);
  await h.press("back");
  await h.press("back");
  await h.advance(LEASE_MS + 1000);
  assert.ok(!h.texts("front").includes(ABOUT_PAGES[0].summary));
});
