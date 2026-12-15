// SPDX-License-Identifier: GPL-2.0-or-later
// What differs between scenes: each one's own ground and details, and which
// of the shared details it takes part in. Read back through the plan.
import assert from "node:assert/strict";
import test from "node:test";
import details from "../../shared/data/detail-banks.json" with { type: "json" };
import type { DemoPreset } from "../../shared/scene/demo.ts";
import { Z } from "../../shared/scene/layers.ts";
import { packagedAsset } from "../../shared/scene/catalog.ts";
import { conditions } from "../../shared/scene/conditions.ts";
import { planScene } from "../../shared/scene/plan.ts";
import { SCENES } from "../../shared/scene/scenes.ts";
import type { SceneInput, SceneName } from "../../shared/model/scene.ts";
import {
  halloweenNight,
  has,
  inputFor,
  julyNight,
  layer,
  layerIds,
  lightVariant,
  planned,
  preset,
  ref,
  sceneInput,
  withEnvironment,
  withWeather,
} from "../helpers/scene.ts";

// --- House ---

// Pin the authored sections, rather than any window animation that
// satisfies the same schedule.
const TELEVISION = {
  id: "layer-window",
  path: "appmeta/scenes/s1b83fed1eb025372/00/068.anim",
  section: "02",
  z: Z.ownLight,
};
const BEDTIME_LAMP = { ...TELEVISION, path: "appmeta/scenes/s1b83fed1eb025372/00/004.anim", section: "39" };
/** The TV playing inside its own light, once the lamps are lit (the light's sources 3 to 5). */
const TV_IN_ITS_LIGHT = "the TV, inside its light";

/** What the House window shows: the TV or the lamp on its own, or the TV inside its light. */
function windowShows(input: SceneInput) {
  const window = planned(input, "window");
  if (window) return window;
  const light = planned(input, "lamplight");
  return light && Math.floor(lightVariant(light).args[0] / 3) === 1 ? TV_IN_ITS_LIGHT : undefined;
}

/** Where the TV plays at this moment: on its own, or inside its light once the lamps are lit. */
const television = (input: SceneInput) => (has(input, "lamplight") ? TV_IN_ITS_LIGHT : TELEVISION);

test("the TV plays from 19:00 to 01:00 local time, followed by the bedtime lamp until 05:00", () => {
  const times = [
    [18, 59, 59, undefined],
    [19, 0, 0, TELEVISION],
    [23, 59, 59, TELEVISION],
    [0, 0, 0, TELEVISION],
    [0, 59, 59, TELEVISION],
    [1, 0, 0, BEDTIME_LAMP],
    [4, 59, 59, BEDTIME_LAMP],
    [5, 0, 0, undefined],
  ] as const;
  for (const offset of [-21600, 19800, 50400]) {
    for (const preview of [false, true]) {
      for (const [hour, minute, second, expected] of times) {
        const input = sceneInput({
          preview,
          environment: {
            timestamp: Date.UTC(2026, 6, 15, hour, minute, second) - offset * 1000,
            utcOffsetSeconds: offset,
          },
        });
        assert.deepEqual(
          windowShows(input),
          expected === TELEVISION ? television(input) : expected,
          `${hour}:${minute}:${second}, offset ${offset}, preview ${preview}`,
        );
      }
    }
  }
});

test("the TV starts at 19:00 even before sunset, while the original bedtime lamp still requires darkness", () => {
  for (const sun of [1, 40]) {
    assert.deepEqual(windowShows(inputFor("MOONLIT", "house", { hour: 19, sun })), TELEVISION);
  }
  assert.equal(windowShows(inputFor("MOONLIT", "house", { hour: 19, sun: -20 })), TV_IN_ITS_LIGHT);
  assert.deepEqual(planned(inputFor("MOONLIT", "house", { hour: 3, sun: -20 }), "window"), BEDTIME_LAMP);
  assert.equal(planned(inputFor("MOONLIT", "house", { hour: 3, sun: 40 }), "window"), undefined);
});

