// SPDX-License-Identifier: GPL-2.0-or-later
// The weather in words, for the rear display. There is one wording, taken from
// the readings a scene is drawn from, so the words never name a sky the scene
// does not show.
import { CLOUD_COVER } from "../model/scene.ts";
import type { SceneWeather } from "../model/scene.ts";
import { FREEZING_RAIN_WORDS } from "./wmo.ts";

/**
 * The weather a scene shows, in words. `coded` is the forecast model's word for
 * the same moment. It is kept only where the scene's rain is freezing rain,
 * which the scene's own readings do not tell from rain.
 */
export function skyWords(weather: SceneWeather, coded?: string): string {
  if (weather.thunder) return "Thunderstorms";
  if (weather.rain && weather.snow) return "Rain and snow";
  if (weather.snow) return "Snow";
  if (weather.rain) return coded === FREEZING_RAIN_WORDS ? coded : "Rain";
  if (weather.fog) return "Fog";
  if (weather.obscuration) return weather.obscuration[0].toUpperCase() + weather.obscuration.slice(1);
  if (weather.cloud_frac >= CLOUD_COVER.overcast) return "Overcast";
  if (weather.cloud_frac >= CLOUD_COVER.mostly) return "Mostly cloudy";
  if (weather.cloud_frac > CLOUD_COVER.some) return "Partly cloudy";
  return "Clear";
}
