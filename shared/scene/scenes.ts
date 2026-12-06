// SPDX-License-Identifier: GPL-2.0-or-later
// The scenes, in the order Start cycles through them.
import type { SceneName } from "../model/scene.ts";

export const SCENES: SceneName[] = ["house", "forest", "skyline", "grove", "lakefront"];
export const DEFAULT_SCENE: SceneName = "house";
export const SCENE_LABELS: Record<SceneName, string> = {
  house: "House",
  forest: "Forest",
  skyline: "Skyline",
  grove: "Grove",
  lakefront: "Lakefront",
};

export function storedScene(value: string | null): SceneName {
  return SCENES.includes(value as SceneName) ? (value as SceneName) : DEFAULT_SCENE;
}

export function nextScene(scene: SceneName): SceneName {
  return SCENES[(SCENES.indexOf(scene) + 1) % SCENES.length];
}
