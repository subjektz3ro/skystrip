// SPDX-License-Identifier: GPL-2.0-or-later
// The light on a scene: which light layer the sun, sky or moon gives it, the
// light of its own lamps, fire and windows, glow in fog, and the city's glow on
// a cloud base at night. Every layer is a block in the catalog.
import assert from "node:assert/strict";
import test from "node:test";
import { packagedAsset } from "../../shared/scene/catalog.ts";
import { planScene } from "../../shared/scene/plan.ts";
import { DEMO_PRESETS, demoInput } from "../../shared/scene/demo.ts";
import { DEFAULT_SCENE_SETTINGS } from "../../shared/model/preferences.ts";
import type { SceneInput, SceneName, SceneWeather } from "../../shared/model/scene.ts";
import { has, planned, ref, sceneInput } from "../helpers/scene.ts";

const SCENES: SceneName[] = ["house", "forest", "skyline", "grove", "lakefront"];

interface Moment {
  month?: number;
  day?: number;
  hour?: number;
  minute?: number;
  elev: number;
  moonPhase?: number;
  moonElev?: number;
  moonArc?: number;
  frozen?: boolean;
}

/** `scene` at a moment, in calm weather unless overridden. */
function at(scene: SceneName, moment: Moment, weather: Partial<SceneWeather> = {}): SceneInput {
  const { month = 7, day = 15, hour = 12, minute = 40, elev } = moment;
  return {
    ...sceneInput({
      scene,
      latitude: 41.88,
      weather: { cloud_frac: 0, rain_tier: 0, wind_kmh: 5, temp_c: 18, ...weather },
      environment: {
        timestamp: Date.UTC(2026, month - 1, day, hour, minute),
        solarElevation: elev,
        moonPhase: moment.moonPhase ?? 7,
        lunar: { elevation: moment.moonElev ?? 35, horizon: 0, arc: moment.moonArc ?? 0.5 },
      },
    }),
    frozen: moment.frozen,
  };
}

const light = (input: SceneInput) => ref(planned(input, "light"));
const lamps = (input: SceneInput) => ref(planned(input, "lamplight"));
const asset = (kind: string, args: number[]) => ref(packagedAsset(kind, args));

const NOON = { elev: 60 };
const NIGHT = { hour: 23, minute: 30, elev: -18 };

// --- The sun ---

test("a clear noon lights the scene by the sun's arc, height, cloud, snow and season", () => {
  assert.equal(light(at("forest", NOON)), asset("lfd", [3, 6, 0, 0, 0]));
});

test("thin cloud keeps the sun; the steps are clear, 0.45 and 0.8", () => {
  assert.equal(light(at("forest", NOON, { cloud_frac: 0.2 })), asset("lfd", [3, 6, 0, 0, 0]));
  assert.equal(light(at("forest", NOON, { cloud_frac: 0.45 })), asset("lfd", [3, 6, 1, 0, 0]));
  assert.equal(light(at("forest", NOON, { cloud_frac: 0.8 })), asset("lfd", [3, 6, 2, 0, 0]));
});

test("overcast and storms leave only the sky's light", () => {
  assert.equal(light(at("grove", NOON, { cloud_frac: 1 })), asset("lgo", [0, 0]));
  assert.equal(light(at("grove", NOON, { cloud_frac: 1, rain: true, thunder: true })), asset("lgo", [0, 0]));
});

test("a sun shower keeps the sunlight", () => {
  assert.equal(light(at("house", { elev: 30 }, { cloud_frac: 0.45, rain: true })), asset("lhd", [3, 5, 1, 0, 0]));
});

test("bare winter trees and snow on the ground have their own light", () => {
  const winter = at("house", { month: 1, elev: 30 }, { snow_depth_m: 0.2, temp_c: -5 });
  assert.equal(light(winter), asset("lhd", [3, 5, 0, 1, 1]));
  assert.equal(light(at("forest", { month: 1, elev: 30 })), asset("lfd", [3, 5, 0, 0, 0]), "pines keep one season");
});

test("every height of the sun above the horizon finds its light", () => {
  for (const elev of [1, 2, 6, 10, 14, 30, 45, 60, 89.9, 90]) {
    for (const scene of SCENES) assert.ok(light(at(scene, { elev })), `${scene} at ${elev}`);
  }
});

