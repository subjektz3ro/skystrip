// SPDX-License-Identifier: GPL-2.0-or-later
// The light on a scene: which light layer the sun, sky or moon gives it, the
// light of its own lamps, fire and windows, glow in fog, and the city's glow on
// a cloud base at night. Every layer is a block in the catalog.
import assert from "node:assert/strict";
import test from "node:test";
import { nearest, packagedAsset } from "../../shared/scene/catalog.ts";
import { planScene } from "../../shared/scene/plan.ts";
import { DEMO_PRESETS, demoInput } from "../../shared/scene/demo.ts";
import { DEFAULT_SCENE_SETTINGS } from "../../shared/model/preferences.ts";
import type { SceneInput, SceneName, SceneWeather } from "../../shared/model/scene.ts";
import { has, lightVariant, planned, ref, sceneInput } from "../helpers/scene.ts";
import { conditions } from "../../shared/scene/conditions.ts";
import { fogDensity } from "../../shared/scene/fog.ts";
import { Z } from "../../shared/scene/layers.ts";
import { LIGHTNING } from "../../shared/scene/effects.ts";
import { SCENE_ART } from "../../shared/scene/scenery.ts";
import spec from "../../shared/data/catalog-spec.json" with { type: "json" };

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

test("heavy rain puts the campfire out and wets the ground", () => {
  assert.equal(lamps(at("forest", NIGHT, { rain: true, rain_tier: 2, cloud_frac: 1 })), asset("lfe", [0, 3, 0, 1]));
});

test("lighter rain wets the ground under a campfire that still burns", () => {
  assert.equal(lamps(at("forest", NIGHT, { rain: true, rain_tier: 1, cloud_frac: 1 })), asset("lfe", [1, 3, 0, 1]));
});

test("the campfire lights the snow while snow falls", () => {
  const snowfall = { snow: true, snow_depth_m: 0.12, cloud_frac: 1 };
  assert.equal(lamps(at("forest", NIGHT, snowfall)), asset("lfe", [1, 3, 1, 0]));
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

// --- Partly cloudy days, sun rays in fog, rain and snow in the lamps' light ---

// Fair-weather clouds are hundreds of metres across, wider than any scene
// (25-86 m), so a cloud's shadow never drifts across one as a band; a partly
// cloudy day keeps the steady sunlight of its cloud step.
test("a partly cloudy day keeps steady sunlight, with no shadow drifting across the scene", () => {
  for (const scene of SCENES) {
    for (const cloud_frac of [0.2, 0.45]) {
      for (const moment of [NOON, { elev: 6 }]) {
        const day = at(scene, moment, { cloud_frac, wind_kmh: 20, wind_dir: 270 });
        const label = `${scene} at ${moment.elev} degrees under ${cloud_frac} cloud`;
        assert.ok(has(day, "light"), label);
        const between = planScene(day).layers.filter((layer) => layer.z > Z.light && layer.z < Z.lamplight);
        assert.deepEqual(between, [], label);
      }
    }
  }
});

test("a low sun in fog lights shafts through the trees, above the fog", () => {
  const foggy = { fog: true, humidity: 99, visibility_m: 300 };
  const morning = at("forest", { hour: 7, minute: 30, elev: 6 }, foggy);
  const c = conditions(morning);
  const fog = nearest(spec.fogDensities, fogDensity(c));
  assert.equal(ref(planned(morning, "sun-rays")), asset("lfy", [c.skyArc, 2, fog, 0]));
  assert.ok(planned(morning, "sun-rays")!.z > planned(morning, "fog")!.z);
  const winter = at("grove", { month: 1, hour: 9, minute: 0, elev: 2 }, foggy);
  const w = conditions(winter);
  const thin = nearest(spec.fogDensities, fogDensity(w));
  assert.equal(
    ref(planned(winter, "sun-rays")),
    asset("lgy", [w.skyArc, 1, thin, 1]),
    "bare trees have rays of their own",
  );
  assert.ok(!has(at("forest", { elev: 30 }, foggy), "sun-rays"), "not with the sun high");
  assert.ok(!has(at("skyline", { elev: 6 }, foggy), "sun-rays"), "no trees for shafts in the city");
  assert.ok(!has(at("forest", { elev: 6 }), "sun-rays"), "not without fog");
});

test("rain at night shines where the House window lights it, above the rain", () => {
  const rain = { rain: true, rain_tier: 1, cloud_frac: 1, humidity: 95 };
  const night = at("house", NIGHT, rain);
  const c = conditions(night);
  const window = Math.floor(SCENE_ART.house.light.source(c) / 3);
  assert.equal(ref(planned(night, "lit-precipitation")), asset("lhr", [window, 1, 3]));
  assert.ok(planned(night, "lit-precipitation")!.z > planned(night, "rain")!.z);
  const dusk = at("house", { hour: 17, minute: 10, elev: -6 }, rain);
  assert.equal(ref(planned(dusk, "lit-precipitation")), asset("lhr", [window, 0, 3]));
});

test("falling snow catches the light by its own pattern; lights must be on and in reach", () => {
  const snow = { snow: true, cloud_frac: 1, temp_c: -3 };
  const tent = at("forest", NIGHT, snow);
  const seed = conditions(tent).seed;
  assert.equal(ref(planned(tent, "lit-precipitation")), asset("lfr", [0, 1, 9 + seed * 5]));
  assert.ok(!has(at("house", NOON, snow), "lit-precipitation"), "lamps are off by day");
  assert.ok(!has(at("skyline", NIGHT, snow), "lit-precipitation"), "the towers' windows are too far off");
  assert.ok(!has(at("grove", NIGHT, snow), "lit-precipitation"), "an ordinary night in the grove has no lights");
  const christmas = at("grove", { month: 12, day: 24, hour: 23, minute: 30, elev: -18 }, snow);
  assert.ok(has(christmas, "lit-precipitation"), "but its Christmas lights do");
});

test("lightning lights the scene by the strike's strength, at dusk or at night, never by day", () => {
  const storm = { thunder: true, rain: true, cloud_frac: 1 };
  const night = at("house", NIGHT, storm);
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5].map((variant) => ref(LIGHTNING.light!(night, variant)?.asset)),
    [0, 0, 1, 0, 0, 1].map((strike) => asset("lhb", [strike, 1, 0])),
  );
  const lake = at("lakefront", { hour: 17, minute: 10, elev: -6 }, { ...storm, snow_depth_m: 0.2, temp_c: -2 });
  assert.equal(ref(LIGHTNING.light!(lake, 7)?.asset), asset("lwb", [1, 0, 1]));
  assert.equal(LIGHTNING.light!(at("house", NOON, storm), 0), undefined);
});

