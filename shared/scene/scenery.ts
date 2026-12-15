// SPDX-License-Identifier: GPL-2.0-or-later
// What differs between scenes: each one's tables, its own ground layers and
// its details.
import { DETAIL_BANKS, packagedAsset, SECTIONS_PER_BANK, sectionName } from "./catalog.ts";
import type { Asset } from "./catalog.ts";
import cityDetails from "../data/skyline-roads.json" with { type: "json" };
import { YOUNG_LEAF } from "../model/foliage.ts";
import type { SceneName } from "../model/scene.ts";
import { KIND, Z } from "./layers.ts";
import type { Add } from "./layers.ts";
import { WIND, windSide, blowsLeft, ambientLight } from "./conditions.ts";
import type { Conditions } from "./conditions.ts";
import { holidayIndex } from "./calendar.ts";
import { fogDensity } from "./fog.ts";
import { lampsLit, moonStep, SUNNY_CLOUD } from "./light.ts";
import type { Moon } from "./moon.ts";

/** With the sun below this, in degrees, lamps and windows come on. */
const LAMPS_BELOW = 2;

/** Arc steps at which the moon's disc stands behind the lakefront's wheel. */
const MOON_BEHIND_WHEEL = [2, 3];

/** Wind off the lake from which waves break over the seawall. */
const SPRAY_KMH = 30;
/**
 * The settled snow, in metres, from which someone has built a snowman. The
 * ground is drawn covered from 3 cm, which is too little to roll one from.
 */
const SNOWMAN_FROM_M = 0.08;
/** Whether the House's yard has its snowman. */
const hasSnowman = (c: Conditions): boolean => c.weather.snow_depth_m >= SNOWMAN_FROM_M;
/** The rain step (0 light, 1 moderate, 2 heavy) from which rain puts the campfire out. */
const FIRE_OUT_RAIN_TIER = 2;

/**
 * Whether the Forest's campfire burns: from dusk, in any weather but heavy rain
 * or a thunderstorm. Falling snow and lighter rain do not put a fire out.
 */
function campfireBurns(c: Conditions): boolean {
  const { rain, rain_tier, thunder } = c.weather;
  return c.elevation < LAMPS_BELOW && !thunder && !(rain && Math.round(rain_tier) >= FIRE_OUT_RAIN_TIER);
}

function houseLayers(c: Conditions, add: Add): void {
  const { holiday, style, light, snow, window } = c;
  if (holiday) {
    // The holiday's bulbs, on the house and at Christmas in the yard's trees.
    // They are their own light: under the light layers the night dimmed every
    // bulb but the warm white ones.
    add("roof", packagedAsset(KIND.roofLights, [style, light, holidayIndex(holiday)]), Z.ownLight);
  }
  add(
    "yard",
    packagedAsset(KIND.yard, [style, light, c.growth === YOUNG_LEAF ? 0 : c.season, c.foliage, snow]),
    Z.groundDetail,
  );
  if (holiday === "halloween") add("pumpkin", packagedAsset(KIND.pumpkin, [style, light]), Z.groundProp);
  if (hasSnowman(c)) {
    add("snowman", packagedAsset(KIND.snowman, [ambientLight(c.solarElevation)]), Z.groundProp);
  }
  // A TV break shows the ground art's warm windows; the dim lamp is used
  // only after the evening ends. All three play their authored pixels as is.
  // Once the lamps are lit the TV plays inside its own light, one animation:
  // the bar runs each animation on its own clock, so a picture and its light
  // sent apart drift out of step.
  if ((window === 1 && !lampsLit(c)) || (window === 2 && c.elevation < LAMPS_BELOW)) {
    add("window", packagedAsset("window", [window]), Z.ownLight);
  }
}

/**
 * The forest table's sway step for each foliage step (still, light, swaying,
 * leaning left, leaning right). The forest art has no "light breeze" variant
 * and orders its leans differently: still, right, left, swaying.
 */
