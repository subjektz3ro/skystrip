// SPDX-License-Identifier: GPL-2.0-or-later
// Screens for Settings and what it opens: reset and the About pages.
import { samePreferences } from "../../model/preferences.ts";
import type { PreferenceKey, Preferences } from "../../model/preferences.ts";
import { APP_NAME } from "../../util/identity.ts";
import type { State } from "../state.ts";
import { cyclePreference, preferenceLabel, settingsItems } from "../settings-menu.ts";
import type { SettingsItem } from "../settings-menu.ts";
import { frontLines, rearStart } from "./parts.ts";
import type { FrontHints, Canvas } from "./parts.ts";
import { ABOUT_PAGES } from "../about.ts";
import { mod } from "../../util/math.ts";

/** Whether Settings holds changes that Start would save. */
export function unsavedSettings(state: State): boolean {
  return !!state.draft && !samePreferences(state.draft, state.preferences);
}

/** The item being browsed or edited, as both displays describe it. */
interface SettingView {
  items: SettingsItem[];
  item: SettingsItem;
  /** The draft, or the saved choices while there is no draft. */
  draft: Preferences;
  /** The item's draft value as written, or how to open it. */
  value: string;
  /** "3/8": where the item is in its list. */
  position: string;
  unsaved: boolean;
}

export function settingsScreen(canvas: Canvas): void {
  const { state } = canvas;
  const items = settingsItems(state.settingsPage);
  const item = items[state.setting];
  const draft = state.draft || state.preferences;
  const view: SettingView = {
    items,
    item,
    draft,
    value: item.preference === undefined ? "Press to open" : preferenceLabel(draft, item.preference),
    position: `${state.setting + 1}/${items.length}`,
    unsaved: unsavedSettings(state),
  };
  settingsFront(canvas, view);
  if (state.settingEdit && item.preference !== undefined) editingRear(canvas, view, item.preference);
  else browsingRear(canvas, view);
  rearStart(canvas.elements);
}

/**
 * The front is the primary control surface: it always names the selected
 * item and its draft value, so nothing can be edited unseen.
 */
function settingsFront({ state, elements }: Canvas, { item, value, position, unsaved }: SettingView): void {
  let top = `${position} ${item.short}`;
  if (state.messageKind === "save-failed") top = "NOT SAVED";
  else if (state.messageKind === "location-saved") top = "LOCATION SAVED";
  else if (state.settingEdit) top = `EDIT ${item.short}`;
  let bottom = item.preference === "ink" && state.settingEdit ? `<${value}>` : value;
  if (state.messageKind === "location-saved" && state.place) bottom = state.place.name;
  // Finishing an edit hands off to saving on the same display.
  const save = (!state.settingEdit && unsaved) || state.messageKind === "save-failed";
  const hints: FrontHints = { gesture: save ? "start" : "both" };
  // The confirmation is a statement, not something to press.
  if (state.messageKind === "location-saved") hints.gesture = undefined;
  elements.push(...frontLines("setting-front", top, "value-front", bottom, hints));
}

/** The rear while a value is being edited: the options either side of it. */
function editingRear({ state, rear }: Canvas, { item, draft, value }: SettingView, preference: PreferenceKey): void {
  const previous = preferenceLabel(cyclePreference(draft, preference, -1), preference);
  const next = preferenceLabel(cyclePreference(draft, preference), preference);
  rear("heading", item.label.toUpperCase(), 2);
  // A two-option preference has no separate "previous" row.
  if (previous !== next) rear("previous", "  " + previous, 18);
  rear("selected", "> " + value, 31);
  rear("next", "  " + next, 44);
  rear("choose", "Turn: value. Press: done", 58);
  rear("save", state.message || "Back: undo. Start: save all", 70);
}

/** The rear while browsing: the list around the item, and what the buttons do. */
function browsingRear({ state, rear }: Canvas, { items, item, value, position, unsaved }: SettingView): void {
  const holidays = state.settingsPage === "holidays";
  const heading = holidays ? (unsaved ? "UNSAVED HOLIDAYS" : "HOLIDAYS") : unsaved ? "UNSAVED" : "SETTINGS";
  rear("heading", `${heading} ${position}`, 2);
  if (holidays) {
    items.forEach((entry, i) => {
      rear("holiday-" + i, (i === state.setting ? "> " : "  ") + entry.label, 18 + i * 13);
    });
  } else {
    rear("previous", "  " + items[mod(state.setting - 1, items.length)].label, 15);
    rear("selected", "> " + item.label, 27);
    rear("next", "  " + items[mod(state.setting + 1, items.length)].label, 39);
  }
  const editable = item.preference !== undefined;
  rear("value", editable ? "Value: " + value : "Press wheel to open", 51);
  rear("choose", editable ? "Press: edit. Start: save" : "Press: open. Start: save", 62);
  rear("save", state.message || (holidays ? "Back: settings" : "Back: cancel all"), 72);
}

export function resetScreen({ state, elements, rear }: Canvas): void {
  const top = state.message ? "RESET FAILED" : "RESET SETUP?";
  elements.push(...frontLines("reset-front", top, "reset-action", "Press: reset", { gesture: "press" }));
  rear("heading", `RESET ${APP_NAME.toUpperCase()} SETUP?`, 2);
  rear("what", "Erase location + preferences", 17);
  rear("wizard", "Country, city, clock, temp, text", 30);
  rear("device", "Bar Wi-Fi stays unchanged", 43);
  rear("confirm", state.message || "Press wheel: reset, run setup", 56);
  rear("cancel", "Back: cancel", 70);
}

export function aboutScreen({ state, elements, rear }: Canvas): void {
  const page = ABOUT_PAGES[state.about];
  const top = `${state.about + 1}/${ABOUT_PAGES.length} ${page.title}`;
  elements.push(...frontLines("about-front", top, "about-value", page.summary, { gesture: "both" }));
  page.lines.forEach((line, index) => {
    rear("credit-" + index, line, 2 + index * 13);
  });
  rear("controls", "Turn: more. Press: settings", 70);
}