// The bar plays every animation on its own clock, so a TV picture and its light
// drawn as two animations drift apart over an evening (docs/DESIGN.md, "Light").
test("once the lamps are lit the TV plays inside its own light, so the two never drift apart", () => {
  for (const sun of [-4, -20]) {
    const night = inputFor("MOONLIT", "house", { hour: 21, sun });
    assert.equal(planned(night, "window"), undefined, `sun ${sun}: no picture of its own`);
    assert.equal(lightVariant(planned(night, "lamplight")!).args[0], 3, `sun ${sun}: the TV's light, picture and all`);
  }
  const dusk = inputFor("MOONLIT", "house", { hour: 19, sun: -2 });
  assert.deepEqual(planned(dusk, "window"), TELEVISION, "before the lamps are lit the picture plays alone");
  assert.equal(planned(dusk, "lamplight"), undefined);
});

// A whole coat is too little snow to roll a snowman from: the coat is drawn from
// 3 cm, the snowman only from 8 cm.
test("the snowman takes 8 cm of snow to build: a yard covered from 3 cm has none", () => {
  const snowman = (snow_depth_m: number) => has(sceneInput({ scene: "house", weather: { snow_depth_m } }), "snowman");
  assert.ok(!snowman(0), "no snow");
  assert.ok(!snowman(0.02), "a dusting");
  assert.ok(!snowman(0.03), "3 cm covers the ground and builds nothing");
  assert.ok(!snowman(0.079), "just under 8 cm");
  assert.ok(snowman(0.08), "8 cm");
  assert.ok(snowman(0.4), "deep snow");
});

// The snowman is drawn in the settled snow's own colour, so it needs the whole coat under it.
test("the least snow that builds a snowman is drawn as a whole coat, not a dusting", () => {
  const least = sceneInput({ scene: "house", weather: { snow_depth_m: 0.08 } });
  assert.ok(has(least, "snowman"));
  assert.ok(conditions(least).snow >= 2, "the yard is covered under it");
});

test("settled snow is drawn as a dusting from 1 cm, whole from 3 cm and drifted from 25 cm", () => {
  const step = (snow_depth_m: number) => conditions(sceneInput({ scene: "house", weather: { snow_depth_m } })).snow;
  assert.deepEqual([0, 0.009, 0.01, 0.029, 0.03, 0.07, 0.249, 0.25, 2].map(step), [0, 0, 1, 1, 2, 2, 2, 3, 3]);
});

test("the snowman stands in the house's yard in deep snow, and in no other scene", () => {
  const snowman = (scene: SceneName) => has(sceneInput({ scene, weather: { snow_depth_m: 0.4 } }), "snowman");
  assert.ok(!snowman("forest") && !snowman("grove"), "only the house has a yard to build one in");
  assert.ok(has(inputFor("WINTER NIGHT", "house"), "snowman") && !has(inputFor("SUNNY DAY", "house"), "snowman"));
  assert.ok(!has(inputFor("WINTER NIGHT", "forest"), "snowman"));
});

test("the chimney belongs to the house alone", () => {
  for (const scene of ["house", "forest", "skyline"] as const) {
    assert.equal(has({ ...halloweenNight(), scene }, "chimney"), scene === "house", scene);
  }
});

test("the campfire belongs to the forest alone", () => {
  for (const scene of ["house", "forest", "skyline"] as const) {
    assert.equal(has({ ...halloweenNight(), scene }, "campfire"), scene === "forest", scene);
  }
});

// --- Forest ---

/** The forest on Halloween night, with single weather fields replaced. */
const forestNight = (weather: Partial<SceneInput["weather"]>) =>
  withWeather({ ...halloweenNight(), scene: "forest" }, weather);

test("the campfire keeps burning in falling snow and in light or moderate rain", () => {
  assert.ok(has(forestNight({ snow: true }), "campfire"), "falling snow");
  assert.ok(has(forestNight({ rain: true, rain_tier: 0 }), "campfire"), "light rain");
  assert.ok(has(forestNight({ rain: true, rain_tier: 1 }), "campfire"), "moderate rain");
});

