// SPDX-License-Identifier: GPL-2.0-or-later
// The light on a scene, as transparent layers rendered ahead of time by the
// lighting pack (docs/DESIGN.md, "Light"): the sun, the sky or the moon; the
// scene's own lamps, fire and windows; their glow in fog; and the city's light
// on an overcast night's cloud base. Each kind is a block in the catalog,
// named "l" + the scene's letter + the kind's letter.
import { packagedAsset, nearest } from "./catalog.ts";
import spec from "../data/catalog-spec.json" with { type: "json" };
import { Z } from "./layers.ts";
import type { Add } from "./layers.ts";
import { WINTER } from "./conditions.ts";
import type { Conditions } from "./conditions.ts";
import type { Asset } from "./catalog.ts";
import { fogDensity } from "./fog.ts";
import type { Moon } from "./moon.ts";
import type { SceneArt } from "./scenery.ts";

/** The sun's lowest catalog step above the horizon. */
const FIRST_SUN_STEP = 7;
/** Catalog steps at or below which it is night: the sun 12 or more degrees down. */
const NIGHT_STEP = 1;
/** Sun from which a scene's lamps show: 4 degrees below the horizon. */
const LAMPS_FROM = -4;
/** Light steps by cloud step, under a sun or moon that shows: clear and thin cloud share one. */
export const SUNNY_CLOUD = [0, 0, 1, 2];
const DARK_CLOUD = [0, 0, 1, 2, 3];
/** Moon brightness step by the art's phase: crescent, quarter, gibbous, full. */
const MOON_STEP: Record<number, number> = { 1: 0, 2: 1, 3: 2, 4: 3, 5: 2, 6: 1, 7: 0, 8: 1, 10: 1 };
/** Ambient light for lamps at 4, 6 and 8 degrees down; nights start at 3. */
const TWILIGHT_STEP: Record<number, number> = { [-4]: 0, [-6]: 1, [-8]: 2 };
const DARKEST_NIGHT = 3;
const BRIGHTEST_NIGHT = 6;
/** The sun heights sun rays are drawn for; above the highest, a low sun's shafts are gone. */
const RAY_SUNS = [1, 2, 6, 10];
const RAYS_UP_TO = 10;
/** Rain patterns (3 tiers by 3 drives) come first in the lit-precipitation rows, then snow. */
export const RAIN_PATTERNS = 9;
/** Lightning strikes by variant: bright 0, dim 1; over the lake, 6 bright and 7 dim. */
const STRIKE = [0, 0, 1, 0, 0, 1, 0, 1];

/** Whether the scene's lamps, fire and windows are lit: from 4 degrees below the horizon. */
export function lampsLit(c: Conditions): boolean {
  return c.elevation <= LAMPS_FROM;
}

/** The moon's brightness step, or -1 when it lights nothing. */
export function moonStep(moon: Moon): number {
  if (!moon.visible || moon.daytime || !moon.casting) return -1;
  return MOON_STEP[moon.lightPhase] ?? -1;
}

/** Bare trees in winter, where a scene's light tells leafy from bare. */
function season(c: Conditions, art: SceneArt): number {
  return art.light.seasons > 1 && c.season === WINTER ? 1 : 0;
}

/** How much light is already there for a scene's lamps to show against. */
function ambient(c: Conditions, moon: Moon, art: SceneArt): number {
  if (c.light > NIGHT_STEP) return TWILIGHT_STEP[c.elevation];
  const step = moonStep(moon);
  if (art.city) return c.cloud === spec.clouds.length - 1 || step >= 2 ? BRIGHTEST_NIGHT : BRIGHTEST_NIGHT - 1;
  return DARKEST_NIGHT + Math.max(step, 0);
}

/** 0 dry, 1 wet with rain, 2 for the Lakefront's frozen lake. */
function wet(c: Conditions, art: SceneArt): number {
  if (c.weather.rain || c.weather.thunder) return 1;
  return art.overWater && c.frozen ? 2 : 0;
}

/**
 * The snow state the sun's, the moon's and a lightning strike's light is told
 * by: none or lying, or what more the scene's own art tells apart.
 */
function snowState(c: Conditions, art: SceneArt): number {
  return art.light.snow ? art.light.snow(c) : c.snow > 0 ? 1 : 0;
}

