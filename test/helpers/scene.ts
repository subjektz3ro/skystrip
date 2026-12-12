// SPDX-License-Identifier: GPL-2.0-or-later
// The scene fixtures every test starts from, the demo presets as fixtures
// (each is an ordinary scene input), and ways to look a layer up in the plan
// for an input. Each call returns fresh objects, so a test may change what it
// is given.
import assert from "node:assert/strict";
import { demoInput, DEMO_PRESETS } from "../../shared/scene/demo.ts";
import type { DemoPreset } from "../../shared/scene/demo.ts";
import { DEFAULT_SCENE_SETTINGS } from "../../shared/model/preferences.ts";
import { planScene } from "../../shared/scene/plan.ts";
import index from "../../shared/data/catalog-index.json" with { type: "json" };
import type { SceneInput, SceneName, SceneWeather, SkyEnvironment } from "../../shared/model/scene.ts";

/** Fair, mild weather with a light easterly, unless a field is overridden. */
export function sceneWeather(overrides: Partial<SceneWeather> = {}): SceneWeather {
  return {
    cloud_frac: 0.2,
    rain: false,
    rain_tier: 0,
    snow: false,
    thunder: false,
    severe: false,
    wind_kmh: 10,
    wind_dir: 90,
    temp_c: 10,
    humidity: 50,
    visibility_m: 16000,
    snow_depth_m: 0,
    fog: false,
    obscuration: "",
    ...overrides,
  };
}

export type SceneInputOverrides = Partial<Omit<SceneInput, "weather" | "environment">> & {
  weather?: Partial<SceneWeather>;
  environment?: Partial<SkyEnvironment>;
};

/**
 * The house on a cold, windy autumn night under a full moon. Weather and
 * environment overrides replace single fields; everything else is replaced whole.
 */
export function sceneInput(overrides: SceneInputOverrides = {}): SceneInput {
  const { weather, environment, ...rest } = overrides;
  return {
    scene: "house",
    seed: 0,
    ...rest,
    weather: sceneWeather({ rain_tier: 1, wind_kmh: 32, temp_c: 2, ...weather }),
    environment: {
      timestamp: Date.UTC(2026, 9, 20),
      utcOffsetSeconds: 0,
      solarElevation: -18,
      moonPhase: 14,
      lunar: { elevation: 45, horizon: 0.125, arc: 0.5 },
      eclipse: null,
      ...environment,
    },
  };
}

/** The house on Halloween night: cold, windy, under a full moon. */
export const halloweenNight = () => sceneInput({ environment: { timestamp: Date.UTC(2026, 9, 31, 23) } });

/** A dry July night at 45 degrees north, at `temp_c`. */
export function julyNight(scene: SceneName, temp_c: number, change: SceneInputOverrides = {}) {
  return sceneInput({
    scene,
    latitude: 45,
    ...change,
    weather: { temp_c, wind_kmh: 0, ...change.weather },
    environment: { timestamp: Date.UTC(2026, 6, 15, 3), solarElevation: -18, ...change.environment },
  });
}

/** `input` with single weather fields replaced. */
export function withWeather(input: SceneInput, weather: Partial<SceneInput["weather"]>): SceneInput {
  return { ...input, weather: { ...input.weather, ...weather } };
}

/** `input` with single fields of the sky environment replaced. */
export function withEnvironment(input: SceneInput, environment: Partial<SceneInput["environment"]>): SceneInput {
  return { ...input, environment: { ...input.environment, ...environment } };
}

/** The demo preset with this title. */
export function preset(title: string): DemoPreset {
  const found = DEMO_PRESETS.find((candidate) => candidate.title === title);
  assert.ok(found, title);
  return found;
}

/** The scene input for a preset, with any of the preset's or the input's fields replaced. */
export function inputFor(
  title: string,
  scene: SceneName,
  change: Partial<DemoPreset> = {},
  also: Partial<SceneInput> = {},
): SceneInput {
  return { ...demoInput({ ...preset(title), ...change }, scene, DEFAULT_SCENE_SETTINGS), ...also };
}

/** A packaged animation as "path#section", or undefined when there is none. */
export const ref = (asset?: { path: string; section: string }) => asset && asset.path + "#" + asset.section;

/** The planned layer "layer-<name>", or undefined when the plan has none. */
export function planned(input: SceneInput, name: string) {
  return planScene(input).layers.find((candidate) => candidate.id === "layer-" + name);
}

/** The named layer as JSON, or "null" when the plan has none. */
export function layer(input: SceneInput, name: string): string {
  return JSON.stringify(planned(input, name) ?? null);
}

/** Whether the plan for `input` has the named layer. */
export const has = (input: SceneInput, name: string) => layer(input, name) !== "null";

/** The ids of every layer planned for `input`, back to front. */
export const layerIds = (input: SceneInput) => planScene(input).layers.map((candidate) => candidate.id);

/** The light kind of the plan's light layer, such as "lhn" for the House's moonlit night. */
export function lightKind(input: SceneInput): string {
  const light = planned(input, "light");
  assert.ok(light, "every scene has a light layer");
  return lightVariant(light).kind;
}

/** The light block and conditions a light layer was looked up with, such as "lhe", [3, 3, 0, 0]. */
export function lightVariant(asset: { path: string; section: string }): { kind: string; args: number[] } {
  const bank = parseInt(asset.path.slice(-8, -5), 16);
  const id = bank * 64 + parseInt(asset.section, 16);
  for (const [kind, table] of Object.entries(index as Record<string, { d: number[]; o?: number }>)) {
    const size = table.d.reduce((a, b) => a * b, 1);
    if (table.o === undefined || id < table.o || id >= table.o + size) continue;
    let rest = id - table.o;
    const args = table.d.map(() => 0);
    for (let i = table.d.length - 1; i >= 0; i--) {
      args[i] = rest % table.d[i];
      rest = Math.floor(rest / table.d[i]);
    }
    return { kind, args };
  }
  throw new Error("The layer is not in any light block");
}