test("heavy rain and thunderstorms put the campfire out", () => {
  assert.ok(!has(forestNight({ rain: true, rain_tier: 2 }), "campfire"), "heavy rain");
  assert.ok(!has(forestNight({ thunder: true }), "campfire"), "a thunderstorm");
  assert.ok(!has(forestNight({ thunder: true, snow: true }), "campfire"), "thundersnow");
});

test("the campfire is not lit by day", () => {
  for (const scene of ["house", "forest", "skyline"] as const) {
    const input = { ...halloweenNight(), scene };
    assert.ok(!has(withEnvironment(input, { solarElevation: 30 }), "campfire"), scene);
  }
});

test("the forest never keeps the owl in its looping scenery", () => {
  for (let seed = 0; seed < 6; seed++) {
    assert.ok(!has(inputFor("MOONLIT", "forest", {}, { seed }), "owl"));
  }
});

// --- Shared details a scene opts into ---

test("fireflies belong to House, Forest and Grove", () => {
  const withFireflies = SCENES.filter((scene) => has(julyNight(scene, 20), "fireflies"));
  assert.deepEqual(withFireflies, ["house", "forest", "grove"]);
});

test("only the forest has a second, orbiting swarm", () => {
  assert.deepEqual(
    SCENES.filter((scene) => has(julyNight(scene, 20), "orbit")),
    ["forest"],
  );
});

test("every scene is decorated for both holidays by exactly one layer of its own", () => {
  for (const scene of SCENES) {
    for (const title of ["CHRISTMAS", "HALLOWEEN"]) {
      const ids = layerIds(inputFor(title, scene));
      const own = ["layer-roof", "layer-windows", "layer-holiday"].filter((id) => ids.includes(id));
      assert.equal(own.length, 1, `${scene} at ${title}: ${own.join(" ") || "nothing"}`);
    }
  }
});

test("no scene is decorated on an ordinary day", () => {
  for (const scene of SCENES) assert.ok(!has(inputFor("SUNNY DAY", scene), "holiday"), scene);
});

test("Forest, Grove and Lakefront take the shared holiday decorations, each its own for each holiday", () => {
  const decorations = SCENES.filter((scene) => has(inputFor("CHRISTMAS", scene), "holiday"));
  assert.deepEqual(decorations, ["forest", "grove", "lakefront"]);
  const seen = new Set(
    decorations.flatMap((scene) => ["CHRISTMAS", "HALLOWEEN"].map((title) => layer(inputFor(title, scene), "holiday"))),
  );
  assert.equal(seen.size, 6, "three scenes, two holidays, no two alike");
});

/** The forest's decorations for the holiday preset `title`, changed by `change`. */
const forestDecorations = (title: string, change: Partial<DemoPreset> = {}) =>
  layer(inputFor(title, "forest", change), "holiday");

test("the forest is decorated differently for Christmas and for Halloween", () => {
  assert.notEqual(forestDecorations("CHRISTMAS"), forestDecorations("HALLOWEEN"));
});

test("the forest's decorations are its own, not the grove's", () => {
  assert.notEqual(forestDecorations("HALLOWEEN"), layer(inputFor("HALLOWEEN", "grove"), "holiday"));
});

test("the forest's decorations follow the light", () => {
  assert.notEqual(
    forestDecorations("HALLOWEEN"),
    forestDecorations("HALLOWEEN", { sun: 30 }),
    "a pumpkin is lit by the day",
  );
});

/** A scene's Christmas decoration with snow lying `snow_depth_m` deep. */
const christmasDecoration = (scene: SceneName, snow_depth_m: number) =>
  layer(
    inputFor("CHRISTMAS", scene, { weather: { cloud_frac: 0.8, snow: true, snow_depth_m, temp_c: -3 } }),
    "holiday",
  );

test("the Grove's and the Lakefront's Christmas fir carries snow once snow lies", () => {
  for (const scene of ["grove", "lakefront"] as const) {
    assert.notEqual(christmasDecoration(scene, 0.12), christmasDecoration(scene, 0), scene);
    assert.equal(christmasDecoration(scene, 0.4), christmasDecoration(scene, 0.02), "one snowy fir, at any depth");
  }
});

