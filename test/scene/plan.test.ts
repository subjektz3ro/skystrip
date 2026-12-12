// SPDX-License-Identifier: GPL-2.0-or-later
// Which layers the planner picks: the sky and what crosses it, what lies on
// the ground, what falls, the small living details and the air. The demo
// presets double as fixtures: each is an ordinary scene input. The moon has
// its own suite, as do fog and the calendar.
import assert from "node:assert/strict";
import test from "node:test";
import { existsSync, readFileSync } from "node:fs";
import { packagedAsset } from "../../shared/scene/catalog.ts";
import { conditions } from "../../shared/scene/conditions.ts";
import { planScene } from "../../shared/scene/plan.ts";
import details from "../../shared/data/detail-banks.json" with { type: "json" };
import type { DemoPreset } from "../../shared/scene/demo.ts";
import type { SceneInput, SceneName } from "../../shared/model/scene.ts";
import {
  halloweenNight,
  has,
  inputFor,
  julyNight,
  layer,
  planned,
  preset,
  ref,
  sceneInput,
  withEnvironment,
  withWeather,
} from "../helpers/scene.ts";

const assetRef = (kind: string, args: number[]) => ref(packagedAsset(kind, args));

/** The named layer of a plan as "path#section", or undefined when the plan has none. */
const path = (plan: ReturnType<typeof planScene>, name: string) =>
  ref(plan.layers.find((found) => found.id === "layer-" + name));

// --- Rain and fog over a scene ---

/** Halloween night at the house as it is, and with rain and fog added. */
function dryAndWet() {
  const input = halloweenNight();
  return { before: planScene(input), wet: planScene(withWeather(input, { rain: true, fog: true })) };
}

test("rain and fog leave the chimney and the falling leaves as they were", () => {
  const { before, wet } = dryAndWet();
  assert.equal(path(before, "chimney"), path(wet, "chimney"));
  assert.equal(path(before, "leaves"), path(wet, "leaves"));
});

test("rain and fog change the house backdrop", () => {
  const { before, wet } = dryAndWet();
  assert.notEqual(path(before, "house"), path(wet, "house"));
});

test("rain adds a layer of its own", () => {
  const { before, wet } = dryAndWet();
  assert.ok(path(wet, "rain"));
  assert.ok(!path(before, "rain"));
});

// --- The sky ---

/** The plan for a still night at the house late in November, under a waning gibbous moon. */
function novemberNight() {
  const input = halloweenNight();
  input.environment.timestamp = Date.UTC(2026, 10, 26, 0);
  input.environment.moonPhase = 16;
  input.weather.wind_kmh = 0;
  return planScene(input);
}

test("a still, lightly clouded night at the house uses the dark backdrop for that cloud", () => {
  assert.equal(path(novemberNight(), "house"), assetRef("b", [1, 0, 0, 0]));
});

const overcast = (input: SceneInput) => withWeather(input, { cloud_frac: 1 });

test("overcast changes the backdrop", () => {
  const input = halloweenNight();
  assert.notEqual(ref(planScene(input).layers[0]), ref(planScene(overcast(input)).layers[0]));
});

test("when the sky clears, the plan is the same as before the cloud", () => {
  const input = halloweenNight();
  const clear = planScene(input);
  planScene(overcast(input));
  assert.deepEqual(planScene(input), clear);
});

test("moonset leaves the star field as it was", () => {
  const input = halloweenNight();
  const set = withEnvironment(input, { lunar: { ...input.environment.lunar, elevation: -0.5 } });
  assert.equal(ref(planScene(input).layers[0]), ref(planScene(set).layers[0]));
});

// --- Occasional things in the sky ---

/** Whether a flock crosses the house's summer-sunset sky in `month` (0-11) on this seed. */
function birdsAt(month: number, seed: number, weather = preset("SUNSET").weather): boolean {
  return has(inputFor("SUNSET", "house", { month, weather }, { seed }), "flock");
}

const HUNDRED_SEEDS = Array.from({ length: 100 }, (_, seed) => seed);

/** On how many of `seeds` a flock flies in `month`. */
const eveningsWithBirds = (month: number, seeds = HUNDRED_SEEDS) => seeds.filter((seed) => birdsAt(month, seed)).length;

