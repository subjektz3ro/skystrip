// SPDX-License-Identifier: GPL-2.0-or-later
// Input on the screens that choose a place: the menu, country, search,
// results, ZIP, automatic location and confirmation.
import { mod } from "../../util/math.ts";
import { COUNTRIES, countryCodeAt } from "../../location/names.ts";
import { FIRST_LETTER, LETTERS, LOCATION_MENU } from "../location-entry.ts";
import { MAX_QUERY, MIN_QUERY, postalQuery, searchProblemText } from "../../location/search.ts";
import { validZip, ZIP_DIGITS } from "../../model/place.ts";
import type { App } from "../context.ts";
import { updateScene } from "../scene-flow.ts";
import { activateLocation, FIRST_COUNTRY, leaveEditor, openLocation, suggestedPreferences } from "../location-flow.ts";
import { clearMessage, setMessage } from "../state.ts";
import { savePlace } from "../storage.ts";
import type { ModeHandler } from "./types.ts";

function resetQuery(app: App): void {
  const { search } = app.state;
  search.query = "";
  search.results = [];
  search.letter = FIRST_LETTER;
}

function startSearch(app: App): void {
  app.state.locating = true;
  setMessage(app.state, "Finding...");
  app.jobs.enqueue("search");
}

export const location: ModeHandler = {
  turn(app, delta) {
    app.state.locationChoice = mod(app.state.locationChoice + delta, LOCATION_MENU.length);
  },
  press(app, button) {
    const { state } = app;
    if (button === "back") {
      leaveEditor(app);
      if (app.locationFromSettings) {
        state.mode = "settings";
      } else if (state.place) {
        state.mode = "scene";
        updateScene(app, true);
      } else {
        state.mode = "welcome";
        state.draft = null;
      }
    } else if (button === "ok") {
      const action = LOCATION_MENU[state.locationChoice].action;
      clearMessage(state);
      state.digit = 0;
      resetQuery(app);
      state.mode = action;
      if (action === "auto") {
        state.locating = true;
        app.jobs.enqueue("auto");
      }
    }
  },
};

export const country: ModeHandler = {
  turn(app, delta) {
    const { state } = app;
    // "Worldwide" is offered only when browsing with a saved place.
    const first = !state.place || state.countryForSearch ? FIRST_COUNTRY : 0;
    state.search.country = mod(state.search.country - first + delta, COUNTRIES.length - first) + first;
  },
  press(app, button) {
    const { state } = app;
    const chosen = !!countryCodeAt(state.search.country);
    if (button === "back") {
      if (state.countryForSearch) {
        // The suggested country was never confirmed.
        state.search.country = 0;
        state.mode = "search";
      } else if (state.place) {
        state.mode = "location";
      } else {
        state.mode = "welcome";
        state.draft = null;
      }
      state.countryForSearch = false;
      clearMessage(state);
    } else if (button === "ok") {
      if (state.countryForSearch) {
        if (!chosen) return;
        state.countryForSearch = false;
        state.mode = "search";
        startSearch(app);
      } else if (state.place || chosen) {
        resetQuery(app);
        clearMessage(state);
        state.mode = "search";
      }
    }
  },
};

export const search: ModeHandler = {
  turn(app, delta) {
    if (app.state.locating) return;
    app.state.search.letter = mod(app.state.search.letter + delta, LETTERS.length);
    clearMessage(app.state);
  },
  press(app, button) {
    const { state } = app;
    const query = state.search.query;
    if (button === "back") {
      if (state.locating) {
        app.jobs.cancel();
        state.locating = false;
      } else if (query.length) {
        state.search.query = query.slice(0, -1);
      } else {
        state.mode = state.place ? "location" : "country";
      }
      clearMessage(state);
    } else if (state.locating) {
      // Wait for the lookup, or cancel it with Back.
    } else if (button === "ok") {
      // A message hides the query on the front; typing again brings it back.
      clearMessage(state);
      if (query.length < MAX_QUERY) state.search.query += LETTERS[state.search.letter];
      else setMessage(state, searchProblemText("query-long"), "query-long");
    } else if (button === "start") {
      if (query.trim().length < MIN_QUERY) {
        setMessage(state, searchProblemText("query-short"), "query-short");
      } else if (postalQuery(query) && !countryCodeAt(state.search.country)) {
        // The same postal code exists in several countries: ask which.
        state.mode = "country";
        state.countryForSearch = true;
        state.search.country = FIRST_COUNTRY;
        clearMessage(state);
      } else {
        startSearch(app);
      }
    }
  },
};

export const results: ModeHandler = {
  turn(app, delta) {
    const { search } = app.state;
    search.selection = Math.max(0, Math.min(search.results.length - 1, search.selection + delta));
  },
  press(app, button) {
    const { state } = app;
    const selected = state.search.results[state.search.selection];
    if (button === "back") {
      state.mode = "search";
      clearMessage(state);
    } else if (button === "ok" && selected) {
      state.candidate = selected;
      state.mode = "confirm";
      clearMessage(state);
    }
  },
};

export const zip: ModeHandler = {
  turn(app, delta) {
    const { state } = app;
    if (state.locating) return;
    const digit = mod(Number(state.zip[state.digit]) + delta, 10);
    state.zip = state.zip.slice(0, state.digit) + digit + state.zip.slice(state.digit + 1);
    clearMessage(state);
  },
  press(app, button) {
    const { state } = app;
    if (button === "back") {
      if (state.locating) leaveEditor(app);
      else if (state.digit > 0) state.digit--;
      else state.mode = "location";
    } else if (state.locating) {
      // Wait for the lookup, or cancel it with Back.
    } else if (button === "start") {
      state.mode = "search";
      resetQuery(app);
      clearMessage(state);
    } else if (button === "ok") {
      if (state.digit < ZIP_DIGITS - 1) {
        state.digit++;
      } else if (!validZip(state.zip)) {
        setMessage(state, "Enter a valid US ZIP");
      } else {
        state.locating = true;
        setMessage(state, "Looking up your location...");
        app.jobs.enqueue("locate");
      }
    }
  },
};

export const auto: ModeHandler = {
  press(app, button) {
    const { state } = app;
    if (button === "back" || button === "ok") {
      openLocation(app, app.locationFromSettings);
    } else if (button === "start" && !state.locating) {
      state.locating = true;
      clearMessage(state);
      app.jobs.enqueue("auto");
    }
  },
};

export const confirm: ModeHandler = {
  press(app, button) {
    const { state } = app;
    if (button === "back") {
      if (state.search.results.length) state.mode = "results";
      else state.mode = state.candidate?.zip ? "zip" : "location";
      state.digit = 0;
      state.candidate = null;
      // Preferences suggested for this place do not carry over to another.
      if (!state.place) state.draft = null;
      clearMessage(state);
    } else if (button === "ok" && state.candidate) {
      if (!state.place) {
        // First run: choose preferences before anything is saved.
        state.mode = "setup";
        state.setupStep = 0;
        clearMessage(state);
        if (!state.draft) state.draft = suggestedPreferences(app, state.candidate);
        return;
      }
      // Save before switching: a failed write keeps the old place and leaves
      // the confirmation on screen to retry.
      try {
        savePlace(state.candidate);
      } catch (error) {
        setMessage(state, "Location could not be saved", "save-failed");
        app.logError(error);
        return;
      }
      activateLocation(app);
    }
  },
};
