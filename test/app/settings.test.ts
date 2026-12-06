// SPDX-License-Identifier: GPL-2.0-or-later
// Settings through the whole app: moving through the menu, editing a choice,
// leaving without saving, and saving with Start, from the first edit to the
// relaunch after a save. The Holidays page, About, the location editor, demo
// weather and Reset have suites of their own.
import assert from "node:assert/strict";
import test from "node:test";
import type { TestContext } from "node:test";
import { PREFERENCES_KEY } from "../../shared/model/preferences.ts";
import { MAIN_SETTINGS } from "../../shared/app/settings-menu.ts";
import type { LiveWeather } from "../../shared/weather/client.ts";
import { appHarness, deferred, weather } from "../helpers/app.ts";
import type { AppHarness } from "../helpers/app.ts";
import { TALLINN, typeQuery } from "../helpers/onboarding.ts";
import { PLACE } from "../helpers/weather.ts";

/** Christmas Eve, six in the evening in Chicago. */
const CHRISTMAS_NIGHT = Date.UTC(2026, 11, 25, 0);
/** How far the wheel turns from the top of Settings to the item that opens or edits `key`. */
const settingAt = (key: string) => MAIN_SETTINGS.findIndex((item) => item.action === key || item.preference === key);
const CLOCK = settingAt("clock");

/** The running app on a still, clear night at 5 C, with no forecast. */
async function launch(t: TestContext) {
  const h = appHarness(t, { now: CHRISTMAS_NIGHT });
  h.fetchWeather.mock.mockImplementation(async () => {
    const live = weather(CHRISTMAS_NIGHT, -21600, { cloud_frac: 0, wind_kmh: 0, wind_dir: null, temp_c: 5 });
    Object.assign(live.model, {
      timezone: undefined,
      hours: [],
      current: { ...live.model.current, tempC: 5, feelsC: 4 },
    });
    return live;
  });
  await h.start();
  return h;
}

/** The running app with Settings open. */
async function openSettings(t: TestContext) {
  const h = appHarness(t);
  await h.start();
  await h.press("ok");
  return h;
}

/** Opens the field under the wheel, turns it one step on and closes it again. */
async function changeSelected(h: AppHarness) {
  await h.press("ok");
  await h.turn();
  await h.press("ok");
}

/**
 * From the top of Settings: Celsius, pink text and the longest window for each
 * holiday, all unsaved. The clock is left alone.
 */
async function draftEveryChoice(h: AppHarness) {
  await changeSelected(h); // units: Celsius
  await h.turn();
  await changeSelected(h); // colour: pink
  await h.turn();
  await h.press("ok"); // the Holidays page
  await changeSelected(h); // Christmas: 20 December to 1 January
  await h.turn();
  await changeSelected(h); // Halloween: 1 October to 2 November
}

/** Opens Settings, changes every choice and saves. */
async function saveEveryChoice(h: AppHarness) {
  await h.press("ok");
  await draftEveryChoice(h);
  await h.press("start");
}

/** Leaves the live scene, which quits the app, and lets the shutdown finish. */
async function quit(h: AppHarness) {
  await h.press("back");
  await h.advance(0);
}

// Moving through the menu.

test("Settings opens on the temperature units, showing the saved choice", async (t) => {
  const h = await openSettings(t);
  assert.deepEqual(h.texts("front"), ["1/9 UNITS", "Fahrenheit"]);
});

test("Settings lists nine items, each numbered and named on the front display", async (t) => {
  const h = await openSettings(t);
  const names = [
    "UNITS",
    "TEXT COLOR",
    "HOLIDAYS",
    "LOCATION",
    "ABOUT",
    "CLOCK",
    "SCENE DEMO",
    "TUTORIAL",
    "RESET SETUP",
  ];
  for (const [i, name] of names.entries()) {
    assert.ok(h.texts("front").includes(`${i + 1}/9 ${name}`), name);
    await h.turn();
  }
});

test("the Settings menu wraps round in both directions", async (t) => {
  const h = await openSettings(t);
  await h.turn(-1);
  assert.ok(h.texts("front").includes("9/9 RESET SETUP"), "back past the first item to the last");
  await h.turn();
  assert.ok(h.texts("front").includes("1/9 UNITS"), "on past the last item to the first");
});

test("the front display shows the value of the item the wheel is on", async (t) => {
  const h = await openSettings(t);
  await h.turn();
  assert.ok(h.texts("front").includes("Orange"));
});