test("the forest's lights hang on a pine that carries its own snow, so they are the same on bare ground", () => {
  assert.equal(christmasDecoration("forest", 0.12), christmasDecoration("forest", 0));
});

test("the house roof is lit differently for Christmas and for Halloween", () => {
  assert.notEqual(layer(inputFor("CHRISTMAS", "house"), "roof"), layer(inputFor("HALLOWEEN", "house"), "roof"));
});

test("the House's holiday bulbs are their own light: no light on the scene is drawn over them", () => {
  for (const title of ["CHRISTMAS", "HALLOWEEN"]) {
    const input = inputFor(title, "house");
    const bulbs = planned(input, "roof");
    assert.ok(bulbs, title);
    assert.equal(bulbs.z, Z.ownLight, title);
    // Both presets are nights, so the scene has a night light and the lamps'
    // light: each would dim a bulb.
    for (const light of ["light", "lamplight"]) {
      const over = planned(input, light);
      assert.ok(over && over.z < bulbs.z, `${title}: ${light}`);
    }
    // By day too, when the sun's light is the layer that would cover them.
    const day = inputFor(title, "house", { hour: 13, sun: 40 });
    assert.ok(planned(day, "light")!.z < planned(day, "roof")!.z, `${title} by day`);
  }
});

// --- Skyline ---

/**
 * Local hours on Halloween, with the traffic density and window occupancy steps
 * each should pick.
 */
const CITY_HOURS: [hour: number, density: number, occupancy: number][] = [
  [0, 0, 0],
  [5, 1, 1],
  [8, 2, 1],
  [12, 1, 1],
  [18, 2, 2],
  [21, 1, 2],
  [23, 0, 0],
];

/** Skyline on Halloween night at this local hour in Chicago, live or as a forecast preview. */
function skylineAt(hour: number, preview = false): SceneInput {
  const input: SceneInput = { ...halloweenNight(), scene: "skyline", preview };
  // Timestamp is next day in UTC; selected location still has this hour.
  input.environment.timestamp = Date.UTC(2026, 9, 31, hour + 6);
  input.environment.utcOffsetSeconds = -21600;
  return input;
}

const hex = (slot: number) => slot.toString(16).padStart(2, "0");

test("Skyline traffic follows the local hour: none late at night, most in the rush hours", () => {
  for (const [hour, density] of CITY_HOURS) {
    for (const forecast of [false, true]) {
      const traffic = planned(skylineAt(hour, forecast), "city-traffic")!;
      assert.equal(traffic.section, hex(density * 6 + 1), `${hour}:00${forecast ? " forecast" : ""}`);
      assert.equal(traffic.path, details.cityTraffic.path);
    }
  }
});

test("a rainy night's traffic throws its light on the wet road, by the hour's density", () => {
  for (const [hour, density] of CITY_HOURS) {
    const input = skylineAt(hour);
    input.weather = { ...input.weather, rain: true, rain_tier: 1, cloud_frac: 1 };
    const traffic = planned(input, "city-traffic")!;
    const wet = (details as Record<string, { path: string }>).cityTrafficWet;
    assert.ok(wet, "the wet nights' bank");
    assert.equal(traffic.path, wet.path, `${hour}:00`);
    assert.equal(traffic.section, hex(density * 3 + 0), `${hour}:00`);
  }
  const dry = planned(skylineAt(21), "city-traffic")!;
  assert.equal(dry.path, details.cityTraffic.path, "a dry night keeps the dry set");
});

test("Skyline windows are lit by how many people are in at the local hour", () => {
  for (const [hour, , occupancy] of CITY_HOURS) {
    for (const forecast of [false, true]) {
      const windows = planned(skylineAt(hour, forecast), "windows")!;
      assert.equal(windows.section, hex(occupancy * 9 + 2), `${hour}:00${forecast ? " forecast" : ""}`);
      assert.equal(windows.path, details.cityWindows.path);
    }
  }
});

