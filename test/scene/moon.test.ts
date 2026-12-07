// SPDX-License-Identifier: GPL-2.0-or-later
// The moon as a scene draws it: when it is up and seen, which face shows in
// each hemisphere and through an eclipse, and when it lights the scene. Read
// back through the plan, as the app does, or from the moon's own state.
import assert from "node:assert/strict";
import test from "node:test";
import { packagedAsset } from "../../shared/scene/catalog.ts";
import { moonState } from "../../shared/scene/moon.ts";
import { environmentAt } from "../../shared/sky/environment.ts";
import type { SceneInput } from "../../shared/model/scene.ts";
import {
  halloweenNight,
  has,
  planned,
  ref,
  sceneInput,
  sceneWeather,
  withEnvironment,
  withWeather,
  lightKind,
} from "../helpers/scene.ts";

const assetRef = (kind: string, args: number[]) => ref(packagedAsset(kind, args));

/** Whether the scene's light comes from a moon in the sky: the moonlit night light. */
const moonlit = (input: SceneInput) => lightKind(input).endsWith("n");

/** Whether the plan for `input` has the moon or its light. */
const moonOrLight = (input: SceneInput) => has(input, "moon") || moonlit(input);

// Its face.

/** A still night at the house late in November, under a moon at `moonPhase` of 28. */
function novemberNight(moonPhase: number) {
  const input = halloweenNight();
  input.environment.timestamp = Date.UTC(2026, 10, 26, 0);
  input.environment.moonPhase = moonPhase;
  input.weather.wind_kmh = 0;
  return input;
}

/** Waning gibbous on Astral's 0..28 scale. */
const WANING_GIBBOUS = 16;
const FIRST_QUARTER = 7;

test("a waning gibbous moon, 16 on Astral's 0..28 scale, picks the eighteenth disc", () => {
  assert.equal(ref(planned(novemberNight(WANING_GIBBOUS), "moon")), assetRef("u", [3, 18, 0]));
});

test("a first-quarter moon, 7 on the 0..28 scale, picks the quarter-moon face", () => {
  assert.equal(ref(planned(novemberNight(FIRST_QUARTER), "moon")), assetRef("u", [3, 8, 0]));
});

test("a waning gibbous moon casts the light of its own phase", () => {
  // Arc 3, the gibbous brightness step, thin cloud, no snow, leafy.
  assert.equal(ref(planned(novemberNight(WANING_GIBBOUS), "light")), assetRef("lhn", [3, 2, 0, 0, 0]));
});

/** The house under a first-quarter moon well above the horizon, at `latitude`. */
function quarterMoon(latitude: number, lunarElevation = 30): SceneInput {
  const environment = {
    ...environmentAt(Date.UTC(2026, 10, 29, 12), 40, 0, 0),
    solarElevation: -10,
    moonPhase: 7,
    lunar: { elevation: lunarElevation, horizon: 0, arc: 0.5 },
    eclipse: null,
  };
  return { scene: "house", seed: 1, weather: sceneWeather(), environment, latitude };
}

test("south of the equator the moon's lit side is drawn mirrored", () => {
  assert.notDeepEqual(planned(quarterMoon(40), "moon"), planned(quarterMoon(-40), "moon"));
});

test("the moon casts the same light in both hemispheres", () => {
  assert.ok(moonlit(quarterMoon(40)));
  assert.deepEqual(planned(quarterMoon(40), "light"), planned(quarterMoon(-40), "light"));
});

// When it is up and seen.

/** `input` with the moon at `elevation` degrees; its horizon is at 0.125. */
function moonAt(input: SceneInput, elevation: number): SceneInput {
  return withEnvironment(input, { lunar: { ...input.environment.lunar, elevation } });
}

test("the moon and its light are gone once it has set", () => {
  const input = halloweenNight();
  assert.ok(has(input, "moon"), "the moon is up");
  assert.ok(!moonOrLight(moonAt(input, -0.5)));
});

test("in every scene the moon is drawn above the lunar horizon and not below it", () => {
  for (const scene of ["house", "forest", "skyline"] as const) {
    const input = { ...halloweenNight(), scene };
    assert.ok(has(input, "moon"), scene);
    assert.ok(!has(moonAt(input, -1), "moon"), scene + " with the moon down");
  }
});

test("south of the equator a moon below the horizon is not drawn", () => {
  assert.ok(!has(quarterMoon(-40, -1), "moon"));
});

