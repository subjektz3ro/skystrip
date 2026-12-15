// SPDX-License-Identifier: GPL-2.0-or-later
// Screens for choosing a place: country, search, results, ZIP and confirmation.
import { ZIP_DIGITS } from "../../model/place.ts";
import { mod } from "../../util/math.ts";
import { APP_NAME } from "../../util/identity.ts";
import type { State } from "../state.ts";
import { gestureElement, gestureTextWidth } from "../../display/hints.ts";
import type { Element } from "../../display/channel.ts";
import { countryCodeAt, countryNameAt, readableName } from "../../location/names.ts";
import { LETTERS, LOCATION_MENU } from "../location-entry.ts";
import { MIN_QUERY } from "../../location/search.ts";
import { nwsCovers } from "../../weather/nws.ts";
import { WHITE, CURSOR_INK, setupHeading, label, frontLines, rearStart, title } from "./parts.ts";
import type { FrontHints, Canvas } from "./parts.ts";
import { sceneScreen } from "./scene.ts";
import { CONNECTION_LABELS } from "../connection.ts";

/** The front's words for a lookup the connection kept from its service; empty otherwise. */
function connectionLabel(state: State): string {
  if (state.messageKind === "no-wifi") return CONNECTION_LABELS.wifi;
  if (state.messageKind === "joining-wifi") return CONNECTION_LABELS.joining;
  return state.messageKind === "no-internet" ? CONNECTION_LABELS.internet : "";
}

/**
 * Whether the country on show can be accepted: first-run setup and postal
 * searches need a real one.
 */
export function countryChosen(state: State): boolean {
  return !!countryCodeAt(state.search.country) || (!!state.place && !state.countryForSearch);
}

/** Whether Start would run the search as typed. */
export function searchReady(state: State): boolean {
  return state.search.query.trim().length >= MIN_QUERY;
}

export function autoScreen({ state, elements, rear }: Canvas): void {
  if (state.locating) {
    elements.push(title("FINDING..."));
  } else {
    const top = connectionLabel(state) || "NO LOCATION";
    elements.push(...frontLines("auto-front", top, "auto-action", "RETRY", { gesture: "start" }));
  }
  rear("heading", APP_NAME, 2);
  rear("auto", state.locating ? "Finding your location" : "Automatic location failed", 18);
  rear("zip", "Back / wheel: other ways", 34);
  rear("message", state.message || "No weather API key needed", 50);
  if (!state.locating) rear("retry", "Start: retry", 66);
}

export function locationScreen({ state, elements, rear }: Canvas): void {
  const choice = state.locationChoice;
  const top = `LOCATION ${choice + 1}/${LOCATION_MENU.length}`;
  elements.push(
    ...frontLines("location-front", top, "location-value", LOCATION_MENU[choice].short, { gesture: "both" }),
  );
  rear("heading", "FIND YOUR LOCATION", 2);
  LOCATION_MENU.forEach((entry, i) => {
    rear("method-" + i, (choice === i ? "> " : "  ") + entry.label, 17 + i * 11);
  });
  rear("choose", "Turn: choose. Press: open", 62);
  rear("back", "Back: cancel", 72);
}

export function countryScreen({ state, elements, rear }: Canvas): void {
  const name = countryNameAt(state.search.country);
  const firstRun = !state.place;
  // First-run setup and postal searches need a real country, not "worldwide".
  const unchosen = !countryChosen(state);
  const top = state.countryForSearch ? "POST COUNTRY" : firstRun ? "YOUR COUNTRY" : "COUNTRY";
  const shown = readableName(name);
  const hints: FrontHints = { gesture: unchosen ? "turn" : "both" };
  elements.push(...frontLines("country-front", top, "country-code", unchosen ? "Turn to choose" : shown, hints));

  let heading = "CHOOSE COUNTRY";
  let hint = "Worldwide searches everywhere";
  if (state.countryForSearch) {
    heading = "POSTAL CODE COUNTRY";
    hint = "Same code can exist abroad";
  } else if (firstRun) {
    heading = setupHeading(1, "COUNTRY");
    hint = "Next: your city or postal code";
  }
  rear("heading", heading, 2);
  rear("country", unchosen ? "Select your country" : shown, 18);
  rear("choose", unchosen ? "Turn: select a country" : "Turn: country. Press: next", 36);
  rear("hint", hint, 50);
  rear("back", "Back: cancel", 66);
}

const SEARCH_PROBLEM_LABELS: Partial<Record<State["messageKind"], string>> = {
  "no-matches": "NO MATCHES",
  "query-short": "2+ LETTERS",
  "query-long": "QUERY FULL",
};

/** Characters shown either side of the cursor on the front strip. */
const STRIP_SIDE = 2;

function characterStrip(letter: number): Element[] {
  const cells: Element[] = [];
  for (let cell = 0; cell <= STRIP_SIDE * 2; cell++) {
    const character = LETTERS[mod(letter + cell - STRIP_SIDE, LETTERS.length)];
    const shown = character === " " ? "_" : character;
    const selected = cell === STRIP_SIDE;
    // Keep the selected cell fixed when the wider search cue takes over.
    let x = 25;
    if (cell < STRIP_SIDE) x = 3 + cell * 7;
    else if (cell > STRIP_SIDE) x = 40 + (cell - STRIP_SIDE - 1) * 7;
    cells.push({
      id: "character-" + cell,
      type: "text",
      text: shown,
      x,
      y: 3,
      width: 7,
      align: "center",
      font: "small",
      color: selected ? WHITE : "#7C8794FF",
      display: "front",
    });
  }
  for (const side of [0, 1]) {
    cells.push({
      ...label("bracket-" + side, side ? "]" : "[", side ? 31 : 19, 3, "front"),
      width: 5,
      align: "center",
      color: CURSOR_INK,
    });
  }
  return cells;
}

