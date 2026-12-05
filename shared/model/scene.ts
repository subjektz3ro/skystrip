// SPDX-License-Identifier: GPL-2.0-or-later
// Inputs shared by scene selection and the on-scene clock.
import type { Foliage } from "./foliage.ts";

export type SceneName = "house" | "forest" | "skyline" | "grove" | "lakefront";

/** Field names follow the weather vocabulary of the artwork catalog. */
export interface SceneWeather {
  cloud_frac: number;
  rain: boolean;
  rain_tier: number;
  snow: boolean;
  thunder: boolean;
  severe: boolean;
  wind_kmh: number;
  temp_c: number;
  humidity: number;
  visibility_m: number;
  snow_depth_m: number;
  fog: boolean;
  obscuration: "" | "haze" | "smoke" | "dust" | "ash";
  wind_dir: number | null;
}

/** `SkyEnvironment.moonPhase` runs from 0 up to, not including, this: Astral's scale. */
export const MOON_PHASE_SCALE = 28;

export interface SkyEnvironment {
  timestamp: number;
  utcOffsetSeconds: number;
  solarElevation: number;
  /** On Astral's scale of 0 to `MOON_PHASE_SCALE`, not lunar-age days. */
  moonPhase: number;
  lunar: { elevation: number; horizon: number; arc: number };
  eclipse: null | { in_umbra: boolean; umbra_dx: number; umbra_dy: number; umbra_r: number; obscuration: number };
}

export type Units = "f" | "c";
export type ClockFormat = "12" | "24";

/** Display choices that change what the scene and its clock look like. */
export interface SceneSettings {
  units: Units;
  clockInk: number[];
  clockFormat: ClockFormat;
  christmasWindow: string;
  halloweenWindow: string;
}

export interface SceneInput {
  scene: SceneName;
  /** Selects hemisphere seasons; northern art is used when omitted. */
  latitude?: number;
  /** Chooses between equivalent art variants; changes every ten minutes. */
  seed: number;
  weather: SceneWeather;
  environment: SkyEnvironment;
  settings?: SceneSettings;
  /**
   * Average temperature over the coming day, in degrees Celsius. Decides
   * whether the calendar's winter and autumn really look like one here.
   */
  dayMeanC?: number;
  /** Reconstructed from daily history; shared by live and hourly previews. */
  foliage?: Foliage;
  /** The lakefront's lake has frozen over, from the same history. */
  frozen?: boolean;
  /**
   * True while showing something other than the present: a forecast hour or
   * demo weather. The clock then shows the scene's own time, in its own
   * colour, and chance events of the live sky are left out.
   */
  preview?: boolean;
  /** Rain stopped within the last few minutes. */
  afterRain?: boolean;
  /** ISO country code of the place, for its national day. */
  country?: string;
}

/** Cloud cover, as a fraction of the sky, from which each description applies. */
export const CLOUD_COVER = { some: 0.1, mostly: 0.55, overcast: 0.85 };
