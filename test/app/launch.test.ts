// SPDX-License-Identifier: GPL-2.0-or-later
// Launching on a saved profile that is damaged: whatever cannot be read falls
// back to its default, and nothing is written back.
import assert from "node:assert/strict";
import test from "node:test";
import { appHarness } from "../helpers/app.ts";

/**
 * Stored choices with an ink and a Christmas window the app does not have, and
 * a scene it does not package.
 */
const MALFORMED_CHOICES: [string, string][] = [
  ["display-v1", '{"units":"c","ink":"#FF00FF","christmas":[],"halloween":"off"}'],
  ["scene-v1", "unsupported"],
];
/**
 * Choices that are not JSON, and a place that is not on the globe. The place
 * is sound in every other field, so its latitude is the only reason to refuse it.
 */
const CORRUPT_PROFILE: [string, string][] = [
  ["display-v1", "{bad"],
  ["location-v1", '{"zip":"","name":"Test","lat":999,"lon":0}'],
];

test("each stored choice is read on its own: one that cannot be read falls back to its default", async (t) => {
  const h = appHarness(t, { stored: MALFORMED_CHOICES });
  await h.start();
  await h.press("ok");
  assert.ok(h.texts().includes("Celsius"), "the units, as stored");
  await h.turn();
  assert.ok(h.texts().includes("Orange"), "the default colour");
  await h.turn();
  await h.press("ok");
  assert.ok(h.texts().includes("Dec 24 - 26"), "the default Christmas window");
  await h.turn();
  assert.ok(h.texts().includes("Off"), "Halloween, as stored");
});

test("a stored scene that is not packaged falls back to the House", async (t) => {
  const h = appHarness(t, { stored: MALFORMED_CHOICES });
  await h.start();
  assert.equal(h.scenes.at(-1)!.scene, "house");
});

test("a saved place that is not on the globe leads to first-run setup", async (t) => {
  const h = appHarness(t, { stored: CORRUPT_PROFILE });
  h.fetch.mock.mockImplementation(async () => new Response("{}", { status: 503 }));
  await h.start();
  assert.ok(h.texts("front").includes("PRESS WHEEL"));
});

test("setup reached from a corrupt profile can be left with Back", async (t) => {
  const h = appHarness(t, { stored: CORRUPT_PROFILE });
  h.fetch.mock.mockImplementation(async () => new Response("{}", { status: 503 }));
  await h.start();
  await h.press("back");
  await h.advance(0);
  assert.equal(h.unbound(), 1);
});

for (const [name, stored] of [
  ["malformed choices", MALFORMED_CHOICES],
  ["a corrupt profile", CORRUPT_PROFILE],
] as const) {
  test(`launching on ${name} writes nothing back, before or after quitting`, async (t) => {
    const h = appHarness(t, { stored: [...stored] });
    h.fetch.mock.mockImplementation(async () => new Response("{}", { status: 503 }));
    await h.start();
    assert.deepEqual(h.writes, [], "at launch");
    await h.press("back");
    await h.advance(0);
    assert.deepEqual(h.writes, [], "on the way out");
  });
}