test("an item that opens a page of its own says so on the front display", async (t) => {
  const h = await openSettings(t);
  await h.turn(settingAt("holidays"));
  assert.ok(h.texts("front").includes("Press to open"));
});

test("Back from the location editor returns to the Location item", async (t) => {
  const h = await openSettings(t);
  await h.turn(settingAt("location"));
  await h.press("ok");
  assert.ok(h.texts().includes("FIND YOUR LOCATION"));
  await h.press("back");
  assert.ok(h.texts("front").includes("4/9 LOCATION"));
});

// Editing a choice.

test("pressing the wheel on a choice opens it for editing, as the front display shows", async (t) => {
  const h = await openSettings(t);
  await h.turn();
  await h.press("ok");
  assert.deepEqual(h.texts("front"), ["EDIT TEXT COLOR", "<Orange>"]);
});

test("turning the wheel while editing changes the value either way", async (t) => {
  const h = await openSettings(t);
  await h.turn();
  await h.press("ok");
  await h.turn();
  assert.ok(h.texts("front").includes("<Pink>"), "one on");
  await h.turn(-1);
  assert.ok(h.texts("front").includes("<Orange>"), "and back");
  await h.turn(-1);
  assert.ok(h.texts("front").includes("<Red>"), "and one back from where it started");
});

test("Back while editing puts back the value the choice had before the edit", async (t) => {
  const h = await openSettings(t);
  await h.turn();
  await h.press("ok");
  await h.turn();
  await h.press("back");
  assert.deepEqual(h.texts("front"), ["2/9 TEXT COLOR", "Orange"]);
});

test("an unsaved change is marked in the rear display's heading", async (t) => {
  const h = await openSettings(t);
  await h.turn();
  await changeSelected(h);
  assert.ok(h.texts("back").includes("UNSAVED 2/9"));
});

test("only a completed press acts in Settings: holds, repeats and releases do nothing", async (t) => {
  const h = await openSettings(t);
  for (const action of ["press", "long", "repeat", "release"]) {
    for (const key of ["ok", "start", "back"]) await h.press(key, action);
  }
  assert.deepEqual(h.texts("front"), ["1/9 UNITS", "Fahrenheit"]);
  assert.deepEqual(h.writes, []);
});

test("turning the wheel and selecting never write to flash, however much is changed", async (t) => {
  const h = await launch(t);
  await h.press("ok");
  await draftEveryChoice(h);
  assert.equal(h.writes.length, 0, "wheel and selection must not write flash");
});

/** The value on the front display's lower row. */
const frontValue = (h: AppHarness) =>
  [...h.visible.values()].find((element) => element.id.startsWith("value-front"))!.text;

/**
 * From the top of Settings, edits each choice through every one of its
 * options, back to where it started. Returns each choice's value on the front
 * display before the edit and at its end.
 */
async function everyChoiceFullCircle(h: AppHarness) {
  const seen: [choice: string, before?: string, after?: string][] = [];
  const fullCircle = async (choice: string, options: number) => {
    const before = frontValue(h);
    await h.press("ok");
    for (let i = 0; i < options; i++) await h.turn();
    seen.push([choice, before, frontValue(h)]);
    await h.press("ok");
  };
  await fullCircle("units", 2);
  await h.turn();
  await fullCircle("colour", 3);
  await h.turn(CLOCK - 1);
  await fullCircle("clock", 2);
  await h.turn(settingAt("holidays") - CLOCK);
  await h.press("ok");
  await fullCircle("Christmas", 5);
  await h.turn();
  await fullCircle("Halloween", 5);
  return seen;
}

test("a full turn of the wheel brings each choice back to where it started", async (t) => {
  const h = await openSettings(t);
  for (const [choice, before, after] of await everyChoiceFullCircle(h)) {
    // A colour being edited is shown in brackets.
    assert.equal(after, choice === "colour" ? `<${before}>` : before, choice);
  }
});

test("a full turn of every choice leaves nothing to save", async (t) => {
  const h = await openSettings(t);
  await everyChoiceFullCircle(h);
  assert.ok(h.texts("back").includes("HOLIDAYS 2/2"), "the heading is not marked UNSAVED");
  await h.press("start");
  assert.deepEqual(h.writes, []);
});

// A 12-hour clock is stored as the absence of a clock choice, so a full turn
// of the clock format must come back to exactly what is saved.