const FOREST_SWAY = [0, 0, 3, 1, 2];

function forestLayers(c: Conditions, add: Add): void {
  const wind = c.weather.wind_kmh;
  const sway = FOREST_SWAY[c.foliage];
  add(
    "forest",
    packagedAsset(KIND.forest, [c.style, c.light, c.growth === YOUNG_LEAF ? 0 : c.season, sway, c.snow]),
    Z.ground,
  );
  // The campfire burns from dusk, until heavy rain or a storm puts it out.
  if (campfireBurns(c)) {
    const strength = wind < WIND.steady ? 0 : wind < WIND.strong ? 1 : wind < WIND.gale ? 2 : 3;
    const lean = wind >= WIND.stir ? windSide(c.weather) + 1 : 1;
    add("campfire", packagedAsset(KIND.campfire, [strength, lean, c.seed]), Z.ownLight);
  }
  // The bunny hops over the light, as the traffic drives over it.
  if (c.dry) add("bunny", packagedAsset(KIND.bunny, [c.cloud, c.light, c.seed]), Z.traffic);
}

function skylineLayers(c: Conditions, add: Add): void {
  const { hour, elevation } = c;
  const night = elevation < 0;
  add("city", packagedAsset(KIND.skyline, [c.style, c.light, c.snow]), Z.groundDetail);
  // A plain road in the scene's lighting, with traffic as its own longer loop.
  const [, lights, snows] = cityDetails.dimensions;
  const road = cityDetails.road[(c.style * lights + c.light) * snows + c.snow];
  const roadBank = DETAIL_BANKS[cityDetails.roadBanks[Math.floor(road / SECTIONS_PER_BANK)]];
  add("city-road", { path: roadBank.path, section: sectionName(road % SECTIONS_PER_BANK) }, Z.road);

  const rushHour = (hour >= 7 && hour <= 9) || (hour >= 16 && hour <= 19);
  const density = hour < 5 || hour >= 23 ? 0 : rushHour ? 2 : 1;
  // On a wet night the road mirrors the lamps: their light reaches further, in a bank of its own.
  if (night && (c.weather.rain || c.weather.thunder)) {
    const wet = DETAIL_BANKS.cityTrafficWet;
    add("city-traffic", { path: wet.path, section: sectionName(density * 3 + c.seed) }, Z.traffic);
  } else {
    const traffic = (density * 3 + c.seed) * 2 + (night ? 1 : 0);
    add("city-traffic", { path: DETAIL_BANKS.cityTraffic.path, section: sectionName(traffic) }, Z.traffic);
  }

  if (night || c.weather.thunder) {
    add("windows", { path: DETAIL_BANKS.cityWindows.path, section: sectionName(cityWindows(c)) }, Z.ownLight);
  }
}

/** Which towers' windows are lit: a daytime storm, the evening, the small hours, or otherwise. */
function cityWindows(c: Conditions): number {
  const { hour } = c;
  let occupancy = 1;
  if (c.elevation >= 0) occupancy = 3;
  else if (hour >= 17 && hour <= 22) occupancy = 2;
  else if (hour >= 23 || hour < 5) occupancy = 0;
  return (occupancy * 3 + c.seed) * 3 + holidaySource(c);
}

/**
 * Ground layers for a scene the art pipeline compiled from a recipe: one
 * ground table indexed by style, light, season and wind, plus a settled-snow
 * overlay. `season` and `wind` map live conditions onto the states the recipe
 * was rendered for. A scene with a hot-day ground (`hot`) uses it in the heat:
 * the same ground, with its far shore shimmering.
 */
function recipeGround(name: string, season: (c: Conditions) => number, wind: (c: Conditions) => number, hot = false) {
  return (c: Conditions, add: Add): void => {
    const state = [c.style, c.light, season(c), wind(c)];
    const ground = hot && c.heat ? packagedAsset(name + "-heat", [c.style, c.light]) : packagedAsset(name, state);
    add(name, ground, Z.ground);
    if (c.snow) add(name + "-snow", packagedAsset(name + "-snow", [...state, c.snow - 1]), Z.groundDetail);
  };
}

