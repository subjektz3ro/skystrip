// SPDX-License-Identifier: GPL-2.0-or-later
// The app's view: what the displays show for a given state, and which screens
// keep one layout so that only their text changes between frames.
import assert from "node:assert/strict";
import test from "node:test";
import { initialState } from "../../shared/app/state.ts";
import type { State } from "../../shared/app/state.ts";
import { frame } from "../../shared/app/view.ts";
import { UNKNOWN_LOCAL_TIME } from "../../shared/location/local-time.ts";
import { HOUR } from "../../shared/util/time.ts";
import { reportPages } from "../../shared/weather/report.ts";
import { sceneWeather } from "../helpers/scene.ts";
import { screenFixtures } from "../helpers/ui-fixtures.ts";
import { PLACE } from "../helpers/weather.ts";
import ui from "../../shared/data/ui-assets.json" with { type: "json" };

const NOW = Date.UTC(2026, 6, 15);
const PLAYING = { ready: true, building: false, error: false, settled: true };

/** The live scene at a saved place with a fresh reading, as `change` leaves it. */
function sceneScreen(change: (state: State) => void = () => {}) {
  const state = initialState();
  state.mode = "scene";
  state.place = PLACE;
  state.obs = { at: NOW, tempC: 7, feelsC: 4, description: "Cloudy" };
  state.forecastAt = NOW;
  state.currentWeather = sceneWeather({ cloud_frac: 0.6, wind_kmh: 12, temp_c: 7 });
  state.sceneProgress = PLAYING;
  change(state);
  const elements = frame(state, NOW);
  return {
    ids: elements.map((element) => element.id),
    rear: elements.flatMap((e) => (e.type === "text" && e.display === "back" ? [e.text] : [])),
  };
}

/** The scene screen while its first draw is still on its way to the bar. */
const starting = () =>
  sceneScreen((state) => {
    state.sceneProgress = { ready: false, building: true, error: false, settled: false };
  });

/** The scene screen after an update to the playing scene could not be prepared. */
const failedUpdate = () =>
  sceneScreen((state) => {
    state.sceneProgress = { ...PLAYING, error: true };
  });

test("the loading card covers the front display until the scene's first draw is accepted", () => {
  const { ids } = starting();
  assert.ok(ids.includes("scene-loading"), "the loading card");
  assert.ok(ids.includes("front-bg"), "on the opaque cover");
});

test("until the scene's first draw is accepted, the rear display says it is starting", () => {
  assert.ok(starting().rear.includes("Painting your scene..."));
});

test("a playing scene is left uncovered", () => {
  const { ids } = sceneScreen();
  assert.ok(!ids.includes("scene-loading"), "no loading card");
  assert.ok(!ids.includes("front-bg"), "no cover");
});

for (const mode of ["scene", "demo"] as const) {
  test(`a pending ${mode} transition shows activity even when the old scene is ready`, () => {
    const screen = sceneScreen((state) => {
      state.mode = mode;
      state.revealing = true;
      state.sceneProgress = { ...PLAYING, settled: false };
    });
    assert.ok(screen.ids.includes("loading-activity"));
    assert.ok(screen.ids.includes("front-bg"));
  });
}

test("beside a playing scene, the rear display says how old the reading is", () => {
  assert.ok(sceneScreen().rear.includes("Local weather: 0m ago"));
});

test("a failed scene update leaves the playing scene uncovered", () => {
  assert.ok(!failedUpdate().ids.includes("front-bg"));
});

test("a failed scene update is named on the rear display", () => {
  assert.ok(failedUpdate().rear.includes("Scene update failed; retrying"));
});

test("an initial preparation failure reports retrying even while no scene is ready", () => {
  const screen = sceneScreen((state) => {
    state.sceneProgress = { ready: false, building: true, error: true, settled: false };
  });
  assert.ok(screen.rear.includes("Scene update failed; retrying"));
  assert.ok(!screen.rear.includes("Painting your scene..."));
});

test("a pending update to an existing scene still reports preparation", () => {
  const screen = sceneScreen((state) => {
    state.sceneProgress = { ...PLAYING, settled: false };
  });
  assert.ok(screen.rear.includes("Painting your scene..."));
});

test("a report covers the front display", () => {
  const { ids, rear } = sceneScreen((state) => {
    state.mode = "report";
    state.report = {
      page: 0,
      pages: reportPages({
        obs: state.obs,
        weather: state.currentWeather,
        hours: [],
        fetchedAt: NOW,
        now: NOW,
        localTime: () => UNKNOWN_LOCAL_TIME,
        preferences: state.preferences,
      }),
    };
  });
  assert.ok(rear.includes("CURRENT WEATHER"), "the report's first page is showing");
  assert.ok(ids.includes("front-bg"));
});

