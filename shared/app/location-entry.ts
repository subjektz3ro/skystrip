// SPDX-License-Identifier: GPL-2.0-or-later
// What the wheel edits while choosing a place: the menu of ways to find one,
// the characters a name is typed from, and the search in progress.
import type { Place } from "../model/place.ts";
import { countryIndex } from "../location/names.ts";

// The character strip starts at A, with digits to its left and hyphen and
// space after Z. The view shows the space as an underscore.
export const LETTERS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ- ";

export const FIRST_LETTER = LETTERS.indexOf("A");

type LocationAction = "search" | "zip" | "country" | "auto";

export const LOCATION_MENU: { action: LocationAction; short: string; label: string }[] = [
  { action: "search", short: "WORLD SEARCH", label: "City / postal: worldwide" },
  { action: "zip", short: "US ZIP ONLY", label: "US ZIP code only" },
  { action: "country", short: "BY COUNTRY", label: "Choose country" },
  { action: "auto", short: "AUTOMATIC", label: "Automatic location" },
];

/** Editing state of the on-bar search screens. */
export interface LocationSearch {
  /** Index into COUNTRIES; 0 searches worldwide. */
  country: number;
  query: string;
  /** Index into LETTERS of the character under the cursor. */
  letter: number;
  results: Place[];
  selection: number;
}

export function newSearch(place: Place | null): LocationSearch {
  const country = place?.country || "";
  return {
    country: Math.max(0, countryIndex(country)),
    query: "",
    letter: FIRST_LETTER,
    results: [],
    selection: 0,
  };
}