test("the road lies over the city, and the traffic over the road", () => {
  for (const [hour] of CITY_HOURS) {
    for (const forecast of [false, true]) {
      const input = skylineAt(hour, forecast);
      assert.ok(planned(input, "city-road")!.z > planned(input, "city")!.z, `${hour}:00`);
      assert.ok(planned(input, "city-traffic")!.z > planned(input, "city-road")!.z, `${hour}:00`);
    }
  }
});

/** Skyline at 23:00 local time on Halloween with the sun up, as in a forecast preview. */
const skylineInDaylight = () => withEnvironment(skylineAt(23, true), { solarElevation: 30 });

test("in ordinary daylight the Skyline has no lit windows", () => {
  assert.equal(planned(skylineInDaylight(), "windows"), undefined, "Normal daylight has no lit windows");
});

test("by day the cars are dark silhouettes", () => {
  const traffic = planned(skylineInDaylight(), "city-traffic")!;
  assert.equal(parseInt(traffic.section, 16) % 2, 0, "Day cars use dark silhouettes");
});

test("a daytime thunderstorm lights the Skyline's windows, in the holiday's colours", () => {
  const storm = withWeather(skylineInDaylight(), { thunder: true });
  assert.equal(
    planned(storm, "windows")!.section,
    "1d",
    "A daytime storm lights windows by the hour's occupancy and holiday",
  );
});

test("House and Forest have no city, road, traffic or lit city windows", () => {
  const storm = withWeather(skylineInDaylight(), { thunder: true });
  for (const scene of ["house", "forest"] as const) {
    assert.ok(
      !planScene({ ...storm, scene }).layers.some((l) => l.id.startsWith("layer-city") || l.id === "layer-windows"),
      scene,
    );
  }
});

// --- Grove and Lakefront: grounds compiled from a recipe ---

// The axes a recipe scene's ground was rendered along, each sampled across its whole range.
const COVER = [0, 0.2, 0.45, 0.8, 1];
const PRECIPITATION = [
  { rain: false, snow: false, thunder: false, severe: false },
  { rain: true, snow: false, thunder: false, severe: false },
  { rain: false, snow: true, thunder: false, severe: false },
  { rain: true, snow: false, thunder: true, severe: false },
  { rain: false, snow: true, thunder: true, severe: true },
];
const SUN = [-18, -12, -8, -6, -4, -2, 0, 1, 2, 6, 10, 14, 30, 60, 90];
const MONTHS = [0, 3, 6, 9];
const WINDS = [
  { wind_kmh: 0, wind_dir: null },
  { wind_kmh: 12, wind_dir: 90 },
  { wind_kmh: 12, wind_dir: 270 },
  { wind_kmh: 40, wind_dir: null },
];
const SNOW_DEPTHS = [0, 0.02, 0.12, 0.4];

type Recipe = "grove" | "lakefront";

/**
 * A recipe scene at 45 degrees north at midday in the middle of `month` (0-11),
 * with these weather fields.
 */
function recipeInput(scene: Recipe, month: number, weather: Partial<SceneInput["weather"]>): SceneInput {
  const input = halloweenNight();
  input.scene = scene;
  input.latitude = 45;
  input.environment.timestamp = Date.UTC(2026, month, 15, 12);
  Object.assign(input.weather, weather);
  return input;
}

/**
 * The layer ids planned for a recipe scene in every combination of the sampled
 * axes, with the snow depth each was planned for. planScene throws when a layer
 * it picks was never packaged.
 */
function* recipePlans(): Generator<{ scene: Recipe; snow_depth_m: number; layers: string[] }> {
  for (const scene of ["grove", "lakefront"] as const) {
    for (const cloud_frac of COVER) {
      for (const precipitation of PRECIPITATION) {
        for (const sun of SUN) {
          for (const month of MONTHS) {
            for (const wind of WINDS) {
              for (const snow_depth_m of SNOW_DEPTHS) {
                const input = recipeInput(scene, month, { cloud_frac, ...precipitation, ...wind, snow_depth_m });
                input.environment.solarElevation = sun;
                yield { scene, snow_depth_m, layers: layerIds(input) };
              }
            }
          }
        }
      }
    }
  }
}