test("a report with no pages to show falls back to the live scene's screen", () => {
  const { rear } = sceneScreen((state) => {
    state.mode = "report";
    state.report = null;
  });
  assert.ok(rear.includes("Local weather: 0m ago"));
});

test("a confirmation with no place to confirm falls back to the live scene's screen", () => {
  const { rear } = sceneScreen((state) => {
    state.mode = "confirm";
    state.candidate = null;
  });
  assert.ok(rear.includes("Local weather: 0m ago"));
});

test("a previewed forecast hour is described on the rear display even without a current reading", () => {
  const { rear } = sceneScreen((state) => {
    state.obs = null;
    state.forecast = {
      start: NOW + HOUR,
      end: NOW + 2 * HOUR,
      tempC: 2,
      windKmh: 20,
      rainChance: 80,
      description: "Rain",
    };
  });
  assert.ok(
    rear.some((text) => text.startsWith("FORECAST ")),
    "a future hour stays usable without a current reading",
  );
});

/** The rear's weather line when the model calls the sky `coded` and the scene draws `drawn`. */
function rearWords(coded: string, drawn: Parameters<typeof sceneWeather>[0]): string {
  const { rear } = sceneScreen((state) => {
    state.obs = { at: NOW, tempC: 7, feelsC: 4, description: coded };
    state.currentWeather = sceneWeather({ temp_c: 7, ...drawn });
  });
  return rear.find((text) => text.startsWith("45F ")) ?? "";
}

test("the rear names the sky the scene draws, whatever the forecast model calls it", () => {
  assert.equal(rearWords("Overcast", { cloud_frac: 0.2 }), "45F Partly cloudy");
  assert.equal(rearWords("Clear", { cloud_frac: 1 }), "45F Overcast");
});

test("rain, fog and smoke that only the station reports are named on the rear", () => {
  assert.equal(rearWords("Overcast", { cloud_frac: 1, rain: true }), "45F Rain");
  assert.equal(rearWords("Clear", { fog: true }), "45F Fog");
  assert.equal(rearWords("Clear", { obscuration: "smoke" }), "45F Smoke");
});

test("freezing rain keeps its name on the rear while the scene shows rain", () => {
  assert.equal(rearWords("Freezing rain", { cloud_frac: 1, rain: true }), "45F Freezing rain");
  assert.equal(rearWords("Freezing rain", { cloud_frac: 1 }), "45F Overcast", "the station reports none falling");
});

test("a previewed forecast hour keeps its own words on the rear", () => {
  const { rear } = sceneScreen((state) => {
    state.currentWeather = sceneWeather({ cloud_frac: 0 });
    state.forecast = {
      start: NOW + HOUR,
      end: NOW + 2 * HOUR,
      tempC: 2,
      windKmh: 20,
      rainChance: 80,
      description: "Rain",
    };
  });
  assert.ok(rear.includes("36F Rain"), rear.join(" | "));
});

/**
 * Every fixture screen that declares a stable layout, by that layout, with its
 * text blanked out.
 */
function screensByStableLayout(): Map<string, [name: string, shape: unknown][]> {
  const { fixtures, layouts } = screenFixtures();
  const groups = new Map<string, [string, unknown][]>();
  for (const [name, elements] of Object.entries(fixtures)) {
    const layout = layouts[name];
    if (!layout) continue;
    const shape = (elements as Record<string, unknown>[]).map((e) => ({
      ...e,
      ...(e.type === "text" ? { text: "" } : {}),
    }));
    groups.set(layout, [...(groups.get(layout) || []), [name, shape]]);
  }
  return groups;
}

test("screens that share a stable layout differ only in their text", () => {
  for (const screens of screensByStableLayout().values()) {
    const [, first] = screens[0];
    for (const [name, shape] of screens.slice(1)) {
      assert.deepEqual(shape, first, name + " must use the slow path if geometry changes");
    }
  }
});

test("at least seven kinds of screen have a stable layout", () => {
  assert.ok(screensByStableLayout().size >= 7);
});

test("the forecast readout has a stable layout", () => {
  assert.ok(screensByStableLayout().has("scene-readout"), "the forecast readout is a text-only layout");
});

test("Back symbols leave lower-row text clear, without redundant floating rear arrows", () => {
  for (const [name, elements] of Object.entries(screenFixtures().fixtures)) {
    assert.ok(!elements.some((e) => e.id === "rear-back"), name + ": the rear explains navigation in words");
    const back = elements.find((e) => e.id === "hint-back-1");
    if (!back) continue; // Ambient scenes keep their front artwork unobstructed.
    assert.equal(back.x, 0, name);
    for (const element of elements) {
      if (element.type === "text" && element.display === "front" && element.y === 8 && element.align === "top_left") {
        assert.ok(element.x! >= 9, name + ": room for Back");
        assert.ok(element.x! + element.width! <= 72, name + ": within the panel");
      }
    }
  }
});