// --- The House's snowman and the light on its yard ---

// The sun's, the moon's and a lightning strike's light on the House is solved
// for three yards: no snow (0), snow with the snowman standing in it (1), and
// snow with none (2). Light solved with the snowman there leaves its lit shape
// on an empty yard.
const yardLight = (moment: Moment, weather: Partial<SceneWeather>) =>
  lightVariant(planned(at("house", moment, { temp_c: -2, ...weather }), "light")!);

test("on snow too thin for a snowman the House's sunlight is the empty yard's", () => {
  const sun = (snow_depth_m: number) => yardLight(NOON, { snow_depth_m });
  assert.equal(sun(0.05).kind, "lhd");
  assert.equal(sun(0).args[3], 0, "no snow");
  assert.equal(sun(0.02).args[3], 2, "a dusting");
  assert.equal(sun(0.05).args[3], 2, "covered, and too thin to build from");
  assert.equal(sun(0.08).args[3], 1, "the snowman stands");
  assert.equal(sun(0.4).args[3], 1, "deep snow");
});

test("the House's moonlight and its moonless night tell an empty snowy yard apart too", () => {
  const moonlit = (snow_depth_m: number) => yardLight({ ...NIGHT, moonPhase: 14 }, { snow_depth_m });
  assert.deepEqual(
    [moonlit(0.05).kind, moonlit(0.05).args[3], moonlit(0.2).args[3], moonlit(0).args[3]],
    ["lhn", 2, 1, 0],
  );
  const dark = (snow_depth_m: number) => yardLight({ ...NIGHT, moonElev: -10 }, { snow_depth_m });
  assert.deepEqual([dark(0.05).kind, dark(0.05).args[1], dark(0.2).args[1], dark(0).args[1]], ["lhm", 2, 1, 0]);
});

test("a strike's light on the House's yard follows the snowman", () => {
  const storm = { thunder: true, rain: true, cloud_frac: 1, temp_c: -2 };
  const flash = (snow_depth_m: number) =>
    ref(LIGHTNING.light!(at("house", NIGHT, { ...storm, snow_depth_m }), 0)?.asset);
  assert.equal(flash(0.05), asset("lhb", [0, 1, 2]), "an empty snowy yard");
  assert.equal(flash(0.2), asset("lhb", [0, 1, 1]), "the snowman's");
  assert.equal(flash(0), asset("lhb", [0, 1, 0]));
});