test("recipe scenes resolve a packaged ground for every style, light, season, wind and snow depth", () => {
  for (const { scene, layers } of recipePlans()) assert.ok(layers.includes("layer-" + scene), scene);
});

test("a recipe scene's settled-snow overlay is there from 1 cm of snow", () => {
  for (const { scene, snow_depth_m, layers } of recipePlans()) {
    assert.equal(layers.includes(`layer-${scene}-snow`), snow_depth_m >= 0.01, "snow overlay follows depth");
  }
});

test("recipe scenes use the shared sky", () => {
  for (const { scene, layers } of recipePlans()) assert.ok(layers.includes("layer-sky"), scene);
});

test("recipe scenes have no chimney", () => {
  for (const { scene, layers } of recipePlans()) assert.ok(!layers.includes("layer-chimney"), scene);
});

/** The ground a recipe scene picks on a summer-bright midday, as "path#section". */
function ground(scene: Recipe, month: number, wind_kmh: number, wind_dir: number | null, latitude = 45) {
  const input = recipeInput(scene, month, { wind_kmh, wind_dir });
  input.latitude = latitude;
  input.environment.solarElevation = 30;
  return ref(planned(input, scene));
}

test("Grove has a ground for each of the four seasons", () => {
  const seasons = [0, 3, 6, 9].map((month) => ground("grove", month, 0, null));
  assert.equal(new Set(seasons).size, 4, "winter, spring, summer and autumn are distinct");
});

test("Grove's seasons flip south of the equator", () => {
  assert.equal(
    ground("grove", 0, 0, null, -45),
    ground("grove", 6, 0, null),
    "January at 45 south is July at 45 north",
  );
});

test("Grove stays in leaf in the tropics", () => {
  assert.equal(ground("grove", 0, 0, null, 5), ground("grove", 6, 0, null), "January at 5 north is summer");
});

test("Grove sways to the side the wind blows, from a breeze up", () => {
  assert.equal(ground("grove", 6, 7, 90), ground("grove", 6, 0, null), "a light breeze does not rustle");
  assert.notEqual(ground("grove", 6, 12, 90), ground("grove", 6, 12, 270), "east and west winds sway opposite ways");
  assert.equal(ground("grove", 6, 12, null), ground("grove", 6, 12, 270), "an unknown direction sways one way");
});

test("Lakefront has the same ground in every season and wind", () => {
  assert.equal(ground("lakefront", 0, 0, null), ground("lakefront", 6, 40, 90));
});

// --- Lakefront's own details ---

test("a strong wind off the lake throws spray over the wall", () => {
  const storm = preset("STORM").weather;
  assert.ok(has(inputFor("STORM", "lakefront"), "spray"), "a gale off the lake breaks over the wall");
  assert.ok(!has(inputFor("STORM", "lakefront", { weather: { ...storm, wind_dir: 90 } }), "spray"), "not offshore");
  assert.ok(!has(inputFor("SUNNY DAY", "lakefront"), "spray") && !has(inputFor("STORM", "skyline"), "spray"));
});

test("the spray off the lake is harder in a gale", () => {
  assert.notEqual(
    layer(inputFor("STORM", "lakefront"), "spray"),
    layer(inputFor("STORM", "lakefront", { weather: { ...preset("STORM").weather, wind_kmh: 60 } }), "spray"),
  );
});

/** The moonlit lake, in fog. */
const foggyMoonlitLake = () =>
  inputFor("MOONLIT", "lakefront", { weather: { ...preset("MOONLIT").weather, fog: true } });

/**
 * The clear moonlit lake under a moon at `moonPhase` (0 to 28, full at 14),
 * with this much cloud, the moon at catalog arc step `step` of 0 to 6.
 */
function lakeUnderMoon(moonPhase: number, cloud_frac = 0, step = 3): SceneInput {
  const input = inputFor("MOONLIT", "lakefront", { weather: { ...preset("MOONLIT").weather, cloud_frac } });
  return withEnvironment(input, { moonPhase, lunar: { ...input.environment.lunar, arc: step / 6 } });
}

/** The glitter packaged for these steps: arc, source (the sun, then four moons), cloud, fog. */
const glitter = (...steps: number[]) => ref(packagedAsset("glitter", steps));