/** From the live scene, opens Settings and edits the clock format, which is saved as 12-hour. */
async function editClock(h: AppHarness) {
  await h.press("ok");
  await h.turn(CLOCK);
  await h.press("ok");
}

/**
 * From the live scene, turns the clock format to 24-hour and back to 12-hour,
 * and finishes the edit.
 */
async function clockFullCircle(h: AppHarness) {
  await editClock(h);
  await h.turn();
  await h.turn();
  await h.press("ok");
}

test("a full turn of the clock format leaves Settings with nothing unsaved", async (t) => {
  const h = appHarness(t);
  await h.start();
  await editClock(h);
  await h.turn();
  assert.ok(h.texts("front").includes("24 hour"), "the way round");
  await h.turn();
  await h.press("ok");
  assert.ok(h.texts("back").includes("SETTINGS 6/9"), "the heading is not marked UNSAVED");
});

test("a full turn of the clock format keeps the wheel available for browsing", async (t) => {
  const h = appHarness(t);
  await h.start();
  await clockFullCircle(h);
  assert.deepEqual(h.hints(), ["hint-back-1"]);
  assert.equal(h.onBar("hint-gesture")[0]?.section, "both");
});

for (const [button, key] of [
  ["Start", "start"],
  ["Back", "back"],
]) {
  test(`${button} after a full turn of the clock format writes nothing`, async (t) => {
    const h = appHarness(t);
    await h.start();
    await clockFullCircle(h);
    await h.press(key);
    assert.deepEqual(h.writes, []);
  });
}

// Leaving without saving.

test("leaving Settings without saving leaves storage exactly as it was, keys the app does not use included", async (t) => {
  const h = appHarness(t, {
    stored: [
      ["display-v1", JSON.stringify({ units: "f", ink: "orange", christmas: "off", halloween: "off" })],
      ["start_screen", "settings"],
    ],
  });
  const original = [...h.saved];
  await h.start();
  await h.press("ok");
  await h.press("ok");
  await h.turn();
  assert.ok(h.texts("front").includes("Celsius"), "a change was made");
  await h.press("back");
  await h.press("back");
  assert.deepEqual([...h.saved], original);
  assert.deepEqual(h.writes, []);
});

test("closing Settings asks for the live scene again, once", async (t) => {
  const h = await launch(t);
  assert.equal(h.scenes.length, 1);
  await h.press("ok");
  await h.press("ok");
  await h.turn();
  await h.press("back");
  await h.press("back");
  assert.equal(h.scenes.length, 2);
});

test("closing Settings covers the scene before choosing it, saying it is being painted", async (t) => {
  const h = await launch(t);
  await h.press("ok");
  // Choosing the scene takes about a second on the bar, so the cover is sent first.
  const scenesAtDraw: number[] = [];
  const record = h.draws.push.bind(h.draws);
  h.draws.push = (...items) => {
    scenesAtDraw.push(h.scenes.length);
    return record(...items);
  };
  const first = h.draws.length;
  await h.press("back");
  assert.equal(scenesAtDraw[0], 1);
  assert.equal(h.scenes.length, 2);
  // The cover's own rear already says what it waits for, so the scene's
  // request does not need a second draw to say so.
  const rear = h.draws[first].elements.filter((element) => element.display === "back").map((element) => element.text);
  assert.ok(rear.includes("Painting your scene..."));
});

test("a draft left unsaved is gone when Settings is opened again", async (t) => {
  const h = await launch(t);
  await h.press("ok");
  await draftEveryChoice(h);
  await h.press("back"); // the Holidays page
  await h.press("back"); // Settings, discarding the draft
  await h.press("ok");
  assert.ok(h.texts("front").includes("Fahrenheit"));
});

test("closing Settings without saving leaves the scene as it was", async (t) => {
  const h = await openSettings(t);
  await h.turn();
  await changeSelected(h); // pink text, not saved
  await h.press("back");
  assert.deepEqual(h.scenes.at(-1)!.settings!.clockInk, [255, 130, 0]);
});

// Saving.

test("Start saves every changed choice with one write", async (t) => {
  const h = await launch(t);
  await saveEveryChoice(h);
  assert.deepEqual(h.writes, [PREFERENCES_KEY]);
  assert.deepEqual(JSON.parse(h.saved.get(PREFERENCES_KEY)!), {
    units: "c",
    ink: "pink",
    christmas: "dec20-jan1",
    halloween: "oct1-nov2",
  });
});

