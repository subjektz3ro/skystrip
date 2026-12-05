// SPDX-License-Identifier: GPL-2.0-or-later
// The weather the live scene shows, merged from the forecast model and the
// nearest station. Each source expires on its own, so an old airport report
// cannot outlive a fresh local model.
import { fresh } from "../model/weather.ts";
import type { ModelSnapshot } from "./open-meteo.ts";
import type { SceneWeather } from "../model/scene.ts";
import type { StationSnapshot } from "./station.ts";

/**
 * The scene for right now, or null without a fresh model reading. A fresh
 * station report supplies phenomena, cloud and wind; the model keeps the
 * temperature for the exact place, and the settled snow.
 */
export function liveScene(
  model: ModelSnapshot | null,
  station: StationSnapshot | null,
  now: number,
): SceneWeather | null {
  if (!model?.scene || !fresh(model.at, now)) return null;
  if (!station || !fresh(station.at, now)) return { ...model.scene };
  return { ...model.scene, ...station.updates, temp_c: model.scene.temp_c };
}