// --- Twilight and night ---

test("twilight, with the sun from 0 to 8 degrees down, softens what faces you", () => {
  for (const elev of [0, -2, -4, -6, -8]) {
    assert.equal(light(at("grove", { hour: 20, elev })), asset("lgt", [0]), `sun at ${elev}`);
  }
});

test("a half moon is today's night; the moon's place and phase pick the light", () => {
  assert.equal(light(at("forest", { ...NIGHT, moonPhase: 7, moonArc: 0.5 })), asset("lfn", [3, 1, 0, 0, 0]));
  assert.equal(light(at("forest", { ...NIGHT, moonPhase: 14, moonArc: 0 })), asset("lfn", [0, 3, 0, 0, 0]));
  assert.equal(light(at("forest", { ...NIGHT, moonPhase: 3.5 })), asset("lfn", [3, 0, 0, 0, 0]));
  assert.equal(light(at("forest", { ...NIGHT, moonPhase: 10.5 })), asset("lfn", [3, 2, 0, 0, 0]));
});

test("a new moon, a moon below the horizon and a total eclipse leave the night moonless", () => {
  assert.equal(light(at("grove", { ...NIGHT, moonPhase: 0 })), asset("lgm", [0, 0, 0]));
  assert.equal(light(at("grove", { ...NIGHT, moonElev: -5 })), asset("lgm", [0, 0, 0]));
  const eclipse = at("grove", { ...NIGHT, moonPhase: 14 });
  eclipse.environment.eclipse = { in_umbra: true, umbra_dx: 0, umbra_dy: 0, umbra_r: 2.5, obscuration: 1 };
  assert.equal(light(eclipse), asset("lgm", [0, 0, 0]));
});

test("an overcast night is moonless, at its own cloud step", () => {
  assert.equal(light(at("skyline", NIGHT, { cloud_frac: 1 })), asset("lkm", [3, 0, 0]));
});

// --- Lamps, fire and windows ---

test("lamps show from four degrees below the horizon", () => {
  assert.ok(!has(at("forest", { hour: 20, elev: -2 }), "lamplight"));
  assert.equal(lamps(at("forest", { hour: 20, elev: -4 })), asset("lfe", [1, 0, 0, 0]));
  assert.equal(lamps(at("forest", { hour: 20, elev: -8 })), asset("lfe", [1, 2, 0, 0]));
});

test("the light already there sets how much the lamps show", () => {
  assert.equal(lamps(at("forest", { ...NIGHT, moonPhase: 0 })), asset("lfe", [1, 3, 0, 0]));
  assert.equal(lamps(at("forest", { ...NIGHT, moonPhase: 7 })), asset("lfe", [1, 4, 0, 0]));
  assert.equal(lamps(at("forest", { ...NIGHT, moonPhase: 10.5 })), asset("lfe", [1, 5, 0, 0]));
  assert.equal(lamps(at("forest", { ...NIGHT, moonPhase: 14 })), asset("lfe", [1, 6, 0, 0]));
  assert.equal(
    lamps(at("skyline", { ...NIGHT, moonPhase: 0 }))?.split("#")[0],
    ref(packagedAsset("lke", [0, 5, 0, 0]))?.split("#")[0],
  );
  assert.equal(lamps(at("lakefront", NIGHT, { cloud_frac: 1 })), asset("lwe", [0, 6, 0, 0]));
});

test("rain puts the campfire out and wets the ground", () => {
  assert.equal(lamps(at("forest", NIGHT, { rain: true, rain_tier: 1, cloud_frac: 1 })), asset("lfe", [0, 3, 0, 1]));
});

test("the House window and the holidays are the House's sources", () => {
  const christmas = at("house", { month: 12, day: 24, hour: 23, minute: 30, elev: -18, moonPhase: 0 });
  const source = planScene(christmas).layers.find((l) => l.id === "layer-lamplight");
  assert.ok(source);
  const windowState = [0, 1, 2].find((w) => ref(source) === asset("lhe", [w * 3 + 1, 3, 0, 0]));
  assert.notEqual(windowState, undefined, "a Christmas source");
});