test("saved choices reach the scene at once, in one request", async (t) => {
  const h = await launch(t);
  assert.equal(h.scenes.length, 1);
  await saveEveryChoice(h);
  assert.equal(h.scenes.length, 2);
  assert.deepEqual(h.scenes.at(-1)!.settings, {
    units: "c",
    clockFormat: "12",
    clockInk: [255, 64, 200],
    christmasWindow: "dec20-jan1",
    halloweenWindow: "oct1-nov2",
  });
});

test("once Celsius is saved, the rear display reads in Celsius", async (t) => {
  const h = await launch(t);
  await saveEveryChoice(h);
  assert.ok(h.texts("back").some((text) => text.startsWith("5C")));
});

test("Settings opened after a relaunch shows the saved choices", async (t) => {
  const h = await launch(t);
  await saveEveryChoice(h);
  await quit(h);
  await h.start();
  await h.press("ok");
  assert.ok(h.texts("front").includes("Celsius"));
});

test("saving choices that have not changed writes nothing", async (t) => {
  const h = await launch(t);
  await saveEveryChoice(h);
  await h.press("ok");
  await h.press("start");
  assert.deepEqual(h.writes, [PREFERENCES_KEY], "only the first save wrote");
});

test("changing and saving a choice asks nothing of the network, before or after a relaunch", async (t) => {
  const h = appHarness(t);
  await h.start();
  await h.press("ok");
  await changeSelected(h);
  await h.press("start");
  await quit(h);
  await h.start();
  assert.equal(h.fetch.mock.callCount(), 0);
});

/**
 * Each choice: where it sits, the option one step on from the default, and what
 * the scene is told of it.
 */
const CHOICES = [
  { label: "units", position: 0, holiday: false, key: "units", value: "c", scene: "units", expected: "c" },
  {
    label: "colour",
    position: 1,
    holiday: false,
    key: "ink",
    value: "pink",
    scene: "clockInk",
    expected: [255, 64, 200],
  },
  { label: "clock", position: CLOCK, holiday: false, key: "clock", value: "24", scene: "clockFormat", expected: "24" },
  {
    label: "Christmas",
    position: 0,
    holiday: true,
    key: "christmas",
    value: "dec20-jan1",
    scene: "christmasWindow",
    expected: "dec20-jan1",
  },
  {
    label: "Halloween",
    position: 1,
    holiday: true,
    key: "halloween",
    value: "oct1-nov2",
    scene: "halloweenWindow",
    expected: "oct1-nov2",
  },
];

type Choice = (typeof CHOICES)[number];

/** From the live scene, opens Settings and changes `choice` one step on, without saving. */
async function changeChoice(h: AppHarness, choice: Choice) {
  await h.press("ok");
  if (choice.holiday) {
    await h.turn(settingAt("holidays"));
    await h.press("ok");
  }
  await h.turn(choice.position);
  await h.press("ok");
  assert.ok(
    h.texts("front").some((text) => text.startsWith("EDIT ")),
    "editing " + choice.label,
  );
  await h.turn();
}

/** What the latest scene request was told of `choice`. */
const sceneValue = (h: AppHarness, choice: Choice) =>
  (h.scenes.at(-1)!.settings as unknown as Record<string, unknown>)[choice.scene];

for (const choice of CHOICES) {
  test(`only Start saves a changed ${choice.label} choice`, async (t) => {
    const h = appHarness(t);
    await h.start();
    await changeChoice(h, choice);
    assert.deepEqual(h.writes, [], "not by changing it");
    await h.press("start");
    assert.deepEqual(h.writes, ["display-v1"]);
    assert.equal(JSON.parse(h.saved.get("display-v1")!)[choice.key], choice.value);
  });

  test(`a saved ${choice.label} choice reaches the scene at once`, async (t) => {
    const h = appHarness(t);
    await h.start();
    await changeChoice(h, choice);
    await h.press("start");
    assert.deepEqual(sceneValue(h, choice), choice.expected);
  });

  test(`a saved ${choice.label} choice is read back after a relaunch`, async (t) => {
    const h = appHarness(t);
    await h.start();
    await changeChoice(h, choice);
    await h.press("start");
    await quit(h);
    await h.start();
    assert.deepEqual(sceneValue(h, choice), choice.expected);
    assert.deepEqual(h.writes, ["display-v1"], "read, not written again");
    assert.deepEqual(h.errors, []);
  });
}

// A save that fails.