test("dusk birds never fly in winter", () => {
  assert.equal(eveningsWithBirds(0), 0, "none in January");
  assert.equal(eveningsWithBirds(11), 0, "none in December");
});

test("dusk birds fly on two evenings in five in spring and one in five in summer", () => {
  assert.equal(eveningsWithBirds(3), 40, "two evenings in five in spring");
  assert.equal(eveningsWithBirds(6), 20, "one in five in summer");
});

test("dusk birds fly as often on negative seeds", () => {
  const negative = HUNDRED_SEEDS.map((seed) => -1 - seed);
  assert.equal(eveningsWithBirds(3, negative), 40, "a clock stepping back does not change the odds");
});

test("dusk birds do not fly in snow or rain", () => {
  assert.ok(!birdsAt(6, 0, { ...preset("SUNSET").weather, snow: true }), "not in snow");
  assert.ok(!birdsAt(6, 0, { ...preset("SUNSET").weather, rain: true }), "not in rain");
});

test("a rainbow follows rain in every scene", () => {
  for (const scene of ["house", "forest", "skyline", "grove", "lakefront"] as const) {
    assert.ok(has(inputFor("RAINBOW", scene), "rainbow"), scene);
  }
});

test("a rainbow needs rain just ended, a low sun, no snow and a sun that shows", () => {
  assert.ok(!has(inputFor("RAINBOW", "house", { afterRain: false }), "rainbow"), "no rain before it");
  assert.ok(!has(inputFor("RAINBOW", "house", { sun: 50 }), "rainbow"), "sun too high");
  const snowing = { ...preset("RAINBOW").weather, snow: true };
  assert.ok(!has(inputFor("RAINBOW", "house", { weather: snowing }), "rainbow"), "rain turned to snow");
  const clouded = { ...preset("RAINBOW").weather, cloud_frac: 1 };
  assert.ok(!has(inputFor("RAINBOW", "house", { weather: clouded }), "rainbow"), "no sun, no rainbow");
});

test("rain puts off the fireworks", () => {
  const wet = { ...preset("FIREWORKS").weather, rain: true };
  assert.ok(!has(inputFor("FIREWORKS", "house", { weather: wet }), "fireworks"), "rained off");
});

/** Whether fireworks burst over the house on the national day with the sun at `sun` degrees. */
const fireworksWithSun = (sun: number) => has(inputFor("FIREWORKS", "house", { sun }), "fireworks");

test("fireworks wait for the sun to set", () => {
  assert.equal(fireworksWithSun(0), false, "the sun on the horizon");
  assert.equal(fireworksWithSun(2), false, "the sun just up");
});

test("fireworks need only the sun to have set, not a dark sky", () => {
  assert.equal(fireworksWithSun(-2), true, "a midsummer night in the far north stays in twilight");
});

test("away from the water, each burst's light falls on the scene, in step with the show", () => {
  for (const [scene, row] of [
    ["house", 0],
    ["forest", 1],
    ["skyline", 2],
    ["grove", 3],
  ] as const) {
    const input = inputFor("FIREWORKS", scene);
    const glow = JSON.parse(layer(input, "fireworks-glow"));
    assert.deepEqual({ path: glow.path, section: glow.section }, packagedAsset("glow", [row, 0]), scene);
    assert.ok(
      glow.z > JSON.parse(layer(input, "fireworks")).z,
      `${scene}: the light lies on the ground, the bursts behind it`,
    );
  }
  assert.ok(!has(inputFor("FIREWORKS", "lakefront"), "fireworks-glow"), "the lakefront's fireworks light the water");
  const wet = { ...preset("FIREWORKS").weather, rain: true };
  assert.ok(!has(inputFor("FIREWORKS", "house", { weather: wet }), "fireworks-glow"), "no show, no light");
});

