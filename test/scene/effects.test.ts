// SPDX-License-Identifier: GPL-2.0-or-later
// The one-off effects played over a scene: which skies a shooting star or a
// lightning strike may cross, and how each scene stages one: under which id,
// in which variants and at which layer.
import assert from "node:assert/strict";
import test from "node:test";
import { LIGHTNING, meteorEligible, OWL } from "../../shared/scene/effects.ts";
import type { SceneName } from "../../shared/model/scene.ts";
import { inputFor, sceneInput } from "../helpers/scene.ts";

const strike = (scene: SceneName) => LIGHTNING.stage(inputFor("STORM", scene));

test("a shooting star crosses the fixture's dark, clear night", () => {
  assert.equal(meteorEligible(sceneInput()), true);
});

test("a shooting star needs the sun more than eight degrees below the horizon", () => {
  const sun = (solarElevation: number) => meteorEligible(sceneInput({ environment: { solarElevation } }));
  assert.equal(sun(-8.1), true, "just past dusk");
  assert.equal(sun(-8), false, "the end of dusk");
  assert.equal(sun(10), false, "by day");
});

test("a shooting star needs more than half the sky clear", () => {
  const cloud = (cloud_frac: number) => meteorEligible(sceneInput({ weather: { cloud_frac } }));
  assert.equal(cloud(0.49), true, "just under half the sky");
  assert.equal(cloud(0.5), false, "half the sky");
  assert.equal(cloud(0.8), false, "most of the sky");
});

test("a shooting star never crosses rain, snow or a thunderstorm", () => {
  for (const wet of ["rain", "snow", "thunder"] as const) {
    assert.equal(meteorEligible(sceneInput({ weather: { [wet]: true } })), false, wet);
  }
});

test("a shooting star never crosses a forecast preview", () => {
  assert.equal(meteorEligible(sceneInput({ preview: true })), false);
});

/** The fixture's night under a thunderstorm. */
const thunderstorm = () => sceneInput({ weather: { thunder: true, rain: true, cloud_frac: 1 } });

test("lightning strikes only where there is thunder", () => {
  assert.equal(LIGHTNING.eligible(thunderstorm()), true, "a thunderstorm");
  assert.equal(LIGHTNING.eligible(sceneInput({ weather: { rain: true, cloud_frac: 1 } })), false, "rain alone");
});

test("lightning strikes in a forecast hour's thunderstorm too", () => {
  assert.equal(LIGHTNING.eligible({ ...thunderstorm(), preview: true }), true);
});

test("over water, lightning plays in front of the ground", () => {
  assert.ok(strike("lakefront").z > strike("house").z);
});

test("over water, lightning plays in the two variants that light the water", () => {
  assert.deepEqual(strike("lakefront").variants, [6, 7]);
});

test("lightning over water has an id of its own, because the firmware does not restack an element", () => {
  assert.notEqual(strike("lakefront").id, strike("house").id);
});

test("over land, lightning has six variants", () => {
  assert.equal(strike("house").variants.length, 6);
});

test("the owl visits only the live, dry forest after civil twilight", () => {
  const forest = sceneInput({ scene: "forest" });
  assert.equal(OWL.eligible(forest), true);
  for (const scene of ["house", "skyline", "grove", "lakefront"] as const) {
    assert.equal(OWL.eligible({ ...forest, scene }), false, scene);
  }
  assert.equal(OWL.eligible({ ...forest, preview: true }), false, "no owl in a forecast or demo");
  assert.equal(OWL.eligible(sceneInput({ scene: "forest", environment: { solarElevation: -6 } })), false);
  assert.equal(OWL.eligible(sceneInput({ scene: "forest", environment: { solarElevation: -6.1 } })), true);
  for (const wet of ["rain", "snow", "thunder"] as const) {
    assert.equal(OWL.eligible(sceneInput({ scene: "forest", weather: { [wet]: true } })), false, wet);
  }
});
