// SPDX-License-Identifier: GPL-2.0-or-later
// The app's saved profile. Every write rewrites the bar's whole store to
// flash, so values stay small. The optional tree cache writes only when its
// stage, place or growing cycle changes.
import { storedPlace } from "../location/saved-place.ts";
import type { Place } from "../model/place.ts";
import { PREFERENCES_KEY, storedPreferences } from "../model/preferences.ts";
import type { Preferences } from "../model/preferences.ts";
import { storedScene } from "../scene/scenes.ts";
import type { SceneName } from "../model/scene.ts";
import type { FoliageStore } from "../weather/foliage-cache.ts";
import type { SnowStore } from "../weather/snow-cover.ts";

const PLACE_KEY = "location-v1";
const SCENE_KEY = "scene-v1";
const FOLIAGE_KEY = "foliage-v1";
const SNOW_KEY = "snow-v1";

export const foliageStore: FoliageStore = {
  load: () => readJson(FOLIAGE_KEY),
  save: (value) => localStorage.setItem(FOLIAGE_KEY, JSON.stringify(value)),
};

/** The lying snow, written only when it changes by a millimetre or more. */
export const snowStore: SnowStore = {
  load: () => readJson(SNOW_KEY),
  save: (value) => localStorage.setItem(SNOW_KEY, JSON.stringify(value)),
};

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function readJson(key: string): unknown {
  try {
    return JSON.parse(read(key) || "null");
  } catch {
    return null;
  }
}

interface Profile {
  place: Place | null;
  scene: SceneName;
  preferences: Preferences;
  /** False until the user has saved preferences at least once. */
  preferencesStored: boolean;
}

/** Missing or corrupt values fall back to defaults; nothing is rewritten. */
export function loadProfile(): Profile {
  return {
    place: storedPlace(readJson(PLACE_KEY)),
    scene: storedScene(read(SCENE_KEY)),
    preferences: storedPreferences(readJson(PREFERENCES_KEY)),
    preferencesStored: read(PREFERENCES_KEY) !== null,
  };
}

// These throw when the firmware cannot write; callers keep the unsaved state
// on screen so the user can retry.
export function savePlace(place: Place): void {
  localStorage.setItem(PLACE_KEY, JSON.stringify(place));
}

export function savePreferences(preferences: Preferences): void {
  localStorage.setItem(PREFERENCES_KEY, JSON.stringify(preferences));
}

export function saveScene(scene: SceneName): void {
  localStorage.setItem(SCENE_KEY, scene);
}

export function clearProfile(): void {
  localStorage.clear();
}