test("on a hot, dry, still afternoon the lakefront's far shore shimmers, and no other scene's ground", () => {
  // The hot-day ground exists only where it can be asked for, so it is looked
  // up only when the plain ground is not the one planned.
  const hotGround = (input: SceneInput) => {
    const c = conditions(input);
    return assetRef("lakefront-heat", [c.style, c.light]);
  };
  const shimmers = (change: Partial<DemoPreset> = {}) => {
    const input = inputFor("HEAT WAVE", "lakefront", change);
    const c = conditions(input);
    const ground = ref(planned(input, "lakefront"));
    if (ground === assetRef("lakefront", [c.style, c.light, 0, 0])) return false;
    assert.equal(ground, hotGround(input));
    return true;
  };
  const hot = preset("HEAT WAVE").weather;
  assert.ok(shimmers(), "a heat wave");
  assert.ok(shimmers({ weather: { ...hot, temp_c: 30 } }), "from 30 C");
  assert.ok(!shimmers({ weather: { ...hot, temp_c: 29 } }), "below 30 C");
  assert.ok(!shimmers({ weather: { ...hot, wind_kmh: 25 } }), "a stiff breeze mixes the air");
  assert.ok(shimmers({ weather: { ...hot, cloud_frac: 0.45 } }), "partly cloudy");
  assert.ok(!shimmers({ weather: { ...hot, cloud_frac: 0.8 } }), "mostly cloudy");
  assert.ok(!shimmers({ weather: { ...hot, rain: true, rain_tier: 1 } }), "rain cools the ground");
  assert.ok(!shimmers({ weather: { ...hot, fog: true } }), "fog");
  assert.ok(!shimmers({ sun: 12 }), "the sun is too low");
  for (const scene of ["house", "forest", "skyline", "grove"] as const) {
    const input = inputFor("HEAT WAVE", scene);
    assert.ok(!planScene(input).layers.some((planned) => ref(planned) === hotGround(input)), scene);
  }
});

test("a lake-freezing week ices the lakefront over, drifted once snow lies, and stills its spray", () => {
  const gale = { ...preset("WINTER NIGHT").weather, wind_kmh: 60, wind_dir: 270 };
  const open = inputFor("WINTER NIGHT", "lakefront", { weather: gale }, { frozen: false });
  const frozen = inputFor("WINTER NIGHT", "lakefront", { weather: gale });
  assert.ok(has(open, "spray") && !has(open, "ice"), "open water takes the spray");
  assert.ok(has(frozen, "ice") && !has(frozen, "spray"), "ice does not");
  const light = conditions(frozen).light;
  const ice = (input: SceneInput) => {
    const { path, section } = JSON.parse(layer(input, "ice"));
    return { path, section };
  };
  assert.deepEqual(ice(frozen), packagedAsset("ice", [light, 1]), "drifted");
  const bare = inputFor("WINTER NIGHT", "lakefront", { weather: { ...gale, snow_depth_m: 0 } });
  assert.deepEqual(ice(bare), packagedAsset("ice", [light, 0]), "bare ice");
  assert.ok(!has(inputFor("WINTER NIGHT", "house"), "ice"), "only the lakefront has a lake");
});

test("demo presets as cold as a lake-freezing week show the lake frozen", () => {
  for (const [title, frozen] of [
    ["WINTER NIGHT", true],
    ["BLIZZARD", true],
    ["SNOWFALL", false],
    ["CHRISTMAS", false],
  ] as const) {
    assert.equal(has(inputFor(title, "lakefront"), "ice"), frozen, title);
  }
});

test("over water, fireworks play in front of the ground", () => {
  const z = (input: SceneInput, name: string) => JSON.parse(layer(input, name)).z as number;
  assert.ok(z(inputFor("FIREWORKS", "lakefront"), "fireworks-water") > z(inputFor("FIREWORKS", "house"), "fireworks"));
});

test("over water, fireworks play under an id of their own", () => {
  const lake = inputFor("FIREWORKS", "lakefront");
  assert.ok(has(lake, "fireworks-water"));
  assert.ok(!has(lake, "fireworks"), "the firmware does not restack an element it already has");
});

/**
 * Whether a flight crosses `scene` on the moonlit night with this seed, the
 * preset changed by `change`.
 */
function flightOver(scene: SceneName, seed = 0, change: Partial<DemoPreset> = {}): boolean {
  return has(inputFor("MOONLIT", scene, change, { seed }), "aircraft");
}

