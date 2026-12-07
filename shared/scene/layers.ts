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
  /** Decorations for the scenes whose own art has none: by scene, holiday and light. */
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
  moon: 1,
  clouds: 2,
  wind: 3,
  flock: 4,
  // These play behind the ground too. They can overlap one another (a
  // flight during fireworks, birds under a rainbow); none hides another.
  lightning: 4,
  rainbow: 4,
  fireworks: 4,
  aircraft: 4,
  ground: 5,
  groundDetail: 6,
  groundProp: 7,
  road: 7,
  windows: 7,
  /** Sun, sky or moon light, then the scene's own lamps (`light.ts`): over the scenery,
   * under what moves across it (traffic, the bunny, glitter), whose light it leaves out. */
  light: 7,
  traffic: 8,
  /** In front of the ground: lake spray, low cloud, and effects that light the water. */
  overGround: 8,
  precipitation: 9,
  fireflies: 10,
  orbit: 11,
  chimney: 11,
  bird: 12,
  leaves: 13,
  air: 14,
  fog: 15,
} as const;

export const METEOR_Z = 16;
export const CLOCK_Z = 17;

export type Add = (name: string, asset: Asset, z: number) => void;
