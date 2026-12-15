// SPDX-License-Identifier: GPL-2.0-or-later
// Chooses the animation layers for a scene from the weather, the positions of
// the sun and moon, the season and the calendar. Nothing is drawn here: each
// layer names a packaged animation that the firmware plays on its own.
import { DETAIL_BANKS, packagedAsset, nearest, sectionName } from "./catalog.ts";
import spec from "../data/catalog-spec.json" with { type: "json" };
import { BUDS, YOUNG_LEAF, THIN_LEAF } from "../model/foliage.ts";
import { CLOUD_COVER } from "../model/scene.ts";
import type { SceneInput } from "../model/scene.ts";
import { KIND, Z } from "./layers.ts";
import type { SceneLayer, Add } from "./layers.ts";
import {
  WIND,
  DARK_BELOW,
  DUSK_ENDS,
  LOW_SUN_BELOW,
  AUTUMN,
  OVERCAST,
  windSide,
  blowsLeft,
  ambientLight,
  assertFinite,
  conditions,
  onSeed,
  isSummer,
  isWinter,
  NIGHT_SKY_BELOW,
} from "./conditions.ts";
import type { Conditions, Season } from "./conditions.ts";
import { holidayIndex } from "./calendar.ts";
import type { Holiday } from "./calendar.ts";
import { fogDensity } from "./fog.ts";
import { moonOnSun, moonState, NEW_MOON } from "./moon.ts";
import type { Moon } from "./moon.ts";
import { SCENE_ART } from "./scenery.ts";
import {
  RAIN_PATTERNS,
  addCityGlow,
  addFogGlow,
  addLight,
  addLitPrecipitation,
  addSkyLight,
  addSunRays,
} from "./light.ts";
import type { SceneArt } from "./scenery.ts";

interface ScenePlan {
  layers: SceneLayer[];
  season: Season;
  holiday: Holiday | null;
}

/** Smoke variants per direction: calm plus the three wind steps. */
const CHIMNEY_STRENGTHS = 4;

/** A rainbow needs the sun no higher than this, in degrees. */
const RAINBOW_SUN_BELOW = 30;

/** Cloud cover, as a fraction of the sky, from which low cloud can sit on the tall buildings. */
const LOW_CLOUD_COVER = 0.95;
/** Without fog, low cloud also needs at least this relative humidity, in percent. */
const LOW_CLOUD_HUMIDITY = 90;

/** Fireflies come out on nights warmer than this. */
const FIREFLIES_ABOVE_C = 15;
/** Chimneys smoke on days colder than this. */
const SMOKE_BELOW_C = 5;

/** The morning bird flies until the sun is this high, in degrees. */
const MORNING_ENDS = 10;

/** Wind speed from which snowfall becomes a denser, flatter blizzard. */
const BLIZZARD_KMH = 45;
const OBSCURATIONS = ["haze", "smoke", "dust", "ash"];

/** What every planning step works from. */
interface Planning {
  input: SceneInput;
  art: SceneArt;
  c: Conditions;
  moon: Moon;
  add: Add;
}

/** The backdrop, then what crosses it: the moon, clouds and wind streaks. */
function skyLayers({ art, c, moon, add }: Planning): void {
  const sunArc = c.sunVisible ? c.skyArc : 0;
  add(art.backdrop, packagedAsset(art.sky, [c.style, c.light, sunArc, ...art.skyExtra]), Z.sky);
  addSkyLight(c, moon, art, add);
  // A new moon has no daytime disc, and no moon is drawn on top of the sun:
  // only an eclipse brings the two together in the sky.
  const onSun = c.sunVisible && moonOnSun(moon.arc, c.skyArc);
  if (moon.visible && !(moon.daytime && moon.phase === NEW_MOON) && !onSun) {
    add("moon", packagedAsset(art.moon, [moon.arc, moon.phase, moon.daytime ? 1 : 0]), Z.moon);
  }
  if (spec.clouds[c.cloud] > CLOUD_COVER.some || c.weather.thunder) {
    add("clouds", packagedAsset(art.clouds, [c.style, c.light, c.skyArc]), Z.clouds);
  }
  addCityGlow(c, art, add);
  if (c.wisp) add("wind", packagedAsset(art.wind, [c.wisp, blowsLeft(c.weather) ? 1 : 0]), Z.wind);
}