test("a flight crosses a clear, dark city sky on one night in three", () => {
  const nights = [0, 1, 2, 3, 4, 5].map((seed) => flightOver("skyline", seed));
  assert.deepEqual(nights, [true, false, false, true, false, false]);
});

test("a flight crosses only the scenes with a city", () => {
  for (const scene of ["skyline", "lakefront"] as const) assert.equal(flightOver(scene), true, scene);
  for (const scene of ["house", "forest", "grove"] as const) assert.equal(flightOver(scene), false, scene);
});

test("a flight needs the sun more than six degrees below the horizon", () => {
  assert.equal(flightOver("skyline", 0, { sun: -8 }), true, "eight degrees down");
  assert.equal(flightOver("skyline", 0, { sun: -6 }), false, "six degrees down");
});

test("no flight crosses a wet, overcast or foggy city sky", () => {
  const night = preset("MOONLIT").weather;
  assert.equal(flightOver("skyline", 0, { weather: { ...night, rain: true } }), false, "rain");
  assert.equal(flightOver("skyline", 0, { weather: { ...night, cloud_frac: 1 } }), false, "overcast");
  assert.equal(flightOver("skyline", 0, { weather: { ...night, fog: true } }), false, "fog");
});

// --- Low cloud on tall buildings ---

/**
 * Whether low cloud sits on the Skyline's towers under this weather; the
 * fixture's air is dry, at 50% humidity.
 */
function cloudDeck(weather: Partial<SceneInput["weather"]>): boolean {
  return has(sceneInput({ scene: "skyline", weather }), "cloud-deck");
}

test("low cloud sits on the towers under full cover in humid air", () => {
  assert.equal(cloudDeck({ cloud_frac: 1, humidity: 95, fog: false }), true);
});

test("full cloud cover in dry air without fog leaves the towers clear", () => {
  assert.equal(cloudDeck({ cloud_frac: 1, humidity: 50, fog: false }), false);
});

test("fog under full cover brings low cloud onto the towers even in dry air", () => {
  assert.equal(cloudDeck({ cloud_frac: 1, humidity: 50, fog: true }), true);
});

test("without fog, low cloud needs humidity of at least 90", () => {
  assert.equal(cloudDeck({ cloud_frac: 1, humidity: 90 }), true, "90 is humid enough");
  assert.equal(cloudDeck({ cloud_frac: 1, humidity: 89.9 }), false, "just under 90 is not");
});

test("low cloud needs cloud cover of at least 0.95, however humid or foggy it is", () => {
  assert.equal(cloudDeck({ cloud_frac: 0.95, humidity: 95 }), true, "0.95 is cover enough");
  assert.equal(cloudDeck({ cloud_frac: 0.94, humidity: 95 }), false, "humid, but just under 0.95");
  assert.equal(cloudDeck({ cloud_frac: 0.94, humidity: 50, fog: true }), false, "foggy, but just under 0.95");
});

test("low cloud is for the scenes with tall buildings", () => {
  assert.ok(has(inputFor("STORM", "skyline"), "cloud-deck") && has(inputFor("STORM", "lakefront"), "cloud-deck"));
  assert.ok(!has(inputFor("STORM", "house"), "cloud-deck") && !has(inputFor("SUNNY DAY", "skyline"), "cloud-deck"));
});

// --- Rain and snow, carried by the wind ---

/** The storm's rain over the house in this wind. */
const stormRain = (wind_kmh: number, wind_dir: number, change: Partial<SceneInput["weather"]> = {}) =>
  layer(inputFor("STORM", "house", { weather: { ...preset("STORM").weather, wind_kmh, wind_dir, ...change } }), "rain");

test("driven rain slants the way the wind carries it", () => {
  const calm = stormRain(5, 270);
  const fromWest = stormRain(40, 270);
  const fromEast = stormRain(40, 90);
  assert.equal(new Set([calm, fromWest, fromEast]).size, 3, "straight, right-slanted and left-slanted rain differ");
  assert.equal(stormRain(40, 250), fromWest, "any westerly slants it the same way");
  assert.equal(stormRain(40, 110), fromEast, "any easterly slants it the same way");
});

test("rain slants from a wind of 25 km/h", () => {
  assert.equal(stormRain(24.9, 270), stormRain(5, 270), "24.9 km/h still falls straight");
  assert.equal(stormRain(25, 270), stormRain(40, 270), "25 km/h slants it");
});