/** The running app after a failed attempt to save every choice. */
async function failedSave(t: TestContext) {
  const h = await launch(t);
  await h.press("ok");
  await draftEveryChoice(h);
  const scenes = h.scenes.length;
  h.failSave();
  await h.press("start");
  return { h, scenes };
}

test("a failed save says so on both displays", async (t) => {
  const { h } = await failedSave(t);
  assert.ok(h.texts("front").includes("NOT SAVED"));
  assert.ok(h.texts("back").includes("Settings could not be saved"));
});

test("a failed save is reported as an error", async (t) => {
  const { h } = await failedSave(t);
  assert.equal(h.errors.length, 1);
});

test("a failed save leaves the scene and storage as they were", async (t) => {
  const { h, scenes } = await failedSave(t);
  assert.equal(h.scenes.length, scenes);
  assert.deepEqual(h.writes, []);
});

test("saving again after a failure writes every choice with one write", async (t) => {
  const { h } = await failedSave(t);
  h.failSave(false);
  await h.press("start");
  assert.deepEqual(h.writes, [PREFERENCES_KEY]);
  assert.deepEqual(JSON.parse(h.saved.get(PREFERENCES_KEY)!), {
    units: "c",
    ink: "pink",
    christmas: "dec20-jan1",
    halloween: "oct1-nov2",
  });
});

// While the first weather download is still on its way.

test("the units can be edited and saved while the first weather download is still pending", async (t) => {
  const h = appHarness(t);
  h.fetchWeather.mock.mockImplementation(() => deferred<LiveWeather>().promise);
  await h.start();
  await h.press("ok");
  await h.press("ok");
  assert.ok(h.texts("front").includes("EDIT UNITS"));
  await h.turn();
  await h.press("start");
  assert.equal(JSON.parse(h.saved.get("display-v1")!).units, "c");
});

test("weather that arrives after a save is shown in the saved units", async (t) => {
  const h = appHarness(t);
  const pending = deferred<LiveWeather>();
  h.fetchWeather.mock.mockImplementation(() => pending.promise);
  await h.start();
  await h.press("ok");
  await changeSelected(h);
  await h.press("start");
  pending.resolve(weather());
  await h.advance(0);
  assert.equal(h.scenes.at(-1)!.settings!.units, "c");
  assert.deepEqual(h.writes, ["display-v1"]);
});

// Visits to the location editor, which saves a place on its own.

test("a visit to the location editor keeps the unsaved choices", async (t) => {
  const h = await openSettings(t);
  await h.turn();
  await changeSelected(h); // pink text, not saved
  await h.turn(settingAt("location") - 1);
  await h.press("ok");
  assert.ok(h.texts("front").includes("WORLD SEARCH"), "the location editor is open");
  await h.press("back");
  await h.turn(-2);
  assert.ok(h.texts("front").includes("Pink"));
});

/**
 * The running app back in Settings after saving Tallinn as the place, with pink
 * text chosen but not saved.
 */
async function placeSavedFromSettings(t: TestContext) {
  const h = await openSettings(t);
  await h.turn();
  await changeSelected(h); // pink text, not saved
  await h.turn(settingAt("location") - 1);
  await h.press("ok");
  await h.press("ok");
  await typeQuery(h, "TAL");
  h.fetch.mock.mockImplementation(async () => new Response(JSON.stringify({ results: [TALLINN] })));
  await h.press("start");
  await h.press("ok");
  await h.press("ok");
  return h;
}

test("the message that a place was saved clears when the wheel moves", async (t) => {
  const h = await placeSavedFromSettings(t);
  await h.turn(-1);
  assert.ok(h.texts("front").includes("3/9 HOLIDAYS"));
});

test("saving a place from Settings writes the place alone, keeping the unsaved choices", async (t) => {
  const h = await placeSavedFromSettings(t);
  await h.turn(-2);
  assert.ok(h.texts("front").includes("Pink"));
  assert.deepEqual(h.writes, ["location-v1"]);
});

test("closing Settings after saving a place keeps the new place", async (t) => {
  const h = await placeSavedFromSettings(t);
  await h.press("back");
  assert.notEqual(h.saved.get("location-v1"), JSON.stringify(PLACE));
  assert.equal(JSON.parse(h.saved.get("location-v1")!).country, "EE");
});

test("closing Settings after saving a place drops the choices left unsaved", async (t) => {
  const h = await placeSavedFromSettings(t);
  await h.press("back");
  assert.deepEqual(h.scenes.at(-1)!.settings!.clockInk, [255, 130, 0]);
});