/**
 * The lakefront's own layers, in front of the water: ice or spray, glitter
 * and the wheel against the moon.
 */
function lakefrontDetails(c: Conditions, moon: Moon, add: Add): void {
  const wind = c.weather.wind_kmh;
  if (c.frozen) {
    // A hard week ices the lake over, drifted once snow lies; no wave breaks.
    add("ice", packagedAsset(KIND.ice, [c.light, c.snow ? 1 : 0]), Z.groundDetail);
  } else if (wind >= SPRAY_KMH && !blowsLeft(c.weather)) {
    // A strong wind off the lake throws spray up the seawall.
    add("spray", packagedAsset(KIND.spray, [wind >= WIND.gale ? 1 : 0]), Z.overGround);
  }
  // The sun or moon lays a path of light on the water: sparkles in clear
  // air, a soft band through fog. The moon's is as strong as its light: the
  // art dims it by the moon's brightness step, the cloud, and how much of
  // the disc the skyline hides at that arc step.
  const step = moonStep(moon);
  if (c.sunVisible || step >= 0) {
    const arc = c.sunVisible ? c.skyArc : moon.arc;
    const variant = [arc, c.sunVisible ? 0 : 1 + step, SUNNY_CLOUD[c.cloud], fogDensity(c) > 0 ? 1 : 0];
    add("glitter", packagedAsset(KIND.glitter, variant), Z.overGround);
  }
  // With the moon behind it, the wheel shows as a dark ring instead of glowing.
  if (moon.visible && !moon.daytime && MOON_BEHIND_WHEEL.includes(moon.arc)) {
    add("wheel", packagedAsset(KIND.wheel, [0]), Z.overGround);
  }
}

/** How a scene's light layers are found: their kind prefix, the foliage states
 * they distinguish, and which of the scene's own light sources are showing. */
export interface SceneLight {
  prefix: string;
  seasons: number;
  source(c: Conditions): number;
  /** Whether a low sun in fog makes shafts between its trees. */
  rays?: boolean;
  /** The row of its lit rain and snow: which of its lights reach the falling drops, if any. */
  precipitation?(c: Conditions): number | undefined;
  /**
   * The snow state its sun, moon and lightning light is told by, where the
   * scene's art tells more apart than no snow (0) and snow lying (1).
   */
  snow?(c: Conditions): number;
}

/** A holiday's decorations are the only lights a scene has of its own. */
const holidaySource = (c: Conditions): number => (c.holiday ? 1 + holidayIndex(c.holiday) : 0);

/** Everything that differs between scenes. Adding a scene means adding an entry here. */
export interface SceneArt {
  /** Layer id of the backdrop; kept stable so a running player is reused. */
  backdrop: string;
  sky: string;
  /** Extra trailing lookup indices some sky tables take. */
  skyExtra: number[];
  moon: string;
  clouds: string;
  wind: string;
  /** The scene's light layers (`light.ts`). */
  light: SceneLight;
  /** Fireflies gather on warm summer nights. */
  fireflies: boolean;
  /** Falling autumn leaves, where they are a separate layer. */
  leaves: Asset | null;
  /** Fireflies are joined by a second, orbiting swarm. */
  orbit: boolean;
  chimney: boolean;
  /** Tall buildings: flights cross at night, and low cloud hides the tops. */
  city: boolean;
  /** Open water in view: fireworks and lightning play in front of it, in their own variants. */
  overWater: boolean;
  /** Its row in the fireworks light, for a scene whose fireworks play behind the ground. */
  glow?: number;
  /** The scene's own ground layers, between the sky and the weather effects. */
  ground(c: Conditions, add: Add): void;
  /** Row in the intermediate tree-growth details, when this scene has deciduous trees. */
  trees?: number;
  /** Its row in the shared holiday decorations, where the scene's own art has none. */
  decorations?: number;
  /** Further layers of the scene's own, in front of the ground. */
  details?(c: Conditions, moon: Moon, add: Add): void;
}