test("the snowman never stands in light solved for an empty yard, nor the other way round", () => {
  for (const snow_depth_m of [0.01, 0.029, 0.03, 0.079, 0.08, 0.25, 0.4]) {
    for (const moment of [NOON, { ...NIGHT, moonPhase: 14 }, { ...NIGHT, moonElev: -10 }]) {
      const input = at("house", moment, { snow_depth_m, temp_c: -2 });
      const { kind, args } = lightVariant(planned(input, "light")!);
      assert.equal(args[kind === "lhm" ? 1 : 3], has(input, "snowman") ? 1 : 2, `${snow_depth_m} m, ${kind}`);
    }
  }
});

test("lamps, an overcast sky and the other scenes know only snow or none", () => {
  const thin = { snow_depth_m: 0.05, temp_c: -2 };
  assert.equal(light(at("house", NOON, { ...thin, cloud_frac: 1 })), asset("lho", [1, 0]), "the House under overcast");
  assert.equal(lightVariant(planned(at("house", NIGHT, thin), "lamplight")!).args[2], 1, "the House's lamps");
  for (const scene of ["forest", "skyline", "grove", "lakefront"] as const) {
    assert.equal(lightVariant(planned(at(scene, NOON, thin), "light")!).args[3], 1, scene);
  }
});

test("snow on a fireworks night catches more of the bursts' light", () => {
  const newYear = { month: 12, day: 31, hour: 23, minute: 50, elev: -30 };
  assert.equal(ref(planned(at("house", newYear), "fireworks-glow")), asset("glow", [0, 0]));
  const snowy = at("house", newYear, { snow_depth_m: 0.2, temp_c: -4 });
  assert.equal(ref(planned(snowy, "fireworks-glow")), asset("glow", [0, 1]));
});

// --- The order the light is drawn in ---

/** The depth of the planned layer "layer-<name>". */
function depth(input: SceneInput, name: string): number {
  const found = planned(input, name);
  assert.ok(found, `${name} is planned`);
  return found.z;
}

/** Asserts that each named layer draws strictly above the one before it. */
function stacked(input: SceneInput, names: string[]): void {
  for (let i = 1; i < names.length; i++) {
    assert.ok(
      depth(input, names[i]) > depth(input, names[i - 1]),
      `${names[i]} draws above ${names[i - 1]}, never at the same depth`,
    );
  }
}

// The firmware sorts layers by depth with an unstable sort, so two layers at the
// same depth can draw in either order. Light must never share a depth with what
// it falls on.
test("each light draws above what it lights, never at the same depth", () => {
  const christmas = { month: 12, day: 24, hour: 23, minute: 30, elev: -18 };
  const snowyHouse = at("house", christmas, { snow_depth_m: 0.2, temp_c: -5 });
  stacked(snowyHouse, ["snowman", "light"]);
  stacked(at("grove", christmas), ["holiday", "light"]);
  const city = at("skyline", NIGHT, { cloud_frac: 1 });
  stacked(city, ["city-road", "light", "lamplight", "city-traffic"]);
  stacked(city, ["clouds", "city-glow"]);
  const backdrop = planScene(city).layers[0];
  assert.ok(depth(city, "sky-light") > backdrop.z, "the night sky's light draws above the sky");
  const foggy = at("house", NIGHT, { fog: true, humidity: 99, cloud_frac: 1 });
  stacked(foggy, ["fog", "fog-glow"]);
});

// What gives its own light keeps it: the sun, sky or moon's light and the lamps'
// light on the scene all draw under lit windows, the TV, the bedtime lamp and the
// campfire, so the fire's own light never covers a flame.
test("lit windows, the TV, the lamp and the campfire draw above every light on the scene", () => {
  const tvByDay = at("house", { month: 6, day: 15, hour: 19, minute: 30, elev: 6 }, { cloud_frac: 0.3 });
  stacked(tvByDay, ["light", "window"]);
  stacked(at("house", { month: 12, day: 24, hour: 3, minute: 30, elev: -18 }), ["light", "lamplight", "window"]);
  stacked(at("skyline", NIGHT, { cloud_frac: 1 }), ["light", "lamplight", "windows"]);
  const storm = at("skyline", { hour: 15, elev: 30 }, { thunder: true, rain: true, cloud_frac: 1, rain_tier: 1 });
  stacked(storm, ["light", "windows"]);
  stacked(at("forest", { month: 7, day: 15, hour: 20, minute: 50, elev: 1 }), ["light", "campfire"]);
  stacked(at("forest", NIGHT), ["light", "lamplight", "campfire"]);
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
