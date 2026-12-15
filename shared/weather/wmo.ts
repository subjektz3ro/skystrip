// SPDX-License-Identifier: GPL-2.0-or-later
// The WMO weather codes Open-Meteo reports, and what each means for the scene.

const CLEAR = [0, 1];
const PARTLY_CLOUDY = 2;
const OVERCAST = 3;
const FOG = [45, 48];
const RAIN = [51, 53, 55, 61, 63, 65, 80, 81, 82];
const FREEZING_RAIN = [56, 57, 66, 67];
const SNOW = [71, 73, 75, 77, 85, 86];
const THUNDER = [95, 96, 99];

/** What the model calls rain that freezes where it lands. */
export const FREEZING_RAIN_WORDS = "Freezing rain";

/**
 * The model's own word for a code, or null for an unknown code. The rear
 * display words a reading that has a scene from the scene instead
 * (`weather/words.ts`).
 */
export function describeCode(code: unknown): string | null {
  if (typeof code !== "number") return null;
  if (CLEAR.includes(code)) return "Clear";
  if (code === PARTLY_CLOUDY) return "Partly cloudy";
  if (code === OVERCAST) return "Overcast";
  if (FOG.includes(code)) return "Fog";
  if (SNOW.includes(code)) return "Snow";
  if (FREEZING_RAIN.includes(code)) return FREEZING_RAIN_WORDS;
  if (THUNDER.includes(code)) return "Thunderstorms";
  if (RAIN.includes(code)) return "Rain";
  return null;
}

interface Phenomena {
  /** Liquid or freezing rain, drizzle or showers. */
  rain: boolean;
  snow: boolean;
  thunder: boolean;
  fog: boolean;
}

/** What a code says is falling. Call only with a code `describeCode` accepts. */
export function phenomena(code: number): Phenomena {
  return {
    rain: RAIN.includes(code) || FREEZING_RAIN.includes(code),
    snow: SNOW.includes(code),
    thunder: THUNDER.includes(code),
    fog: FOG.includes(code),
  };
}