/** The sky, cloud and wind layers shared by every scene except House. */
const WORLD_SKY = {
  backdrop: "sky",
  sky: KIND.sky,
  skyExtra: [],
  clouds: KIND.clouds,
  wind: KIND.wind,
  leaves: null,
  orbit: false,
  chimney: false,
  city: false,
  overWater: false,
};

export const SCENE_ART: Record<SceneName, SceneArt> = {
  house: {
    backdrop: "house",
    sky: KIND.houseSky,
    skyExtra: [0],
    moon: KIND.houseMoon,
    clouds: KIND.houseClouds,
    wind: KIND.houseWind,
    // The window's light (TV break, television or small-hours lamp) and the holiday's.
    light: {
      prefix: "lh",
      seasons: 2,
      source: (c) => c.window * 3 + holidaySource(c),
      rays: true,
      // The window's light reaches the rain in front of the house.
      precipitation: (c) => c.window,
      // Snow with the snowman standing in it (1), or with none (2): light
      // solved with the snowman there would leave its shape on an empty yard.
      snow: (c) => (c.snow === 0 ? 0 : hasSnowman(c) ? 1 : 2),
    },
    fireflies: true,
    leaves: DETAIL_BANKS.houseLeaves,
    orbit: false,
    chimney: true,
    city: false,
    overWater: false,
    glow: 0,
    ground: houseLayers,
    trees: 0,
  },
  forest: {
    ...WORLD_SKY,
    moon: KIND.forestMoon,
    // The campfire burns from dusk until heavy rain or a storm puts it out;
    // the tent glows regardless.
    light: {
      prefix: "lf",
      seasons: 1,
      source: (c) => (campfireBurns(c) ? 1 : 0),
      rays: true,
      // Only the tent's glow is drawn on falling rain and snow: the art has no
      // layer for the fire's light on them.
      precipitation: () => 0,
    },
    fireflies: true,
    leaves: DETAIL_BANKS.forestLeaves,
    orbit: true,
    decorations: 0,
    glow: 1,
    ground: forestLayers,
    trees: 1,
  },
  skyline: {
    ...WORLD_SKY,
    moon: KIND.skylineMoon,
    light: { prefix: "lk", seasons: 1, source: cityWindows },
    fireflies: false,
    city: true,
    glow: 2,
    ground: skylineLayers,
  },
  grove: {
    ...WORLD_SKY,
    moon: KIND.forestMoon,
    fireflies: true,
    leaves: DETAIL_BANKS.groveLeaves,
    decorations: 1,
    light: {
      prefix: "lg",
      seasons: 2,
      source: holidaySource,
      rays: true,
      // Only holiday lights shine on the grove's rain and snow.
      precipitation: (c) => (holidaySource(c) ? holidaySource(c) : undefined),
    },
    glow: 3,
    trees: 2,
    // Rendered calm, and with a breeze from each side.
    ground: recipeGround(
      "grove",
      (c) => c.quarter,
      (c) => (c.weather.wind_kmh < WIND.breeze ? 0 : windSide(c.weather) < 0 ? 1 : 2),
    ),
  },
  lakefront: {
    ...WORLD_SKY,
    moon: KIND.forestMoon,
    fireflies: false,
    city: true,
    overWater: true,
    decorations: 2,
    light: {
      prefix: "lw",
      seasons: 1,
      source: holidaySource,
      // The trail lamps light the rain and snow along the shore.
      precipitation: () => 0,
    },
    details: lakefrontDetails,
    // Rendered for one season and one steady breeze.
    // Only distant things shimmer in the heat, and only here does the view
    // reach a far shore across open ground.
    ground: recipeGround(
      "lakefront",
      () => 0,
      () => 0,
      true,
    ),
  },
};