test("a thunderstorm's rain is never drawn as drizzle", () => {
  assert.equal(stormRain(5, 270, { rain_tier: 0 }), stormRain(5, 270, { rain_tier: 1 }));
});

test("wind streaks and chimney smoke go the same way as the rain", () => {
  const blown = (name: string, wind_dir: number) => {
    const weather = { ...preset("STORM").weather, wind_kmh: 40, wind_dir, temp_c: 0 };
    return layer(inputFor("STORM", "house", { weather }), name);
  };
  for (const name of ["rain", "wind", "chimney"]) {
    assert.notEqual(blown(name, 270), blown(name, 90), name + " differs by wind direction");
    assert.equal(blown(name, 270), blown(name, 300), name + " is the same for any westerly");
  }
});

/**
 * The catalog's snowfall for a drive step: 0 drifting, 1 driven right, 2 driven
 * left, 3 and 4 the same in a blizzard.
 */
const snowDrive = (step: number) => packagedAsset("s", [0, step]);

test("each way snow can be driven is an animation of its own", () => {
  const steps = [0, 1, 2, 3, 4].map(snowDrive);
  assert.equal(new Set(steps.map((asset) => JSON.stringify(asset))).size, 5, "each is its own animation");
});

/** The snowfall over `scene` in this wind, as its bank and section. */
function snowfall(scene: SceneName, wind_kmh: number, wind_dir: number) {
  const weather = { ...preset("SNOWFALL").weather, wind_kmh, wind_dir };
  const found = planned(inputFor("SNOWFALL", scene, { weather }), "snow")!;
  return { path: found.path, section: found.section };
}

/** The scenes whose snowfall these tests read; every scene shares the same snowfall. */
const SNOWY = ["house", "forest"] as const;

test("falling snow drifts straight down in a light wind", () => {
  for (const scene of SNOWY) assert.deepEqual(snowfall(scene, 5, 270), snowDrive(0), scene);
});

test("falling snow is driven the way the wind blows", () => {
  for (const scene of SNOWY) {
    assert.deepEqual(snowfall(scene, 30, 270), snowDrive(1), `${scene}: from the west, to the right`);
    assert.deepEqual(snowfall(scene, 30, 90), snowDrive(2), `${scene}: from the east, to the left`);
    assert.deepEqual(snowfall(scene, 30, 300), snowDrive(1), `${scene}: any westerly drives snow the same way`);
  }
});

test("falling snow becomes a blizzard in a gale", () => {
  for (const scene of SNOWY) {
    assert.deepEqual(snowfall(scene, 55, 270), snowDrive(3), `${scene}: a blizzard to the right`);
    assert.deepEqual(snowfall(scene, 55, 90), snowDrive(4), `${scene}: a blizzard to the left`);
  }
});

test("snow is driven from a wind of 25 km/h", () => {
  assert.deepEqual(snowfall("house", 24.9, 270), snowDrive(0), "24.9 km/h");
  assert.deepEqual(snowfall("house", 25, 270), snowDrive(1), "25 km/h");
});

test("driven snow becomes a blizzard from a wind of 45 km/h", () => {
  assert.deepEqual(snowfall("house", 44.9, 270), snowDrive(1), "44.9 km/h");
  assert.deepEqual(snowfall("house", 45, 270), snowDrive(3), "45 km/h");
});

// --- Small living details ---

test("fireflies come out on dry summer nights warmer than 15 C", () => {
  assert.ok(has(julyNight("house", 20), "fireflies"), "a warm night");
  assert.ok(has(julyNight("house", 15.5), "fireflies"), "just over 15 C");
  assert.ok(!has(julyNight("house", 15), "fireflies"), "15 C itself is too cool");
  assert.ok(!has(julyNight("house", 8), "fireflies"), "a cold night");
  assert.ok(!has(julyNight("house", 20, { weather: { rain: true } }), "fireflies"), "not in rain");
  assert.ok(!has(julyNight("house", 20, { environment: { solarElevation: 10 } }), "fireflies"), "not by day");
  const january = { timestamp: Date.UTC(2026, 0, 15, 3) };
  assert.ok(!has(julyNight("house", 20, { environment: january }), "fireflies"), "not in winter, however mild");
});