/** Occasional things in the sky, behind the ground: birds, a rainbow, fireworks, a flight. */
function skyEvents({ input, art, c, add }: Planning): void {
  // A few birds heading home around sunset, on some seeds: more often in
  // spring and autumn, seldom in summer, never in winter or bad weather.
  const sunset = c.elevation > DUSK_ENDS && c.elevation < LOW_SUN_BELOW && c.hour >= 16;
  const evenings = isSummer(c) ? 1 : 2;
  if (sunset && c.dry && !isWinter(c) && onSeed(c.rawSeed, 5) < evenings) {
    add("flock", packagedAsset(KIND.flock, [c.style, c.light]), Z.flock);
  }
  // A rainbow stands opposite a low sun for a few minutes after rain.
  if (input.afterRain && c.dry && c.sunVisible && c.elevation <= RAINBOW_SUN_BELOW) {
    add("rainbow", packagedAsset(KIND.rainbow, [0]), Z.rainbow);
  }
  const clear = c.dry && spec.clouds[c.cloud] < OVERCAST && !c.weather.fog;
  // Fireworks burst behind the horizon; over water they play in front, and
  // light it. They need only the sun to have set: a midsummer national day
  // in the far north never gets darker than twilight.
  if (c.fireworks && clear && c.elevation < 0) {
    if (art.overWater) add("fireworks-water", packagedAsset(KIND.fireworks, [1]), Z.overGround);
    else add("fireworks", packagedAsset(KIND.fireworks, [0]), Z.fireworks);
    // Each burst's colour falls on what faces the sky, in step with the show.
    if (art.glow !== undefined) {
      add("fireworks-glow", packagedAsset(KIND.glow, [art.glow, c.snow > 0 ? 1 : 0]), Z.overGround);
    }
  }
  // Over a city, on some nights, a flight crosses on its way in.
  if (art.city && clear && c.elevation < DARK_BELOW && onSeed(c.rawSeed, 3) === 0) {
    add("aircraft", packagedAsset(KIND.aircraft, [onSeed(c.rawSeed / 3, 2)]), Z.aircraft);
  }
}

/**
 * The scene's own ground and details, then what lies on them: decorations, low
 * cloud, and the light.
 */
function groundLayers({ art, c, moon, add }: Planning): void {
  art.ground(c, add);
  if (
    art.trees !== undefined &&
    c.growth !== undefined &&
    c.growth >= BUDS &&
    !(art.trees === 2 && c.growth === YOUNG_LEAF)
  ) {
    // Grove's spring crown already has young leaves and blossoms.
    const wind = c.weather.wind_kmh < WIND.breeze ? 0 : windSide(c.weather) < 0 ? 1 : 2;
    const slot = (((art.trees * 3 + c.growth - BUDS) * 3 + ambientLight(c.solarElevation)) * 3 + wind) * 4 + c.snow;
    const bank = DETAIL_BANKS["tree" + Math.floor(slot / 64)];
    add("tree-growth", { path: bank.path, section: sectionName(slot % 64) }, Z.groundProp);
  }
  art.details?.(c, moon, add);
  if (c.holiday && art.decorations !== undefined) {
    // A decorated fir carries snow on its boughs once snow lies, as the scene's own trees do.
    const variant = [art.decorations, holidayIndex(c.holiday), ambientLight(c.solarElevation), c.snow > 0 ? 1 : 0];
    add("holiday", packagedAsset(KIND.holiday, variant), Z.groundProp);
  }
  // Low cloud swallows the tops of tall buildings.
  const { cloud_frac, fog, humidity } = c.weather;
  if (art.city && cloud_frac >= LOW_CLOUD_COVER && (fog || humidity >= LOW_CLOUD_HUMIDITY)) {
    add("cloud-deck", packagedAsset(KIND.cloudDeck, [c.light]), Z.overGround);
  }
  addLight(c, moon, art, add);
}

