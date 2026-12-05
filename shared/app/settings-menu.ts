// SPDX-License-Identifier: GPL-2.0-or-later
// The Settings menu and the first-run wizard: what each row edits or opens.
import { mod } from "../util/math.ts";
import { preferenceOptions, preferenceValue, withPreference } from "../model/preferences.ts";
import type { PreferenceKey, Preferences } from "../model/preferences.ts";

type SettingsAction = "holidays" | "location" | "about" | "demo" | "tutorial" | "reset";
export type SettingsPage = "holidays" | undefined;

/** A settings row either edits one preference or opens another screen. */
export interface SettingsItem {
  label: string;
  short: string;
  preference?: PreferenceKey;
  action?: SettingsAction;
}

export const MAIN_SETTINGS: SettingsItem[] = [
  { label: "Temperature", short: "UNITS", preference: "units" },
  { label: "Text color", short: "TEXT COLOR", preference: "ink" },
  { label: "Holidays", short: "HOLIDAYS", action: "holidays" },
  { label: "Change location", short: "LOCATION", action: "location" },
  { label: "About / data credits", short: "ABOUT", action: "about" },
  { label: "Clock format", short: "CLOCK", preference: "clock" },
  { label: "Scene demo", short: "SCENE DEMO", action: "demo" },
  { label: "Tutorial", short: "TUTORIAL", action: "tutorial" },
  { label: "Reset setup", short: "RESET SETUP", action: "reset" },
];
const HOLIDAY_SETTINGS: SettingsItem[] = [
  { label: "Christmas", short: "CHRISTMAS", preference: "christmas" },
  { label: "Halloween", short: "HALLOWEEN", preference: "halloween" },
];

interface SetupField {
  label: string;
  short: string;
  preference: PreferenceKey;
  meaning: string;
}

/** First-run choices, in the order the wizard asks for them. */
export const SETUP_FIELDS: SetupField[] = [
  { label: "Clock format", short: "CLOCK FORMAT", preference: "clock", meaning: "12 hour or 24 hour time" },
  { label: "Temperature units", short: "TEMP UNITS", preference: "units", meaning: "Fahrenheit or Celsius" },
  { label: "Text color", short: "TEXT COLOR", preference: "ink", meaning: "Clock + temperature text" },
];

export function settingsItems(page?: SettingsPage): SettingsItem[] {
  return page === "holidays" ? HOLIDAY_SETTINGS : MAIN_SETTINGS;
}

/** A copy with one preference moved `delta` options along, wrapping at the ends. */
export function cyclePreference(value: Preferences, key: PreferenceKey, delta = 1): Preferences {
  const options = preferenceOptions(key);
  const index = options.indexOf(preferenceValue(value, key)) + delta;
  return withPreference(value, key, options[mod(index, options.length)]);
}

export function preferenceLabel(value: Preferences, key: PreferenceKey): string {
  if (key === "clock") return value.clock === "24" ? "24 hour" : "12 hour";
  if (key === "units") return value.units === "c" ? "Celsius" : "Fahrenheit";
  if (key === "ink") return value.ink[0].toUpperCase() + value.ink.slice(1);
  return holidayWindowLabel(value[key]);
}

/**
 * A holiday window as the menu shows it: "dec24-26" is "Dec 24 - 26", and
 * "oct28-nov2" is "Oct 28 - Nov 2".
 */
function holidayWindowLabel(key: string): string {
  if (key === "off") return "Off";
  return key
    .split("-")
    .map((end) => end.replace(/^[a-z]+/, (month) => month[0].toUpperCase() + month.slice(1) + " "))
    .join(" - ");
}
