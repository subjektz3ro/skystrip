// SPDX-License-Identifier: GPL-2.0-or-later
// Scene demo: a showcase of what the scenes can show, for when the real sky is
// uneventful. Every preset is ordinary scene input, so it plays the same
// packaged animations real conditions would.
import { ICE_MEAN_C } from "../model/foliage.ts";
import { DEFAULT_PREFERENCES } from "../model/preferences.ts";
import { MOON_PHASE_SCALE } from "../model/scene.ts";
import type { SceneInput, SceneName, SceneSettings, SceneWeather } from "../model/scene.ts";

export interface DemoPreset {
  /** Shown on the front while turning; at most twelve characters. */
  title: string;
  /** Shown on the rear display. */
  label: string;
  /** Local date and time the scene is set at: month is 0-11. */
  month: number;
  day: number;
  hour: number;
  /** Height of the sun above the horizon, in degrees. */
  sun: number;
  /** Whether a full moon is up. */
  moon?: boolean;
  /** How far the moon is between rising (0) and setting (1); mid-sky when left out. */
  moonArc?: number;
  /** The day's average temperature, which decides the season's look. */
  dayMeanC: number;
  /** Rain has only just stopped. */
  afterRain?: boolean;
  /** The country whose national day the preset falls on. */
  country?: string;
  weather: Partial<SceneWeather>;
}

const CALM: SceneWeather = {
  cloud_frac: 0.1,
  rain: false,
  rain_tier: 0,
  snow: false,
  thunder: false,
  severe: false,
  wind_kmh: 6,
  wind_dir: 270,
  temp_c: 22,
  humidity: 50,
  visibility_m: 16000,
  snow_depth_m: 0,
  fog: false,
  obscuration: "",
};

export const DEMO_PRESETS: DemoPreset[] = [
  { title: "SUNNY DAY", label: "Sunny summer day", month: 6, day: 15, hour: 13, sun: 60, dayMeanC: 22, weather: {} },
  {
    title: "HEAT WAVE",
    label: "Heat wave",
    month: 6,
    day: 25,
    hour: 15,
    sun: 55,
    dayMeanC: 31,
    weather: { cloud_frac: 0, temp_c: 38, humidity: 20, wind_kmh: 4 },
  },
  {
    title: "SUNSET",
    label: "Summer sunset",
    month: 6,
    day: 15,
    hour: 19,
    sun: 1,
    dayMeanC: 22,
    weather: { cloud_frac: 0.45, temp_c: 19 },
  },
  {
    // The sun 12 degrees down: the first step at which the stars are drawn.
    title: "NIGHTFALL",
    label: "First stars, moonrise",
    month: 6,
    day: 15,
    hour: 21,
    sun: -12,
    moon: true,
    moonArc: 0.1,
    dayMeanC: 22,
    weather: { cloud_frac: 0, temp_c: 19 },
  },
  {
    title: "MOONLIT",
    label: "Clear night, full moon",
    month: 6,
    day: 15,
    hour: 23,
    sun: -18,
    moon: true,
    dayMeanC: 22,
    weather: { cloud_frac: 0, temp_c: 17 },
  },
  {
    title: "SPRING RAIN",
    label: "Spring rain",
    month: 4,
    day: 10,
    hour: 15,
    sun: 30,
    dayMeanC: 13,
    weather: { cloud_frac: 0.8, rain: true, rain_tier: 1, wind_kmh: 15, temp_c: 12, humidity: 85 },
  },
  {
    // At dusk, because a strike lights the scene only once the sun is down.
    title: "STORM",
    label: "Thunderstorm at dusk",
    month: 6,
    day: 15,
    hour: 20,
    sun: -6,
    dayMeanC: 22,
    weather: { cloud_frac: 1, rain: true, rain_tier: 2, thunder: true, wind_kmh: 45, temp_c: 18, humidity: 90 },
  },
  {
    title: "RAINBOW",
    label: "After the rain",
    month: 4,
    day: 20,
    hour: 18,
    sun: 14,
    dayMeanC: 16,
    afterRain: true,
    weather: { cloud_frac: 0.45, temp_c: 15, humidity: 80 },
  },
  {
    title: "FOG",
    label: "Foggy morning",
    month: 9,
    day: 12,
    hour: 8,
    sun: 6,
    dayMeanC: 9,
    weather: { cloud_frac: 0.8, fog: true, visibility_m: 300, humidity: 99, temp_c: 7, wind_kmh: 2 },
  },
  {
    title: "AUTUMN WIND",
    label: "Windy autumn day",
    month: 9,
    day: 20,
    hour: 15,
    sun: 30,
    dayMeanC: 9,
    weather: { cloud_frac: 0.2, wind_kmh: 30, temp_c: 10 },
  },
  {
    title: "SNOWFALL",
    label: "Snowy winter day",
    month: 0,
    day: 15,
    hour: 14,
    sun: 14,
    dayMeanC: -4,
    weather: { cloud_frac: 1, snow: true, snow_depth_m: 0.12, temp_c: -4, humidity: 85 },
  },
  {
    title: "BLIZZARD",
    label: "Snowstorm, strong wind",
    month: 0,
    day: 15,
    hour: 15,
    sun: 8,
    dayMeanC: -8,
    weather: { cloud_frac: 1, snow: true, snow_depth_m: 0.4, wind_kmh: 55, wind_dir: 300, temp_c: -9, humidity: 90 },
  },
  {
    title: "WINTER NIGHT",
    label: "Deep snow, cold night",
    month: 0,
    day: 15,
    hour: 21,
    sun: -18,
    moon: true,
    dayMeanC: -8,
    weather: { cloud_frac: 0.2, snow_depth_m: 0.4, temp_c: -9 },
  },
  {
    title: "HALLOWEEN",
    label: "Halloween night",
    month: 9,
    day: 31,
    hour: 20,
    sun: -12,
    dayMeanC: 8,
    weather: { cloud_frac: 0.45, wind_kmh: 12, temp_c: 7 },
  },
  {
    title: "CHRISTMAS",
    label: "Christmas Eve",
    month: 11,
    day: 24,
    hour: 19,
    sun: -12,
    dayMeanC: -3,
    weather: { cloud_frac: 0.8, snow: true, snow_depth_m: 0.12, temp_c: -3 },
  },
  {
    title: "FIREWORKS",
    label: "National day fireworks",
    country: "US",
    month: 6,
    day: 4,
    hour: 22,
    sun: -20,
    dayMeanC: 24,
    weather: { cloud_frac: 0.1, temp_c: 22 },
  },
];

