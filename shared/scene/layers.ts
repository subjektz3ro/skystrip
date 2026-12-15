// SPDX-License-Identifier: GPL-2.0-or-later
// The kinds of layer a scene is built from, as catalog table names, and the
// order they stack in.
import type { Asset } from "./catalog.ts";

export interface SceneLayer extends Asset {
  id: string;
  z: number;
}

// Catalog table names. House art has its own tables; the other scenes share
// the sky, cloud and wind tables.
export const KIND = {
  houseSky: "b",
  sky: "sky",
  houseMoon: "u",
  forestMoon: "fu",
  skylineMoon: "cu",
  houseClouds: "h",
  clouds: "cloud",
  houseWind: "w",
  wind: "wind",
  flock: "k",
  roofLights: "r",
  yard: "f",
  pumpkin: "p",
  forest: "forest",
  campfire: "fire",
  bunny: "bunny",
  skyline: "city",
  snowfall: "s",
  rain: "a",
  fireflies: "v",
  orbit: "orbit",
  bird: "d",
  air: "o",
  fog: "g",
  meteor: "t",
  lightning: "lightning",
  fireworks: "fireworks",
  spray: "spray",
  wheel: "wheel",
  glitter: "glitter",
  rainbow: "rainbow",
  owl: "owl",
  snowman: "snowman",
  /** Decorations for the scenes whose own art has none: by scene, holiday, light and lying snow. */
  holiday: "holiday",
  aircraft: "aircraft",
  cloudDeck: "deck",
  /** Each fireworks burst's light on a scene, by scene. */
  glow: "glow",
  /** The lakefront's frozen lake, by light and whether snow lies on it. */
  ice: "ice",
} as const;

// Stacking order, back to front. The clock sits above every scene layer.
export const Z = {
  sky: 0,
  /** The night sky's own light (`light.ts`): above the sky, under the moon. */
  skyLight: 1,
  moon: 2,
  clouds: 3,
  /** A city's light on an overcast night's cloud base, above the clouds. */
  cityGlow: 4,
  wind: 5,
  flock: 6,
  // These play behind the ground too. They can overlap one another (a
  // flight during fireworks, birds under a rainbow); none hides another.
  lightning: 6,
  rainbow: 6,
  fireworks: 6,
  aircraft: 6,
  ground: 7,
  groundDetail: 8,
  groundProp: 9,
  road: 9,
  // The firmware sorts layers by depth with an unstable sort, so layers at the
  // same depth can draw in either order. Each light has a depth of its own,
  // above what it lights.
  /** Sun, sky or moon light (`light.ts`): over the scenery, under what moves
   * across it (traffic, the bunny, glitter), whose light it leaves out. */
  light: 10,
  /** The scene's own lamps, fire and windows, over the sun, sky or moon's light. */
  lamplight: 12,
  /** What gives its own light, kept as drawn: lit windows, the TV and the
   * bedtime lamp, the campfire. Over every light on the scene, so none of them
   * covers it, the fire's own light on the ground included. */
  ownLight: 13,
  /** A lightning strike's light on the scene, played with the strike. */
  flash: 14,
  traffic: 15,
  /** In front of the ground: lake spray, low cloud, and effects that light the water. */
  overGround: 15,
  precipitation: 16,
  /** Rain and snow shining in the lamps' light, in step with the rain or snow. */
  litPrecipitation: 17,
  fireflies: 18,
  orbit: 19,
  chimney: 19,
  bird: 20,
  leaves: 21,
  air: 22,
  fog: 23,
  /** Lamplight scattered by fog, above the fog itself. */
  fogGlow: 24,
  /** A low sun's shafts through the trees, lit in the fog. */
  sunRays: 25,
} as const;

export const METEOR_Z = 26;
export const CLOCK_Z = 27;

export type Add = (name: string, asset: Asset, z: number) => void;