test("cloud cover from 0.85 hides the moon and its light", () => {
  const clouded = (cloud_frac: number) => withWeather(halloweenNight(), { cloud_frac });
  assert.ok(has(clouded(0.84), "moon") && moonlit(clouded(0.84)), "0.84 still shows the moon");
  assert.ok(!moonOrLight(clouded(0.85)), "0.85 hides it");
  assert.ok(!moonOrLight(clouded(0.86)), "0.86 hides it");
});

test("overcast removes the moonlight", () => {
  const input = halloweenNight();
  assert.ok(moonlit(input), "a clear night has moonlight");
  assert.ok(!moonlit(withWeather(input, { cloud_frac: 1 })));
});

test("by day the moon is drawn as a pale disc", () => {
  assert.ok(has(withEnvironment(halloweenNight(), { solarElevation: 30 }), "moon"));
});

test("by day the moon casts no light", () => {
  assert.ok(!moonlit(withEnvironment(halloweenNight(), { solarElevation: 30 })));
});

test("the moon lights the scene only at night, once twilight has gone", () => {
  const sun = (solarElevation: number) => withEnvironment(halloweenNight(), { solarElevation });
  assert.ok(moonlit(sun(-12)), "12 degrees down");
  assert.ok(!moonlit(sun(-8)), "8 degrees down is still twilight, far brighter than the moon");
});

/** Whether the moon is drawn at this phase, with the sun at this height. */
const moonDrawn = (moonPhase: number, solarElevation: number) =>
  has(sceneInput({ environment: { moonPhase, solarElevation } }), "moon");
const DAY = 30;
const NIGHT = -18;

test("a new moon has no daytime disc", () => {
  assert.equal(moonDrawn(0, DAY), false, "a new moon by day");
  assert.equal(moonDrawn(27.9, DAY), false, "the last hours before new moon count as new");
  for (const phase of [2, 7, 14, 21, 26]) assert.equal(moonDrawn(phase, DAY), true, `phase ${phase} shows by day`);
});

test("a new moon's dark disc is drawn at night", () => {
  assert.equal(moonDrawn(0, NIGHT), true);
});

// Eclipses.

/** A full moon high over the house at night, with the Earth's shadow entering from one side. */
function eclipsedMoon(obscuration: number, umbra_dx = -2.5) {
  return moonState(
    sceneInput({ environment: { eclipse: { in_umbra: true, umbra_dx, umbra_dy: 0, umbra_r: 2.5, obscuration } } }),
  );
}

test("an eclipse shows once more than five hundredths of the moon are in shadow", () => {
  const full = moonState(sceneInput()).phase;
  assert.equal(eclipsedMoon(0.05).phase, full, "0.05 still shows the full moon");
  assert.notEqual(eclipsedMoon(0.06).phase, full, "0.06 shows the shadow");
});

test("a lunar eclipse is total from an obscuration of 0.9", () => {
  const total = eclipsedMoon(1);
  assert.notEqual(eclipsedMoon(0.5).phase, total.phase, "a half-covered moon has a face of its own");
  assert.equal(eclipsedMoon(0.9).phase, total.phase, "0.9 is already total");
  assert.equal(eclipsedMoon(0.95).phase, total.phase);
  assert.notEqual(eclipsedMoon(0.89).phase, total.phase, "just under 0.9 is still partial");
});

test("a totally eclipsed moon casts no light", () => {
  assert.equal(eclipsedMoon(0.9).casting, false);
});

test("a partly eclipsed moon still casts light", () => {
  assert.equal(eclipsedMoon(0.89).casting, true);
});

test("a partial eclipse shows the shadow on the side it enters from", () => {
  assert.notEqual(eclipsedMoon(0.5, -2.5).phase, eclipsedMoon(0.5, 2.5).phase);
});

/** As `eclipsedMoon`, seen from `latitude`. */
function eclipsedMoonFrom(latitude: number, umbra_dx: number) {
  const eclipse = { in_umbra: true, umbra_dx, umbra_dy: 0, umbra_r: 2.5, obscuration: 0.5 };
  return moonState(sceneInput({ latitude, environment: { eclipse } }));
}

test("south of the equator a partial eclipse's shadow is drawn on the other side", () => {
  // Entering from one side in the north looks, from the south, like leaving from the other.
  assert.equal(eclipsedMoonFrom(-40, -2.5).phase, eclipsedMoonFrom(40, 2.5).phase);
  assert.notEqual(eclipsedMoonFrom(-40, -2.5).phase, eclipsedMoonFrom(40, -2.5).phase);
});