export function searchScreen({ state, elements, rear }: Canvas): void {
  const search = state.search;
  const code = countryCodeAt(search.country);
  const letter = LETTERS[search.letter];
  const problem = state.message
    ? connectionLabel(state) || SEARCH_PROBLEM_LABELS[state.messageKind] || "TRY AGAIN"
    : "";
  const noMatches = !!state.message && state.messageKind === "no-matches";
  // The next action must be discoverable while looking only at the front.
  const gesture = searchReady(state) ? "start" : "both";

  const top = state.locating ? "FINDING..." : problem;
  if (top) {
    const line = label("search-front", top, 0, 0, "front");
    line.width = gestureTextWidth(gesture);
    elements.push(line);
  } else {
    elements.push(...characterStrip(search.letter));
  }
  if (!state.locating) elements.push(gestureElement(gesture));
  const scope = code ? code + " CITY/POST" : "WORLD SEARCH";
  const query = label("query-front", noMatches ? "Try city name" : search.query || scope, 0, 8, "front");
  query.width = gestureTextWidth(gesture);
  elements.push(query);

  let hint = code ? "City or postal code in " + code : "Postal code needs a country";
  if (letter === " ") hint = "Underscore adds a space";
  const area = code || "WORLD";
  rear("heading", state.place ? "FIND LOCATION: " + area : setupHeading(2, area), 2);
  rear("query", search.query || "City: 3 letters can be enough", 16);
  if (!state.locating) {
    rear("letter", `Add: [${letter === " " ? "SPACE" : letter}]  Turn: character`, 29);
    rear("choose", "Press: add. Start: search", 41);
  }
  rear("back", state.locating ? "Back: cancel search" : "Back: delete / exit", 53);
  rear("message", state.message || hint, 66);
  if (!state.locating && searchReady(state)) rearStart(elements);
}

export function resultsScreen({ state, elements, rear }: Canvas): void {
  const search = state.search;
  const place = search.results[search.selection];
  const name = place?.name || "No matches";
  const top = `${search.selection + 1}/${search.results.length} MATCH`;
  const hints: FrontHints = place ? { gesture: search.results.length > 1 ? "both" : "press" } : {};
  elements.push(...frontLines("result-count", top, "result-front", name, hints));
  rear("heading", "CHOOSE YOUR LOCATION", 2);
  rear("place", name, 18);
  rear("coordinates", place ? `${place.lat.toFixed(3)}, ${place.lon.toFixed(3)}` : "", 32);
  rear(
    "choose",
    !place
      ? "Back: edit your search"
      : search.results.length > 1
        ? "Turn: match. Press: choose"
        : "Press: choose this match",
    49,
  );
  rear("back", "Back: edit search", 66);
}

export function zipScreen({ state, elements, rear }: Canvas): void {
  if (state.locating) {
    elements.push(title("FINDING..."));
  } else {
    // Outside a lookup, a message is always a problem; the rear says which.
    const heading = label(
      "zip-country",
      state.message ? connectionLabel(state) || "TRY AGAIN" : "US ZIP ONLY",
      0,
      0,
      "front",
    );
    heading.width = gestureTextWidth("both");
    elements.push(heading);
    // One cell per digit, so layout never depends on the font's digit widths.
    for (let i = 0; i < ZIP_DIGITS; i++) {
      elements.push({
        id: `digit-${i}`,
        type: "text",
        text: state.zip[i],
        x: 16 + i * 10,
        y: 10,
        align: "center",
        font: "small",
        color: WHITE,
      });
    }
    elements.push({
      id: "cursor",
      type: "rectangle",
      x: 12 + state.digit * 10,
      y: 14,
      width: 8,
      height: 2,
      fill: "solid",
      fill_colors: [CURSOR_INK],
      border_width: 0,
    });
    elements.push(gestureElement("both"));
  }
  rear("heading", "SET YOUR US ZIP CODE", 2);
  rear("zip", state.zip, 16);
  if (!state.locating) {
    rear("turn", "Turn wheel: change digit", 29);
    rear("press", "Press wheel: next / find", 41);
  }
  rear("back", state.locating ? "Back: cancel lookup" : "Back: previous / cancel", 53);
  rear(
    "message",
    state.message || (state.locating ? "Looking up your location..." : "Start: search a city instead"),
    66,
  );
  if (!state.locating) rearStart(elements);
}

/** The place about to be saved; the live scene's screen when there is none. */
export function confirmScreen(canvas: Canvas): void {
  const { state, elements, rear } = canvas;
  const candidate = state.candidate;
  if (!candidate) {
    sceneScreen(canvas);
    return;
  }
  let question = "YOUR LOCATION?";
  // A failed save stays up to be pressed again. With a location already saved,
  // pressing replaces it at once: say so.
  if (state.messageKind === "save-failed") question = "NOT SAVED";
  else if (state.place) question = "SAVE LOCATION?";
  else if (candidate.zip) question = `US ${candidate.zip}?`;
  else if (candidate.country) question = `${candidate.country} LOCATION?`;
  elements.push(...frontLines("confirm-front", question, "confirm-place", candidate.name, { gesture: "press" }));
  rear("heading", state.simulated ? "EMULATOR SAMPLE" : "IS THIS YOUR LOCATION?", 3);
  rear("place", candidate.name, 21);
  rear("yes", state.place ? "Press wheel: save location" : "Press wheel: yes, continue", 41);
  rear("no", "Back: choose another", 55);
  if (state.message) rear("message", state.message, 66);
  else if (!nwsCovers(candidate)) rear("coverage", "Local warnings not available", 66);
}