test("temporary labels and passive displays do not advertise Back as their action", () => {
  const fixtures = screenFixtures().fixtures;
  for (const name of [
    "live",
    "loading",
    "no-forecast",
    "weather-loading",
    "readout-0",
    "tutorial-0",
    "tutorial-2",
    "tutorial-3",
    "tutorial-closing",
    "tutorial-exit-false",
  ]) {
    const elements = fixtures[name];
    assert.ok(elements, name);
    assert.ok(!elements.some((e) => e.id === "hint-back-1"), name);
  }
  for (const name of ["tutorial-5", "tutorial-6", "search-empty"]) {
    assert.ok(
      fixtures[name].some((e) => e.id === "hint-back-1"),
      name + ": Back performs the advertised navigation",
    );
  }
});

test("tutorial instructions distinguish an action from the result it will produce", () => {
  const fixtures = screenFixtures().fixtures;
  for (const [name, action, caption] of [
    ["tutorial-0", "TURN WHEEL", "FORECAST 4 HOURS FROM NOW"],
    ["tutorial-2", "PRESS ONCE", "NEXT SCENE"],
    ["tutorial-3", "PRESS TWICE", "READ REPORT"],
  ]) {
    const elements = fixtures[name];
    const instruction = elements.find((e) => e.type === "text" && e.text === action);
    const result = elements.find((e) => e.type === "text" && e.text === caption);
    assert.ok(instruction?.type === "text" && result?.type === "text");
    assert.equal(instruction.color, "#FFC45CFF");
    assert.equal(result.color, "#FFFFFFFF");
    assert.equal(result.x, 0, "no unexplained space for an absent Back symbol");
    assert.equal(instruction.y, 0);
    assert.equal(result.y, 8);
  }
});

test("tutorial gestures distinguish turning, pressing and double pressing without covering text", () => {
  const fixtures = screenFixtures().fixtures;
  for (const [step, section] of [
    [0, "turn"],
    [1, "press"],
    [2, "start"],
    [3, "twice"],
    [4, "start"],
    [6, "press"],
  ] as const) {
    const elements = fixtures["tutorial-" + step];
    const cue = elements.find((element) => element.id === "hint-gesture");
    assert.ok(cue?.type === "animation" && "path" in cue);
    assert.equal(
      cue.path,
      section === "start" || section === "twice" ? "appmeta/ui/buttons.anim" : "appmeta/ui/gestures.anim",
    );
    assert.equal(cue.section, section);
    assert.equal(cue.loop, true);
    for (const line of elements) {
      if (line.type === "text" && line.display === "front") {
        assert.ok(line.x! + line.width! <= cue.x! - 2, "both text rows stop before the cue");
      }
    }
  }
  for (const name of ["live", "tutorial-5", "tutorial-wait-null", "tutorial-closing"]) {
    assert.ok(!fixtures[name].some((element) => element.id === "hint-gesture"), name + ": no unrelated gesture");
  }
});

test("setup and Settings share Text color and clear animated action cues", () => {
  const fixtures = screenFixtures().fixtures;
  for (const [name, section] of [
    ["welcome", "press"],
    ["setup-2", "both"],
    ["setup-3", "press"],
    ["setting-1-0", "both"],
    ["editing-1-0", "both"],
    ["setting-1-1", "start"],
    ["save-failure", "start"],
  ]) {
    const elements = fixtures[name];
    const cue = elements.find((element) => element.id === "hint-gesture");
    assert.ok(cue?.type === "animation", name);
    assert.equal(cue.section, section, name);
    assert.ok(
      !elements.some((element) => element.display === "front" && /^hint-(press|start)-/.test(element.id)),
      "the front keeps one clear wheel cue",
    );
    for (const line of elements) {
      if (line.type === "text" && line.display === "front") {
        assert.ok(line.x! + line.width! <= cue.x! - 2, name + ": both rows clear the cue");
      }
    }
  }
  for (const name of ["setup-2", "setting-1-0", "editing-1-0"]) {
    const text = fixtures[name].filter((e) => e.type === "text").map((e) => e.text);
    assert.ok(
      text.some((line) => line.includes("TEXT COLOR")),
      name,
    );
    assert.ok(!text.some((line) => /colour/i.test(line)), name);
  }
});