test("the forest's second swarm keeps to the fireflies' nights", () => {
  assert.ok(!has(julyNight("forest", 15), "orbit"), "the second swarm keeps to the same nights");
});

/** The house's chimney on Halloween night at this temperature and wind. */
function chimney(temp_c: number, wind_kmh = 32) {
  return planned(withWeather(halloweenNight(), { temp_c, wind_kmh }), "chimney");
}

test("from 5 C up the chimney stands without smoke, whatever the wind", () => {
  const cold = chimney(4.99);
  for (const temperature of [5, 15, 30]) {
    for (const wind of [0, 12, 60]) {
      const warm = chimney(temperature, wind);
      assert.ok(warm, "The chimney is permanent house architecture");
      assert.equal(ref(warm), ref(details.chimney), `${temperature} C in a ${wind} km/h wind`);
      assert.equal(warm.z, cold!.z);
    }
  }
});

test("the chimney smokes only below 5 C", () => {
  assert.notEqual(ref(chimney(4.99)), ref(chimney(5)), "Only cold weather selects smoke");
});

test("chimney smoke bends more in a stronger wind", () => {
  assert.notEqual(ref(chimney(0, 0)), ref(chimney(0, 60)), "Smoke keeps its wind response");
});

test("the same cold picks the same smoke again", () => {
  const cold = chimney(4.99);
  chimney(30);
  assert.deepEqual(chimney(4.99), cold);
});

const leaf = (input: SceneInput) => planned(input, "leaves");

test("Skyline has no falling leaves", () => {
  assert.equal(leaf({ ...halloweenNight(), scene: "skyline" }), undefined);
});

test("House and Forest shed leaves from banks of their own", () => {
  const input = halloweenNight();
  const house = leaf(input);
  const forest = leaf({ ...input, scene: "forest" });
  assert.ok(house && forest);
  assert.notEqual(house.path, forest.path);
});

test("falling leaves follow the wind's direction", () => {
  const input = halloweenNight();
  assert.notEqual(ref(leaf(input)), ref(leaf(withWeather(input, { wind_dir: 270 }))), "the wind turned");
});

test("falling leaves take their colour from the sun", () => {
  const input = halloweenNight();
  assert.notEqual(ref(leaf(input)), ref(leaf(withEnvironment(input, { solarElevation: 30 }))), "the sun came up");
});

test("no leaves fall in snow, in still air or in summer", () => {
  const input = halloweenNight();
  assert.equal(leaf(withWeather(input, { snow: true })), undefined, "snow");
  assert.equal(leaf(withWeather(input, { wind_kmh: 4 })), undefined, "still air");
  assert.equal(leaf(withEnvironment(input, { timestamp: Date.UTC(2026, 6, 15) })), undefined, "July");
});

/**
 * The leaves layer of a recipe scene at 45 degrees north in the middle of
 * `month` (0-11), in a westerly.
 */
function recipeLeaves(scene: "grove" | "lakefront", month: number, wind_kmh: number) {
  const input = halloweenNight();
  input.scene = scene;
  input.latitude = 45;
  input.environment.timestamp = Date.UTC(2026, month, 15, 12);
  Object.assign(input.weather, { wind_kmh, wind_dir: 270 });
  return leaf(input);
}

test("Grove sheds leaves from its own bank in an autumn wind", () => {
  assert.equal(recipeLeaves("grove", 9, 12)?.path, details.groveLeaves.path);
});

test("Grove drops no leaves in still air or in summer", () => {
  assert.equal(recipeLeaves("grove", 9, 2), undefined, "still air drops nothing");
  assert.equal(recipeLeaves("grove", 6, 12), undefined, "summer drops nothing");
});

test("Lakefront has no falling leaves", () => {
  assert.equal(recipeLeaves("lakefront", 9, 12), undefined);
});

// --- Every layer the planner can pick is packaged ---

