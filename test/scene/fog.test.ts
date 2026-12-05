// SPDX-License-Identifier: GPL-2.0-or-later
// How thick the fog over a scene is: haze as visibility falls, mist in humid
// air at a low sun, and fog the weather reports, at least moderately thick.
import assert from "node:assert/strict";
import test from "node:test";
import { conditions } from "../../shared/scene/conditions.ts";
import { fogDensity } from "../../shared/scene/fog.ts";
import { planScene } from "../../shared/scene/plan.ts";
import type { SceneWeather } from "../../shared/model/scene.ts";
import { halloweenNight, sceneInput, withWeather } from "../helpers/scene.ts";

/**
 * The fog density over the fixture's night with these weather fields, and the
 * sun at `solarElevation`; its air is dry and clear unless changed.
 */
function density(weather: Partial<SceneWeather>, solarElevation = -18): number {
  return fogDensity(conditions(sceneInput({ weather, environment: { solarElevation } })));
}

/** Close enough for densities worked out in floating point. */
const near = (actual: number, expected: number, message: string) =>
  assert.ok(Math.abs(actual - expected) < 1e-6, `${message}: ${actual}`);

test("dry, clear air has no fog", () => {
  assert.equal(density({}), 0);
});

test("haze begins below 5000 m of visibility", () => {
  assert.equal(density({ visibility_m: 5000 }), 0, "5000 m");
  assert.ok(density({ visibility_m: 4999 }) > 0, "4999 m");
});

test("haze thickens as visibility falls, from 0.3 at its edge to 0.65 with nothing visible", () => {
  near(density({ visibility_m: 4999.999 }), 0.3, "at the edge of haze");
  near(density({ visibility_m: 2500 }), 0.475, "halfway");
  near(density({ visibility_m: 0 }), 0.65, "nothing visible");
});

test("humid air mists over from 88 percent humidity while the sun is below twelve degrees", () => {
  near(density({ humidity: 88 }, 11.9), 0.25, "88 percent, the sun at 11.9 degrees");
  assert.equal(density({ humidity: 87.9 }, 11.9), 0, "87.9 percent");
  assert.equal(density({ humidity: 88 }, 12), 0, "the sun at twelve degrees");
});

test("mist thickens with humidity, to 0.55 ten points above where it starts", () => {
  near(density({ humidity: 93 }), 0.4, "93 percent");
  near(density({ humidity: 98 }), 0.55, "98 percent");
  near(density({ humidity: 100 }), 0.55, "and no thicker beyond");
});

test("in low visibility, haze decides the density however humid the air", () => {
  near(density({ visibility_m: 2500, humidity: 98 }), 0.475, "haze, not mist");
});

test("fog the weather reports is at least 0.4 thick", () => {
  near(density({ fog: true }), 0.4, "in clear, dry air");
  near(density({ fog: true, visibility_m: 0 }), 0.65, "thicker haze stays thicker");
});

test("reported fog puts a layer of fog over the scene", () => {
  const fogged = (weather: Partial<SceneWeather>) =>
    planScene(withWeather(halloweenNight(), weather)).layers.some((layer) => layer.id === "layer-fog");
  assert.equal(fogged({}), false, "none before");
  assert.equal(fogged({ fog: true }), true, "fog");
  assert.equal(fogged({ fog: true, rain: true }), true, "fog and rain");
});