/** The glitter the plan lays on the lake. */
const laid = (input: SceneInput) => ref(planned(input, "glitter"));

test("the moon glitters on the lake", () => {
  assert.ok(has(inputFor("MOONLIT", "lakefront"), "glitter"));
});

test("in fog the moon glitters on the lake more softly", () => {
  assert.ok(has(foggyMoonlitLake(), "glitter"), "it still glitters");
  assert.notEqual(layer(inputFor("MOONLIT", "lakefront"), "glitter"), layer(foggyMoonlitLake(), "glitter"));
});

test("the sun glitters on the lake too, differently from the moon", () => {
  const moonlit = inputFor("MOONLIT", "lakefront");
  assert.ok(has(inputFor("SUNNY DAY", "lakefront"), "glitter"), "the sun glitters too");
  assert.notEqual(layer(inputFor("SUNNY DAY", "lakefront"), "glitter"), layer(moonlit, "glitter"));
});

test("there is no glitter away from the lake, or in a storm", () => {
  assert.ok(!has(inputFor("MOONLIT", "house"), "glitter") && !has(inputFor("STORM", "lakefront"), "glitter"));
});

test("the moon's glitter is as strong as its phase", () => {
  const paths = [3.5, 7, 10.5, 14].map((phase) => laid(lakeUnderMoon(phase)));
  assert.deepEqual(paths, [glitter(3, 1, 0, 0), glitter(3, 2, 0, 0), glitter(3, 3, 0, 0), glitter(3, 4, 0, 0)]);
  assert.equal(new Set(paths).size, 4, "a crescent, a quarter, a gibbous and a full moon each lay their own path");
  assert.equal(laid(lakeUnderMoon(24.5)), paths[0], "a waning crescent lays a waxing one's");
});

test("cloud in front of the moon dims its glitter", () => {
  const under = (cloud: number) => laid(lakeUnderMoon(14, cloud));
  assert.equal(under(0), under(0.2), "thin cloud takes nothing");
  assert.deepEqual(
    [under(0.2), under(0.45), under(0.8)],
    [glitter(3, 4, 0, 0), glitter(3, 4, 1, 0), glitter(3, 4, 2, 0)],
  );
  assert.equal(new Set([under(0.2), under(0.45), under(0.8)]).size, 3, "each cloud step has its own path");
});

test("the moon's glitter follows it across the lake, by its position", () => {
  const paths = [0, 1, 2, 3, 4, 5, 6].map((step) => laid(lakeUnderMoon(14, 0, step)));
  assert.deepEqual(
    paths,
    [0, 1, 2, 3, 4, 5, 6].map((step) => glitter(step, 4, 0, 0)),
  );
  assert.equal(new Set(paths).size, 7);
});

test("the sun's glitter is one path under any cloud that leaves the sun showing", () => {
  const sunny = preset("SUNNY DAY").weather;
  const under = (cloud_frac: number) => laid(inputFor("SUNNY DAY", "lakefront", { weather: { ...sunny, cloud_frac } }));
  assert.ok(under(0), "the sun glitters");
  assert.equal(under(0.45), under(0));
  assert.equal(under(0.8), under(0));
});

test("the lakefront wheel turns to a silhouette only with the moon behind it", () => {
  const behind = (step: number) => has(lakeUnderMoon(14, 0, step), "wheel");
  // The moon's disc covers the wheel at its third and fourth positions only.
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6].filter(behind), [2, 3]);
  assert.ok(!has(inputFor("SUNNY DAY", "lakefront"), "wheel"));
});