/** Every `path#section` that exists in the packaged bank files, read from the files themselves. */
function packagedSections(): Set<string> {
  const catalog = JSON.parse(readFileSync(new URL("../../tools/asset-manifest.json", import.meta.url), "utf8"));
  const known = new Set<string>();
  for (const row of [...catalog.assets, ...Object.values(details)]) {
    const bytes = readFileSync(new URL("../../src/" + row.path, import.meta.url));
    // The container's header gives the section count at byte 26; each entry is
    // 12 bytes and a NUL-ended name.
    let cursor = 34;
    for (let i = 0; i < bytes.readUInt32LE(26); i++) {
      cursor += 12;
      const end = bytes.indexOf(0, cursor);
      assert.ok(end > cursor);
      known.add(row.path + "#" + bytes.subarray(cursor, end).toString());
      cursor = end + 1;
    }
  }
  return known;
}

/**
 * Scene input number `i` of a repeatable pseudo-random sample across every
 * weather and sky condition.
 */
function sampledInput(i: number, random: () => number): SceneInput {
  const input = halloweenNight();
  const wx = input.weather;
  const env = input.environment;
  input.scene = (["house", "forest", "skyline"] as const)[i % 3];
  env.timestamp = Date.UTC(
    2026,
    Math.floor(random() * 12),
    1 + Math.floor(random() * 28),
    Math.floor(random() * 24),
    Math.floor(random() * 60),
  );
  env.solarElevation = random() * 150 - 60;
  env.moonPhase = random() * 28;
  env.lunar = { elevation: random() * 180 - 90, horizon: 0.125, arc: random() };
  env.utcOffsetSeconds = -Math.floor(random() * 11) * 3600;
  if (i % 9 === 0) {
    env.eclipse = {
      in_umbra: true,
      umbra_dx: i % 2 ? 2.5 : -2.5,
      umbra_dy: 0,
      umbra_r: 2.5,
      obscuration: i % 3 ? 0.5 : 1,
    };
  }
  wx.cloud_frac = random();
  wx.rain = random() < 0.3;
  wx.snow = random() < 0.2;
  wx.thunder = random() < 0.15;
  wx.severe = random() < 0.15;
  wx.wind_kmh = random() * 100;
  wx.wind_dir = random() * 360;
  wx.rain_tier = Math.floor(random() * 3);
  wx.temp_c = random() * 60 - 20;
  wx.humidity = random() * 100;
  wx.visibility_m = random() * 20000;
  wx.snow_depth_m = random() * 0.5;
  wx.fog = random() < 0.1;
  wx.obscuration = ["", "haze", "smoke", "dust", "ash"][Math.floor(random() * 5)] as typeof wx.obscuration;
  input.seed = i;
  return input;
}

/**
 * Twelve thousand sampled inputs, the same ones on every call, each with the
 * layers planned for it.
 */
function* sampledPlans(): Generator<{ input: SceneInput; layers: ReturnType<typeof planScene>["layers"] }> {
  let seed = 39;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 12000; i++) {
    const input = sampledInput(i, random);
    yield { input, layers: planScene(input).layers };
  }
}

test("every layer picked across a sample of compound live conditions is a section of a packaged bank", () => {
  const known = packagedSections();
  for (const { input, layers } of sampledPlans()) {
    for (const found of layers) {
      assert.ok(known.has(ref(found)!), "missing combination: " + ref(found) + " " + JSON.stringify(input));
    }
  }
});

test("every sampled layer has a whole-number depth and a path within the firmware's 64 characters", () => {
  for (const { layers } of sampledPlans()) {
    for (const found of layers) {
      assert.ok(Number.isInteger(found.z));
      assert.ok(found.path.length <= 64);
    }
  }
});

test("the sample reaches over 3000 animations, held in banks of many each that all exist", () => {
  const files = new Set<string>();
  const variants = new Set<string>();
  for (const { layers } of sampledPlans()) {
    for (const found of layers) {
      variants.add(ref(found)!);
      files.add(found.path);
    }
  }
  for (const file of files) assert.ok(existsSync(new URL("../../src/" + file, import.meta.url)), file);
  assert.ok(variants.size > 3000);
  // About 25 variants a bank file in this sample, from under 450 files in all.
  assert.ok(files.size < 450 && variants.size >= 10 * files.size, "bounded banks replace thousands of tiny files");
});