/** A mid-latitude northern place, so each preset's season is the one it names. */
const DEMO_LATITUDE = 45;
const DEMO_YEAR = 2026;
const FULL_MOON = MOON_PHASE_SCALE / 2;
/** The height, in degrees, of a preset's moon at mid-sky. */
const MOON_HEIGHT = 40;

/** Where a preset's moon stands: below the horizon, or along its arc, highest at mid-sky. */
function demoMoon(preset: DemoPreset): SceneInput["environment"]["lunar"] {
  const arc = preset.moonArc ?? 0.5;
  const elevation = preset.moon ? MOON_HEIGHT * Math.sin(Math.PI * arc) : -30;
  return { elevation, horizon: 0.125, arc };
}

/** The scene input for one preset. It is marked as a preview, so the clock is frozen and tinted. */
export function demoInput(preset: DemoPreset, scene: SceneName, settings: SceneSettings): SceneInput {
  return {
    scene,
    latitude: DEMO_LATITUDE,
    seed: 0,
    weather: { ...CALM, ...preset.weather },
    dayMeanC: preset.dayMeanC,
    // A preset as cold as a lake-freezing week shows the lake frozen.
    frozen: preset.dayMeanC <= ICE_MEAN_C,
    // Holiday presets show their decorations whatever the saved choice is: the
    // default windows include both presets' dates.
    settings: {
      ...settings,
      christmasWindow: DEFAULT_PREFERENCES.christmas,
      halloweenWindow: DEFAULT_PREFERENCES.halloween,
    },
    preview: true,
    afterRain: preset.afterRain,
    country: preset.country,
    environment: {
      timestamp: Date.UTC(DEMO_YEAR, preset.month, preset.day, preset.hour),
      utcOffsetSeconds: 0,
      solarElevation: preset.sun,
      moonPhase: FULL_MOON,
      lunar: demoMoon(preset),
      eclipse: null,
    },
  };
}