/** The sun, sky or moon's light, then the scene's own lamps, fire and windows. */
export function addLight(c: Conditions, moon: Moon, art: SceneArt, add: Add): void {
  const kind = art.light.prefix;
  const snowy = c.snow > 0 ? 1 : 0;
  const lying = snowState(c, art);
  const leaf = season(c, art);
  if (c.sunVisible) {
    add(
      "light",
      packagedAsset(kind + "d", [c.skyArc, c.light - FIRST_SUN_STEP, SUNNY_CLOUD[c.cloud], lying, leaf]),
      Z.light,
    );
  } else if (c.elevation > 0) {
    add("light", packagedAsset(kind + "o", [snowy, leaf]), Z.light);
  } else if (c.light > NIGHT_STEP) {
    add("light", packagedAsset(kind + "t", [leaf]), Z.light);
  } else if (moonStep(moon) >= 0) {
    add("light", packagedAsset(kind + "n", [moon.arc, moonStep(moon), SUNNY_CLOUD[c.cloud], lying, leaf]), Z.light);
  } else {
    add("light", packagedAsset(kind + "m", [DARK_CLOUD[c.cloud], lying, leaf]), Z.light);
  }
  if (lampsLit(c)) {
    add(
      "lamplight",
      packagedAsset(kind + "e", [art.light.source(c), ambient(c, moon, art), snowy, wet(c, art)]),
      Z.lamplight,
    );
  }
}

/** Fog and haze scatter the lamplight into a glow, above the fog itself. */
export function addFogGlow(c: Conditions, art: SceneArt, add: Add): void {
  const fog = fogDensity(c);
  if (fog <= 0 || c.elevation > LAMPS_FROM) return;
  const night = c.light <= NIGHT_STEP ? 1 : 0;
  add(
    "fog-glow",
    packagedAsset(art.light.prefix + "z", [art.light.source(c), nearest(spec.fogDensities, fog), night]),
    Z.fogGlow,
  );
}

/** A low sun in fog lights shafts where it passes between the trees, above the fog. */
export function addSunRays(c: Conditions, art: SceneArt, add: Add): void {
  const fog = fogDensity(c);
  if (!art.light.rays || fog <= 0 || !c.sunVisible || c.elevation > RAYS_UP_TO) return;
  const args = [c.skyArc, nearest(RAY_SUNS, c.elevation), nearest(spec.fogDensities, fog), season(c, art)];
  add("sun-rays", packagedAsset(art.light.prefix + "y", args), Z.sunRays);
}

/**
 * Rain or snow shining where the scene's lights reach it, once the lamps are on:
 * `pattern` is the shared rain or snow pattern's row, so its drops are the ones lit.
 */
export function addLitPrecipitation(c: Conditions, art: SceneArt, pattern: number, add: Add): void {
  const source = art.light.precipitation?.(c);
  if (source === undefined || c.elevation > LAMPS_FROM) return;
  const args = [source, c.light > NIGHT_STEP ? 0 : 1, pattern];
  add("lit-precipitation", packagedAsset(art.light.prefix + "r", args), Z.litPrecipitation);
}

/** A lightning strike's light on the scene, at dusk or at night; by day it barely shows. */
export function lightningLight(c: Conditions, art: SceneArt, variant: number): { asset: Asset } | undefined {
  if (c.elevation > 0) return undefined;
  const args = [STRIKE[variant], c.light > NIGHT_STEP ? 0 : 1, snowState(c, art)];
  return { asset: packagedAsset(art.light.prefix + "b", args) };
}

/** The night sky's own light, under the moon: brighter under a fuller moon, darker without one. */
export function addSkyLight(c: Conditions, moon: Moon, art: SceneArt, add: Add): void {
  if (c.light > NIGHT_STEP) return;
  add(
    "sky-light",
    packagedAsset(art.light.prefix + "s", [moonStep(moon) + 1, DARK_CLOUD[c.cloud], c.light]),
    Z.skyLight,
  );
}

/** A city lights the base of an overcast night's cloud from below. */
export function addCityGlow(c: Conditions, art: SceneArt, add: Add): void {
  if (!art.city || c.light > NIGHT_STEP || c.cloud !== spec.clouds.length - 1) return;
  add("city-glow", packagedAsset("lcg", [art.overWater ? 1 : 0, c.snow > 0 ? 1 : 0]), Z.cityGlow);
}