test("TV breaks expose warm windows for one continuous 10–20 minute stretch each evening hour", () => {
  const patterns = new Set<string>();
  for (let day = 1; day <= 7; day++) {
    for (const hour of [19, 20, 21, 22, 23, 0]) {
      const quiet: number[] = [];
      for (let minute = 0; minute < 60; minute++) {
        const input = sceneInput({ environment: { timestamp: Date.UTC(2026, 11, day, hour, minute) } });
        const window = windowShows(input);
        if (!window) quiet.push(minute);
        else assert.deepEqual(window, television(input), "every lit TV minute retains the original animation");
        assert.deepEqual(
          windowShows({ ...input, preview: true, seed: 85 }),
          window,
          "redraws and previews do not reroll the break",
        );
      }
      assert.ok(quiet.length >= 10 && quiet.length <= 20, `day ${day}, hour ${hour}: ${quiet.length} warm minutes`);
      assert.equal(quiet.at(-1)! - quiet[0] + 1, quiet.length, "a sustained pause, not flickering on and off");
      assert.ok(quiet[0] >= 10 && quiet.at(-1)! < 59, "the hour starts and ends with TV");
      patterns.add(quiet.join(","));
    }
  }
  assert.ok(patterns.size > 20, "break times vary across evenings and hours");
});

test("intermediate crowns use bare branches, then the original leafy and autumn grounds", () => {
  for (const scene of ["house", "forest", "grove"] as const) {
    const ground = scene === "house" ? "yard" : scene;
    const input = sceneInput({ scene });
    const bare = planned({ ...input, foliage: 0 }, ground);
    for (const foliage of [3, 4, 5] as const) {
      const sample = { ...input, foliage };
      if (scene === "grove" && foliage === 4) {
        assert.equal(
          planned(sample, "tree-growth"),
          undefined,
          "Grove preserves its original spring leaves and blossoms",
        );
        assert.notDeepEqual(planned(sample, ground), bare);
      } else {
        assert.deepEqual(planned(sample, ground), bare, `${scene} ${foliage}: visible twigs under the leaves`);
        const overlay = planned(sample, "tree-growth")!;
        assert.ok(overlay.path.startsWith("appmeta/details/t"));
        assert.equal(overlay.z, Z.groundProp);
        assert.ok(overlay.z < Z.light, "under the light, precipitation and the clock");
      }
    }
    for (const foliage of [0, 1, 2] as const) assert.equal(planned({ ...input, foliage }, "tree-growth"), undefined);
    for (const foliage of [1, 2] as const) assert.notDeepEqual(planned({ ...input, foliage }, ground), bare);
  }
  for (const scene of ["skyline", "lakefront"] as const) {
    assert.equal(planned(sceneInput({ scene, foliage: 3 }), "tree-growth"), undefined);
  }
});

test("growth layers select independent light, wind, snow, scene and stage variants", () => {
  const selections = new Set<string>();
  for (const scene of ["house", "forest", "grove"] as const) {
    for (const foliage of [3, 4, 5] as const) {
      if (scene === "grove" && foliage === 4) continue;
      for (const solarElevation of [-18, 0, 30]) {
        for (const [wind_kmh, wind_dir] of [
          [0, 0],
          [12, 90],
          [12, 270],
        ]) {
          for (const snow_depth_m of [0, 0.02, 0.12, 0.4]) {
            const overlay = planned(
              sceneInput({
                scene,
                foliage,
                weather: { wind_kmh, wind_dir, snow_depth_m },
                environment: { solarElevation },
              }),
              "tree-growth",
            )!;
            const selected = ref(overlay)!;
            assert.ok(
              !selections.has(selected),
              `${scene} ${foliage}: a distinct combination has its own native section`,
            );
            selections.add(selected);
          }
        }
      }
    }
  }
  assert.equal(selections.size, 288);
});

test("a bare tree stays bare in warm weather and over a forecast's midnight", () => {
  for (const scene of ["house", "forest", "grove"] as const) {
    for (const temp_c of [-5, 10, 25]) {
      const now = sceneInput({ scene, foliage: 0, dayMeanC: temp_c, weather: { temp_c } });
      assert.equal(planned(now, "tree-growth"), undefined);
      assert.equal(has(now, "leaves"), false);
      const future = withEnvironment({ ...now, preview: true }, { timestamp: now.environment.timestamp + 86400000 });
      assert.deepEqual(
        planned(now, scene === "house" ? "yard" : scene),
        planned(future, scene === "house" ? "yard" : scene),
      );
    }
  }
  assert.ok(has(sceneInput({ foliage: 5 }), "leaves"));
});