test("a frozen lake reflects nothing", () => {
  assert.equal(lamps(at("lakefront", { ...NIGHT, moonPhase: 0, frozen: true })), asset("lwe", [0, 5, 0, 2]));
});

test("the night sky has its own light, under the moon, by moon step, cloud and darkness", () => {
  const night = at("grove", { ...NIGHT, moonPhase: 14 });
  assert.equal(ref(planned(night, "sky-light")), asset("lgs", [4, 0, 0]));
  assert.equal(ref(planned(at("grove", { ...NIGHT, moonPhase: 0 }), "sky-light")), asset("lgs", [0, 0, 0]));
  assert.equal(ref(planned(at("grove", { hour: 21, elev: -12, moonPhase: 0 }), "sky-light")), asset("lgs", [0, 0, 1]));
  assert.ok(!has(at("grove", { hour: 20, elev: -8 }), "sky-light"), "not in twilight");
  const layers = planScene(night).layers.map((l) => l.id);
  assert.ok(layers.indexOf("layer-sky-light") < layers.indexOf("layer-moon"), "under the moon");
});

test("the sun at 90 degrees has its own light, apart from 60 degrees", () => {
  assert.equal(light(at("forest", { elev: 90 })), asset("lfd", [3, 7, 0, 0, 0]));
});

test("fog glow follows the fog's own four densities", () => {
  const glow = (visibility_m: number) =>
    ref(planned(at("forest", NIGHT, { fog: true, humidity: 50, visibility_m, cloud_frac: 1 }), "fog-glow"));
  // Fog without rain leaves the campfire burning: source 1.
  assert.equal(glow(16000), asset("lfz", [1, 1, 1]), "reported fog alone is 0.40");
  assert.equal(glow(50), asset("lfz", [1, 3, 1]), "thick fog when visibility is nearly nothing");
});

// --- Fog and the city's glow ---

test("fog glows around the lights, above the fog itself", () => {
  const foggy = at("house", NIGHT, { fog: true, humidity: 99, cloud_frac: 1 });
  const layers = planScene(foggy).layers;
  const fog = layers.findIndex((l) => l.id === "layer-fog");
  const glow = layers.findIndex((l) => l.id === "layer-fog-glow");
  assert.ok(fog >= 0 && glow > fog);
  assert.ok(layers[glow].z >= layers[fog].z);
  assert.ok(!has(at("house", NIGHT), "fog-glow"), "no fog, no glow");
});

test("the city lights an overcast night's cloud base; the countryside does not", () => {
  assert.equal(ref(planned(at("skyline", NIGHT, { cloud_frac: 1 }), "city-glow")), asset("lcg", [0, 0]));
  assert.equal(
    ref(planned(at("lakefront", NIGHT, { cloud_frac: 1, snow_depth_m: 0.2 }), "city-glow")),
    asset("lcg", [1, 1]),
  );
  assert.ok(!has(at("forest", NIGHT, { cloud_frac: 1 }), "city-glow"));
  assert.ok(!has(at("skyline", NIGHT), "city-glow"), "not under a clear sky");
});

// --- Coverage of every state the app can show ---

test("every scene, demo preset and hour of the day finds its light", () => {
  for (const preset of DEMO_PRESETS) {
    for (const scene of SCENES) {
      assert.ok(has(demoInput(preset, scene, DEFAULT_SCENE_SETTINGS), "light"), `${preset.title} in ${scene}`);
      for (let hour = 0; hour < 24; hour++) {
        const elev = 70 * Math.sin((Math.PI * (hour - 6)) / 12);
        const input = at(scene, { hour, minute: 0, elev, moonPhase: (hour * 7) % 28 }, preset.weather);
        assert.doesNotThrow(() => planScene(input), `${preset.title} in ${scene} at ${hour}:00`);
        assert.ok(has(input, "light"), `${preset.title} in ${scene} at ${hour}:00`);
      }
    }
  }
});

test("the old moonlight layer is gone", () => {
  for (const scene of SCENES) assert.ok(!has(at(scene, { ...NIGHT, moonPhase: 14 }), "moonlight"));
});