test("character brackets are amber, the selected letter white, and neighbours dimmer", () => {
  const elements = screenFixtures().fixtures["search-empty"];
  const text = (id: string) => {
    const element = elements.find((e) => e.id === id);
    assert.ok(element && element.type === "text");
    return element;
  };
  assert.equal(text("bracket-0").text, "[");
  assert.equal(text("bracket-1").text, "]");
  assert.equal(text("bracket-0").color, "#FFC45CFF");
  assert.equal(text("bracket-1").color, text("bracket-0").color);
  assert.equal(text("character-2").text, "A");
  assert.equal(text("character-2").color, "#FFFFFFFF");
  assert.notEqual(text("character-1").color, text("character-2").color);
  assert.ok(text("bracket-0").x! < text("character-2").x!);
  assert.ok(text("bracket-1").x! > text("character-2").x!);
});

test("control symbols stay above text and full-panel loading bitmaps", () => {
  for (const [name, elements] of Object.entries(screenFixtures().fixtures)) {
    for (const hint of elements.filter((element) => element.id.startsWith("hint-") || element.id === "rear-back")) {
      for (const widget of elements.filter(
        (element) =>
          (element.display || "front") === hint.display &&
          !element.id.startsWith("hint-") &&
          element.id !== "rear-back",
      )) {
        assert.ok(hint.z_index! > widget.z_index!, name + ": content must not paint over the control");
      }
    }
  }
});

test("every setup and Settings submenu has the appropriate front control cue", () => {
  const fixtures = screenFixtures().fixtures;
  const expected: Record<string, string | null> = {
    welcome: "press",
    "setup-country": "both",
    "setup-country-unchosen": "turn",
    "setup-save-failed": "press",
    "offer-false": "both",
    "offer-true": "both",
    reset: "press",
    "reset-failed": "press",
    country: "both",
    "country-world": "both",
    "search-empty": "both",
    "search-typed": "start",
    "search-space": "both",
    "search-pending": null,
    "search-no-results": null,
    "search-results": "press",
    "search-multiple-results": "both",
    "zip-finding": null,
    automatic: null,
    "automatic-failed": "start",
    "automatic-no-wifi": "start",
    confirm: "press",
    "confirm-failed": "press",
    "global-confirm": "press",
    "tutorial-exit-false": "both",
    "tutorial-exit-true": "both",
    "tutorial-closing": null,
    "tutorial-6": "press",
    "Enter 2+ letters or postcode": "both",
    "Search unavailable; try again": "both",
    "No matches; try a nearby city": "both",
    "Enter a valid US ZIP": "both",
    "ZIP not found": "both",
    "Location unavailable; try again": "both",
    "Bar is not on Wi-Fi": "both",
    "zip-no-wifi": "both",
  };
  for (const name of Object.keys(fixtures)) {
    if (/^(holiday-)?(setting|editing)-|^about-|^location-|^zip-\d|^character-|save-failure$/.test(name)) {
      expected[name] =
        /save-failure$/.test(name) ||
        (/^(holiday-)?setting-/.test(name) && screenFixtures().layouts[name].endsWith("-unsaved"))
          ? "start"
          : "both";
    } else if (/^setup-[0-3]/.test(name)) {
      expected[name] = name.startsWith("setup-3") ? "press" : "both";
    }
  }
  for (const name of Object.keys(fixtures)) if (name.endsWith("-typed")) expected[name] = "start";
  for (const [name, section] of Object.entries(expected)) {
    assert.ok(fixtures[name], name);
    const cues = fixtures[name].filter((e) => e.id === "hint-gesture");
    assert.equal(cues.length, section === null ? 0 : 1, name);
    if (section !== null) {
      assert.ok(cues[0].type === "animation");
      assert.equal(cues[0].section, section, name);
    }
  }
});

test("native control columns leave text clear on both displays, including errors and long values", () => {
  for (const [name, elements] of Object.entries(screenFixtures().fixtures)) {
    for (const cue of elements.filter((e) => e.id === "hint-gesture" || e.id === "hint-start-rear")) {
      assert.ok(cue.type === "animation" && "path" in cue);
      const bank = cue.path === ui.buttons.path ? ui.buttons : ui.gestures;
      const width = cue.display === "back" ? 140 : 72; // Rear firmware status column stays clear.
      const height = cue.display === "back" ? 80 : 16;
      assert.equal(cue.x! + bank.width, width, name);
      assert.equal(cue.y! + bank.height, height, name);
      for (const text of elements) {
        if (text.type !== "text" || (text.display || "front") !== cue.display || text.y! + 8 <= cue.y!) continue;
        // Digit cells use the native small font with a single glyph (at most six pixels).
        const span = text.width ?? 6;
        const right = text.x! + (text.align === "center" ? span / 2 : span);
        assert.ok(right <= cue.x! - 2, `${name}: ${text.id} must clear ${cue.id}`);
      }
    }
  }
});
