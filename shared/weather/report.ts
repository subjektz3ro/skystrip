// SPDX-License-Identifier: GPL-2.0-or-later
// The written report: current conditions, then the outlook for the rest of
// the local day. Built from the same readings the scene uses.
import { FRONT } from "../display/panel.ts";
import { hourLabel, hourRun } from "./forecast.ts";
import type { LocalTime } from "../location/local-time.ts";
import type { SceneHour } from "./forecast.ts";
import { freshForecast, freshObservation, FUTURE_HOURS, WEATHER_ICONS } from "../model/weather.ts";
import { localDay, MINUTE } from "../util/time.ts";
import type { Hour, Observation, WeatherIcon } from "../model/weather.ts";
import { temperature, windSpeed } from "../model/units.ts";
import type { Preferences } from "../model/preferences.ts";
import { CLOUD_COVER } from "../model/scene.ts";
import type { SceneWeather } from "../model/scene.ts";

export interface ReportPage {
  /** Weather identity above the front summary; unknown when the page has no usable data. */
  icon: WeatherIcon;
  /** Rear-panel heading. */
  heading: string;
  /** Rear-panel lines, at most five. */
  lines: string[];
  /** One sentence the front display scrolls. */
  summary: string;
}

interface ReportInput {
  obs: Observation | null;
  weather: SceneWeather | null;
  hours: Hour[];
  /** When `hours` was received. */
  fetchedAt: number;
  now: number;
  /** The place's local time at a moment. */
  localTime: (at: number) => LocalTime;
  preferences: Preferences;
}

const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
/** A chance of precipitation worth mentioning, in percent. */
const NOTABLE_CHANCE = 20;
/** Wind worth mentioning, in km/h. */
const NOTABLE_WIND_KMH = 32;
/** A temperature change over the day worth calling a trend, in degrees Celsius. */
const NOTABLE_CHANGE_C = 5;
const MAX_WINDOWS = 2;
const MAX_LINES = 5;

function weatherIcon(weather: SceneWeather): (typeof WEATHER_ICONS)[number] {
  if (weather.thunder) return "storm";
  if (weather.rain && weather.snow) return "mix";
  if (weather.snow) return "snow";
  if (weather.rain) return "rain";
  if (weather.fog || weather.obscuration) return "fog";
  if (weather.cloud_frac >= CLOUD_COVER.mostly) return "cloud";
  return weather.cloud_frac > CLOUD_COVER.some ? "partly" : "clear";
}

/** Pick from exactly the hours the text covers, giving wet weather priority over fair sky. */
function outlookIcon(rows: SceneHour[]): WeatherIcon {
  let rank = 0;
  for (const hour of rows) {
    rank = Math.max(rank, WEATHER_ICONS.indexOf(weatherIcon(hour.scene)));
    if (hour.rainChance !== null && hour.rainChance >= NOTABLE_CHANCE) {
      rank = Math.max(rank, WEATHER_ICONS.indexOf("precip"));
    }
  }
  return WEATHER_ICONS[rank];
}

function skyDescription(weather: SceneWeather): string {
  if (weather.thunder) return "Thunderstorms";
  if (weather.rain && weather.snow) return "Rain and snow";
  if (weather.snow) return "Snow";
  if (weather.rain) return "Rain";
  if (weather.fog) return "Fog";
  if (weather.obscuration) return weather.obscuration[0].toUpperCase() + weather.obscuration.slice(1);
  if (weather.cloud_frac >= CLOUD_COVER.overcast) return "Overcast";
  if (weather.cloud_frac >= CLOUD_COVER.mostly) return "Mostly cloudy";
  if (weather.cloud_frac > CLOUD_COVER.some) return "Partly cloudy";
  return "Clear";
}

/** Current conditions in words, or null without a fresh reading. */
export function currentReport(
  obs: Observation | null,
  weather: SceneWeather | null,
  preferences: Preferences,
  now: number,
) {
  if (!freshObservation(obs, now) || !weather) return null;
  const description = skyDescription(weather);
  const temp = temperature(weather.temp_c, preferences.units);
  const feelsTemp = obs.feelsC === null ? "" : temperature(obs.feelsC, preferences.units);
  const direction = weather.wind_dir === null ? "" : COMPASS[Math.round(weather.wind_dir / 45) % 8] + " ";
  const wind = `Wind ${direction}${windSpeed(weather.wind_kmh, preferences.units)}`;
  return {
    icon: weatherIcon(weather),
    description,
    temp,
    feels: feelsTemp ? `Feels ${feelsTemp}` : "",
    wind,
    summary: `NOW: ${temp}${feelsTemp ? `, feels ${feelsTemp}` : ""}. ${description}. ${wind}.`,
    ageMinutes: Math.max(0, Math.floor((now - obs.at) / MINUTE)),
  };
}

