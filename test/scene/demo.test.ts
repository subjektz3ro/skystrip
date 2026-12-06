// SPDX-License-Identifier: GPL-2.0-or-later
// Demo weather: every preset is ordinary scene input, so each is checked by
// what the planner makes of it.
import assert from "node:assert/strict";
import test from "node:test";
import { packagedAsset } from "../../shared/scene/catalog.ts";
import { demoInput, DEMO_PRESETS } from "../../shared/scene/demo.ts";
import { DEFAULT_SCENE_SETTINGS } from "../../shared/model/preferences.ts";
import { planScene } from "../../shared/scene/plan.ts";
import { SCENES } from "../../shared/scene/scenes.ts";
import { inputFor, layerIds, planned, preset } from "../helpers/scene.ts";

test("every demo preset's title fits the front display", () => {
  for (const preset of DEMO_PRESETS) assert.ok(preset.title.length <= 12, preset.title);
});

test("every demo preset has packaged artwork in every scene", () => {
  for (const preset of DEMO_PRESETS) {
    for (const scene of SCENES) {
      // planScene throws when a layer it picks was never packaged.
      assert.doesNotThrow(() => planScene(demoInput(preset, scene, DEFAULT_SCENE_SETTINGS)), preset.title);
    }
  }
});

test("demo presets show what they are named for", () => {
  const shown: [title: string, scene: (typeof SCENES)[number], layer: string][] = [
    ["STORM", "skyline", "layer-rain"],
    ["SNOWFALL", "house", "layer-snow"],
    ["FOG", "forest", "layer-fog"],
    ["AUTUMN WIND", "grove", "layer-leaves"],
    ["MOONLIT", "house", "layer-moon"],
    ["HALLOWEEN", "house", "layer-pumpkin"],
    ["CHRISTMAS", "house", "layer-roof"],
  ];
  for (const [title, scene, layer] of shown) {
    assert.ok(layerIds(inputFor(title, scene)).includes(layer), `${title} in ${scene} shows ${layer}`);
  }
});

test("the sunny day preset has no rain", () => {
  assert.ok(!layerIds(inputFor("SUNNY DAY", "house")).includes("layer-rain"));
});

test("the blizzard preset's snow is driven as a blizzard", () => {
  const blizzard = planned(inputFor("BLIZZARD", "forest"), "snow")!;
  // Snow driven rightward at blizzard strength is drive step 3 of the catalog's snowfall table.
  assert.deepEqual(
    { path: blizzard.path, section: blizzard.section },
    packagedAsset("s", [0, 3]),
    "the blizzard preset is a blizzard",
  );
});

test("a holiday preset is decorated even when that holiday is turned off in Settings", () => {
  const off = { ...DEFAULT_SCENE_SETTINGS, christmasWindow: "off", halloweenWindow: "off" };
  const demo = planScene(demoInput(preset("CHRISTMAS"), "house", off)).layers.map((l) => l.id);
  assert.ok(demo.includes("layer-roof"), "the Christmas preset is decorated even with Christmas turned off");
});