/** Falling snow or rain, carried by the wind. */
function precipitation({ art, c, add }: Planning): void {
  const { weather } = c;
  const strong = weather.wind_kmh >= WIND.strong;
  if (weather.snow) {
    // Drive 0 drifts down; 1-2 are driven right and left, 3-4 a blizzard.
    const force = weather.wind_kmh >= BLIZZARD_KMH ? 2 : strong ? 1 : 0;
    const drive = force ? force * 2 - (blowsLeft(weather) ? 0 : 1) : 0;
    add("snow", packagedAsset(KIND.snowfall, [c.seed, drive]), Z.precipitation);
    addLitPrecipitation(c, art, RAIN_PATTERNS + c.seed * 5 + drive, add);
  } else if (weather.rain || weather.thunder) {
    const tier = Math.max(weather.thunder ? 1 : 0, Math.min(2, Math.max(0, Math.round(weather.rain_tier))));
    // Driven rain slants the way the wind carries it: 1 to the right, 2 to the left.
    const driven = strong ? (blowsLeft(weather) ? 2 : 1) : 0;
    add("rain", packagedAsset(KIND.rain, [c.style, c.light, tier, driven]), Z.precipitation);
    addLitPrecipitation(c, art, tier * 3 + driven, add);
  }
}

/** Small living details in front of the weather: fireflies, smoke, a bird, leaves. */
function lifeLayers({ art, c, add }: Planning): void {
  const { weather } = c;
  if (art.fireflies && isSummer(c) && c.elevation < DARK_BELOW && weather.temp_c > FIREFLIES_ABOVE_C && c.dry) {
    add("fireflies", packagedAsset(KIND.fireflies, [c.seed]), Z.fireflies);
    if (art.orbit) add("orbit", packagedAsset(KIND.orbit, [c.seed]), Z.orbit);
  }
  if (art.chimney) {
    // The chimney is always there; smoke rises only when it is cold, bent by the wind.
    // Sections per light: the idle stack, four strengths blown right, four blown left.
    let smoke = 0;
    if (weather.temp_c < SMOKE_BELOW_C) smoke = 1 + c.wisp + (blowsLeft(weather) ? CHIMNEY_STRENGTHS : 0);
    const section = sectionName(ambientLight(c.solarElevation) * (1 + 2 * CHIMNEY_STRENGTHS) + smoke);
    add("chimney", { path: DETAIL_BANKS.chimney.path, section }, Z.chimney);
  }
  // A morning bird, on some seeds.
  const morning = c.elevation > NIGHT_SKY_BELOW && c.elevation < MORNING_ENDS && c.hour < 12;
  if (morning && c.dry && onSeed(c.rawSeed, 7) < 2) {
    add("bird", packagedAsset(KIND.bird, [onSeed(c.rawSeed, 2)]), Z.bird);
  }
  if (art.leaves && (c.season === AUTUMN || c.growth === THIN_LEAF) && weather.wind_kmh >= WIND.stir && !weather.snow) {
    // Falling leaves take their colour from the sun, so they change at dusk
    // even between weather polls.
    const direction = windSide(weather) + 1;
    const gusty = weather.wind_kmh >= WIND.strong ? 1 : 0;
    const slot = ((c.seed * 3 + ambientLight(c.solarElevation)) * 3 + direction) * 2 + gusty;
    add("leaves", { path: art.leaves.path, section: sectionName(slot) }, Z.leaves);
  }
}

/** What hangs in the air over everything: haze, smoke, dust or ash, and fog. */
function airLayers({ c, art, add }: Planning): void {
  if (c.weather.obscuration) {
    const kind = OBSCURATIONS.indexOf(c.weather.obscuration);
    if (kind < 0) throw new Error("Unknown air condition");
    add("air", packagedAsset(KIND.air, [c.light, kind]), Z.air);
  }
  const fog = fogDensity(c);
  if (fog > 0) add("fog", packagedAsset(KIND.fog, [c.light, nearest(spec.fogDensities, fog)]), Z.fog);
  addFogGlow(c, art, add);
  addSunRays(c, art, add);
}

/** The layers that make up a scene, back to front. */
export function planScene(input: SceneInput): ScenePlan {
  const art = SCENE_ART[input.scene];
  if (!art) throw new Error("Scene is not packaged");
  assertFinite(input);
  const layers: SceneLayer[] = [];
  const planning: Planning = {
    input,
    art,
    c: conditions(input),
    moon: moonState(input),
    add: (name, asset, z) => {
      layers.push({ id: "layer-" + name, ...asset, z });
    },
  };
  for (const step of [skyLayers, skyEvents, groundLayers, precipitation, lifeLayers, airLayers]) step(planning);
  return { layers, season: planning.c.season, holiday: planning.c.holiday };
}