function currentPage(input: ReportInput): ReportPage {
  const current = currentReport(input.obs, input.weather, input.preferences, input.now);
  if (!current) {
    return {
      icon: "unknown",
      heading: "CURRENT WEATHER",
      lines: ["Current weather unavailable", "Wi-Fi needed. Retrying."],
      summary: "NOW: Current weather unavailable.",
    };
  }
  return {
    icon: current.icon,
    heading: "CURRENT WEATHER",
    lines: [
      current.description,
      current.temp + (current.feels ? "  " + current.feels : ""),
      current.wind,
      `Weather updated ${current.ageMinutes}m ago`,
    ],
    summary: current.summary,
  };
}

function unavailable(why: string, hint = "Wi-Fi needed. Retrying."): ReportPage {
  return { icon: "unknown", heading: "REST OF TODAY", lines: [why, hint], summary: `REST OF TODAY: ${why}.` };
}

/**
 * The run of hours from the one in progress, with no gap or duplicate, that
 * `withinDay` accepts. Empty when the hour in progress is missing.
 */
function hoursFromNow(hours: Hour[], now: number, withinDay: (at: number) => boolean): SceneHour[] {
  const underway = hours.filter((hour) => hour.start <= now && hour.end > now).map((hour) => hour.start);
  if (!underway.length) return [];
  // The hour in progress and every forecast hour after it.
  return hourRun(hours, Math.max(...underway), FUTURE_HOURS + 1, withinDay);
}

/** What is falling in an hour, or "" when it is dry and unlikely to be wet. */
function precipitationKind(hour: SceneHour): string {
  const { scene } = hour;
  if (scene.thunder) return "Storms";
  if (scene.snow) return scene.rain ? "Rain/snow" : "Snow";
  if (scene.rain) return "Rain";
  return hour.rainChance !== null && hour.rainChance >= NOTABLE_CHANCE ? "Precip" : "";
}

interface WetWindow {
  kind: string;
  /** Indices of its first and last hour in the run. */
  first: number;
  last: number;
  /** Highest hourly chance within it, in percent. */
  peak: number | null;
}

/**
 * Consecutive hours of the same precipitation. Kept separate so a morning
 * shower and an evening shower are not reported as an all-day event.
 */
function wetWindows(rows: SceneHour[]): WetWindow[] {
  const windows: WetWindow[] = [];
  let open: WetWindow | null = null;
  rows.forEach((hour, index) => {
    const kind = precipitationKind(hour);
    if (!kind) {
      open = null;
    } else if (!open || kind !== open.kind) {
      open = { kind, first: index, last: index, peak: hour.rainChance };
      windows.push(open);
    } else {
      open.last = index;
      if (hour.rainChance !== null) open.peak = Math.max(open.peak ?? 0, hour.rainChance);
    }
  });
  return windows;
}

/** The outlook from now to local midnight, or as far as the forecast reaches. */
export function todayReport(input: Omit<ReportInput, "obs" | "weather">): ReportPage {
  const { hours, fetchedAt, now, localTime, preferences } = input;
  if (!freshForecast(fetchedAt, now)) return unavailable("Forecast unavailable");
  const localNow = localTime(now);
  if (localNow.utc) return unavailable("Local time unavailable", "Turn: hourly forecast");
  const today = localDay(now, localNow.offset);
  const sameDay = (at: number) => localDay(at, localTime(at).offset) === today;
  const clock = (at: number) => hourLabel(at, localTime(at).offset, { clock: preferences.clock });
  const rows = hoursFromNow(hours, now, sameDay);
  if (!rows.length) return unavailable("Hourly forecast unavailable");

  const outlook: Outlook = { rows, now, preferences, sameDay, clock };
  const last = rows[rows.length - 1];
  // A forecast that stops short of midnight cannot speak for the whole day.
  const complete = !sameDay(last.end);
  const heading = complete ? "REST OF TODAY" : `FORECAST TO ${clock(last.end)}`;
  const wet = wetLines(outlook);
  const wind = windLine(outlook);
  const lines = [...wet.lines, ...(wind ? [wind] : []), temperatureLine(outlook)];
  // The percentages are peak hourly chances, not a chance for the whole day.
  if (!complete) lines.push("Later hours unavailable");
  else if (wet.more) lines.push("More changes: turn wheel");
  else if (wet.windows) lines.push("Percent = peak hourly chance");
  else lines.push("Through local midnight");
  return {
    icon: outlookIcon(rows),
    heading,
    lines: lines.slice(0, MAX_LINES),
    summary: `${heading}: ${lines.join(". ")}.`,
  };
}

