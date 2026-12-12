// SPDX-License-Identifier: GPL-2.0-or-later
// One-off effects played over a scene: a shooting star, lightning or an owl.
import type { SceneInput } from "../model/scene.ts";
import { KIND, Z, METEOR_Z } from "./layers.ts";
import { DARK_BELOW, DUSK_ENDS, conditions } from "./conditions.ts";
import { SCENE_ART } from "./scenery.ts";
import { lightningLight } from "./light.ts";
import type { Asset } from "./catalog.ts";

/** A short animation played once over the scene, such as a shooting star. */
export interface SceneEffect {
  kind: string;
  /** Lease length for an effect longer than the usual two seconds. */
  seconds?: number;
  /** Native animation opacity, in percent; omitted for full brightness. */
  opacity?: number;
  eligible(input: SceneInput): boolean;
  /**
   * How this scene plays it: under which element id, which variants, and at
   * which layer. A different layer needs a different id, because the
   * firmware does not restack an element it already has.
   */
  stage(input: SceneInput): { id: string; variants: number[]; z: number };
  /** The light the effect throws on the scene, played with it, if any. */
  light?(input: SceneInput, variant: number): { asset: Asset } | undefined;
}

/** The layer id and depth of an effect's light on the scene. */
export const EFFECT_LIGHT = { id: "layer-lightning-light", z: Z.flash };

/** Lightning strikes whenever there is thunder, in a forecast preview too. */
function lightningEligible(input: SceneInput): boolean {
  return input.weather.thunder;
}

/** A shooting star needs at least half the sky clear. */
const METEOR_MAX_CLOUD = 0.5;

/** A shooting star needs a dark, mostly clear, dry sky, and never appears in a forecast. */
export function meteorEligible(input: SceneInput): boolean {
  if (input.preview) return false;
  const weather = input.weather;
  const clear = weather.cloud_frac < METEOR_MAX_CLOUD && !(weather.rain || weather.snow || weather.thunder);
  return input.environment.solarElevation < DUSK_ENDS && clear;
}

export const METEOR: SceneEffect = {
  kind: KIND.meteor,
  eligible: meteorEligible,
  stage: () => ({ id: "layer-meteor", variants: [0, 1, 2, 3], z: METEOR_Z }),
};

export const LIGHTNING: SceneEffect = {
  kind: KIND.lightning,
  eligible: lightningEligible,
  // Most strikes play behind the ground, which they silhouette. Over water
  // they play in front, in variants that light the water as well.
  stage: (input) =>
    SCENE_ART[input.scene].overWater
      ? { id: "layer-lightning-water", variants: [6, 7], z: Z.overGround }
      : { id: "layer-lightning", variants: [0, 1, 2, 3, 4, 5], z: Z.lightning },
  light: (input, variant) => lightningLight(conditions(input), SCENE_ART[input.scene], variant),
};

/** A brief, dim glimpse in the live forest, never a permanent pair of eyes. */
export const OWL: SceneEffect = {
  kind: KIND.owl,
  // The packaged section is 80 frames at 10 fps: one blink sequence, then gone.
  seconds: 8,
  opacity: 40,
  eligible: (input) =>
    input.scene === "forest" &&
    !input.preview &&
    input.environment.solarElevation < DARK_BELOW &&
    !(input.weather.rain || input.weather.snow || input.weather.thunder),
  stage: () => ({ id: "layer-owl", variants: [0], z: Z.groundProp }),
};
