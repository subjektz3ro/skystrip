// SPDX-License-Identifier: GPL-2.0-or-later
// Display choices, saved only after explicit confirmation.
import choices from "../data/display-options.json" with { type: "json" };
import type { ClockFormat, SceneSettings, Units } from "./scene.ts";

export type PreferenceKey = "units" | "ink" | "christmas" | "halloween" | "clock";
type Ink = keyof typeof choices.inks;

/** `clock` is present only when it is "24"; an absent value means 12-hour. */
export interface Preferences {
  units: Units;
  ink: Ink;
  /** Which days each holiday's decorations show, as a key of the options table. */
  christmas: string;
  halloween: string;
  clock?: "24";
}

export const PREFERENCES_KEY = "display-v1";
export const RECOMMENDED_INK: Ink = "orange";
export const DEFAULT_PREFERENCES: Preferences = {
  units: "f",
  ink: RECOMMENDED_INK,
  christmas: "dec24-26",
  halloween: "oct28-nov2",
};

const OPTIONS: Record<PreferenceKey, string[]> = {
  units: ["f", "c"],
  ink: Object.keys(choices.inks),
  christmas: choices.christmas,
  halloween: choices.halloween,
  clock: ["12", "24"],
};
const KEYS = Object.keys(OPTIONS) as PreferenceKey[];

export function preferenceOptions(key: PreferenceKey): string[] {
  return OPTIONS[key];
}

/** The chosen option for `key`; an unset clock is 12-hour. */
export function preferenceValue(value: Preferences, key: PreferenceKey): string {
  return key === "clock" ? clockFormat(value) : value[key];
}

function clockFormat(value: Preferences): ClockFormat {
  return value.clock ?? "12";
}

/**
 * A copy with `key` set to `option`, or an unchanged copy when that is not
 * one of the key's options. The result is always in its one stored form, so
 * a 12-hour clock is absent rather than "12".
 */
export function withPreference(value: Preferences, key: PreferenceKey, option: unknown): Preferences {
  if (typeof option !== "string" || !OPTIONS[key].includes(option)) return { ...value };
  if (key !== "clock") return { ...value, [key]: option };
  const next = { ...value };
  if (option === "24") next.clock = "24";
  else delete next.clock;
  return next;
}

export function samePreferences(a: Preferences, b: Preferences): boolean {
  return KEYS.every((key) => preferenceValue(a, key) === preferenceValue(b, key));
}

/** Saved choices, with each invalid or missing field replaced by its default. */
export function storedPreferences(value: unknown): Preferences {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { ...DEFAULT_PREFERENCES };
  const saved = value as Record<string, unknown>;
  return KEYS.reduce((result, key) => withPreference(result, key, saved[key]), DEFAULT_PREFERENCES);
}

export function sceneSettings(value: Preferences): SceneSettings {
  return {
    units: value.units,
    clockInk: choices.inks[value.ink],
    clockFormat: clockFormat(value),
    christmasWindow: value.christmas,
    halloweenWindow: value.halloween,
  };
}
export const DEFAULT_SCENE_SETTINGS = sceneSettings(DEFAULT_PREFERENCES);