/** What the lines of the rest-of-today page are built from. */
interface Outlook {
  /** The hours from the one in progress to the last of today. */
  rows: SceneHour[];
  now: number;
  preferences: Preferences;
  /** Whether a moment is still today, in the place's time. */
  sameDay: (at: number) => boolean;
  /** A moment as the page writes it: "3PM". */
  clock: (at: number) => string;
}

/**
 * A line for each spell of rain, snow or storms, up to `MAX_WINDOWS`; a storm
 * takes precedence over a second ordinary shower. `windows` counts every
 * spell, and `more` is set when some were left out.
 */
function wetLines({ rows, sameDay, clock }: Outlook): { lines: string[]; windows: number; more: boolean } {
  const windows = wetWindows(rows);
  const shown = windows.slice(0, MAX_WINDOWS);
  const storm = windows.find((window) => window.kind === "Storms");
  if (storm && !shown.includes(storm)) shown[MAX_WINDOWS - 1] = storm;
  const lines = shown.map((window) => {
    const from = window.first === 0 ? "now" : clock(rows[window.first].start);
    const end = rows[window.last].end;
    const until = sameDay(end) ? clock(end) : "midnight";
    return `${window.kind} ${from}-${until}${window.peak === null ? "" : ` (${window.peak}%)`}`;
  });
  if (!windows.length) {
    const unknown = rows.some((hour) => hour.rainChance === null);
    lines.push(unknown ? "Precip chance unavailable" : `Mostly dry; rain chance <${NOTABLE_CHANCE}%`);
  }
  return { lines, windows: windows.length, more: windows.length > shown.length };
}

/** The strongest wind of the rest of today, when it is worth a mention. */
function windLine({ rows, now, preferences, clock }: Outlook): string | null {
  const windiest = rows.reduce((best, hour) => ((hour.windKmh ?? -1) > (best.windKmh ?? -1) ? hour : best));
  if (windiest.windKmh === null || windiest.windKmh < NOTABLE_WIND_KMH) return null;
  const when = windiest.start <= now ? "now" : clock(windiest.start);
  return `Wind to ${windSpeed(windiest.windKmh, preferences.units)} ${when}`;
}

/** Where the temperature is heading, or the range it keeps to. */
function temperatureLine({ rows, preferences, clock }: Outlook): string {
  const last = rows[rows.length - 1];
  const change = last.tempC - rows[0].tempC;
  if (Math.abs(change) >= NOTABLE_CHANGE_C) {
    const trend = change < 0 ? "Cooling" : "Warming";
    return `${trend} to ${temperature(last.tempC, preferences.units)} by ${clock(last.start)}`;
  }
  const temperatures = rows.map((hour) => hour.tempC);
  const low = temperature(Math.min(...temperatures), preferences.units);
  return `Temps ${low} to ${temperature(Math.max(...temperatures), preferences.units)}`;
}

/** The report's two pages: now, then the rest of today. */
export function reportPages(input: ReportInput): ReportPage[] {
  return [currentPage(input), todayReport(input)];
}

// The front display scrolls a page's summary once, after a short pause. A
// character is at most 8 pixels wide, and the text must cross the whole front
// display before the page turns.
/** How the firmware is asked to scroll a summary. */
export const SUMMARY_SCROLL = { pixelsPerMinute: 1400, startDelayMs: 500 };
/** A second on top of the start delay, for the request to reach the bar. */
const SCROLL_LEAD_MS = SUMMARY_SCROLL.startDelayMs + 1000;
const MAX_CHARACTER_PIXELS = 8;
const MIN_PAGE_MS = 12000;

/** How long a page stays up: long enough for its summary to scroll past once. */
export function reportDuration(page: ReportPage): number {
  const pixels = page.summary.length * MAX_CHARACTER_PIXELS + FRONT.width;
  return Math.max(MIN_PAGE_MS, Math.ceil(SCROLL_LEAD_MS + (pixels * MINUTE) / SUMMARY_SCROLL.pixelsPerMinute));
}
