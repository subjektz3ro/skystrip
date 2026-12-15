// SPDX-License-Identifier: GPL-2.0-or-later
// The written report: current conditions in words, the outlook for the rest
// of the local day, and how long each page stays up.
import assert from "node:assert/strict";
import test from "node:test";
import { currentReport, todayReport, reportPages, reportDuration } from "../../shared/weather/report.ts";
import { verifiedLocalTime } from "../../shared/location/local-time.ts";
import { HOUR } from "../../shared/util/time.ts";
import type { Hour, WeatherIcon } from "../../shared/model/weather.ts";
import type { SceneWeather } from "../../shared/model/scene.ts";
import type { ReportPage } from "../../shared/weather/report.ts";
import { DEFAULT_PREFERENCES } from "../../shared/model/preferences.ts";
import type { Preferences } from "../../shared/model/preferences.ts";
import { sceneWeather } from "../helpers/scene.ts";
import { clearHours } from "../helpers/weather.ts";

/** 12:15 in Chicago on 29 November 2026. */
const NOW = Date.UTC(2026, 10, 29, 18, 15);
const CHICAGO_STANDARD = -21600;
const CHICAGO_DAYLIGHT = -18000;

/** Twenty-five clear, mild hours, the first being the one in progress at `at`. */
const forecast = (at = NOW) => clearHours(Math.floor(at / HOUR) * HOUR);

interface Outlook {
  at?: number;
  /** How long ago the hours were fetched, in milliseconds. */
  age?: number;
  zone?: string | null;
  offset?: number;
  preferences?: Preferences;
}

/** The outlook page for `hours` in Chicago, fetched just now unless `age` says otherwise. */
function outlook(hours: Hour[], options: Outlook = {}) {
  const at = options.at ?? NOW;
  return todayReport({
    hours,
    fetchedAt: at - (options.age ?? 0),
    now: at,
    localTime: (moment: number) =>
      verifiedLocalTime(
        options.zone === undefined ? "America/Chicago" : options.zone,
        options.offset ?? CHICAGO_STANDARD,
        at,
        moment,
      ),
    preferences: options.preferences ?? DEFAULT_PREFERENCES,
  });
}

/** Makes hours `first` up to `end` wet at an 80% chance: rain, or snow. */
function wet(hours: Hour[], first: number, end: number, snow = false) {
  for (let i = first; i < end; i++) {
    hours[i].scene = sceneWeather({ rain: !snow, snow });
    hours[i].rainChance = 80;
  }
}

/** Showers at 2PM and 7PM, then snow from midnight on. */
function showeryDay() {
  const hours = forecast();
  wet(hours, 2, 4);
  wet(hours, 7, 8);
  wet(hours, 12, 25, true);
  return outlook(hours);
}

test("a forecast that reaches local midnight is headed REST OF TODAY", () => {
  assert.equal(showeryDay().heading, "REST OF TODAY");
});

test("two showers hours apart are listed separately, each with its peak chance", () => {
  const page = showeryDay();
  assert.ok(page.lines.includes("Rain 2PM-4PM (80%)"), "the afternoon shower");
  assert.ok(page.lines.includes("Rain 7PM-8PM (80%)"), "the evening shower");
});

test("snow that starts at local midnight is not part of today", () => {
  assert.ok(!showeryDay().summary.includes("Snow"));
});

test("an outlook with wet hours says its percentages are peak hourly chances", () => {
  assert.ok(showeryDay().summary.includes("peak hourly chance"));
});

/** The outlook for rain from 2PM, one hour at each of these chances of precipitation. */
function rainFrom2PM(...chances: number[]) {
  const hours = forecast();
  wet(hours, 2, 2 + chances.length);
  chances.forEach((chance, i) => {
    hours[2 + i].rainChance = chance;
  });
  return outlook(hours);
}

test("a wet spell is reported with the highest hourly chance within it, not its first hour's", () => {
  assert.equal(rainFrom2PM(40, 90, 60).lines[0], "Rain 2PM-5PM (90%)");
});

/** A 30% chance now, snow at 3PM, a 30 mph wind at 6PM and freezing by 11PM. */
function changeableDay() {
  const hours = forecast();
  hours[0].rainChance = 30;
  wet(hours, 3, 5, true);
  hours[6].windKmh = 48.28032;
  hours[11].tempC = 0;
  return hours;
}

test("a chance of precipitation in the hour in progress is reported from now", () => {
  assert.ok(outlook(changeableDay()).lines.includes("Precip now-1PM (30%)"));
});

test("hours of snow are reported as snow", () => {
  assert.ok(outlook(changeableDay()).lines.includes("Snow 3PM-5PM (80%)"));
});

test("a strong wind is reported with the hour it peaks", () => {
  assert.ok(outlook(changeableDay()).lines.includes("Wind to 30 mph 6PM"));
});

test("a fall of five degrees or more by the last hour is reported as cooling", () => {
  assert.ok(outlook(changeableDay()).lines.includes("Cooling to 32F by 11PM"));
});

/**
 * The outlook's line on temperature when its last hour, 11PM, is `change`
 * degrees warmer than the hour in progress.
 */
function temperatureLine(change: number) {
  const hours = forecast();
  hours[11].tempC += change;
  return outlook(hours).lines.find((line) => /^(?:Cooling|Warming|Temps) /.test(line));
}

test("a fall of exactly five degrees by the last hour is reported as cooling, and a smaller one as the range", () => {
  assert.equal(temperatureLine(-5), "Cooling to 41F by 11PM", "five degrees");
  assert.equal(temperatureLine(-4.9), "Temps 41F to 50F", "4.9 degrees");
});

test("a rise of exactly five degrees by the last hour is reported as warming, and a smaller one as the range", () => {
  assert.equal(temperatureLine(5), "Warming to 59F by 11PM", "five degrees");
  assert.equal(temperatureLine(4.9), "Temps 50F to 59F", "4.9 degrees");
});

test("the outlook has at most five lines", () => {
  assert.equal(outlook(changeableDay()).lines.length, 5);
});

test("with metric units the outlook gives wind in km/h and temperature in Celsius", () => {
  const metric = outlook(changeableDay(), { preferences: { ...DEFAULT_PREFERENCES, units: "c" } });
  assert.ok(metric.summary.includes("Wind to 48 km/h"), "wind");
  assert.ok(metric.summary.includes("Cooling to 0C"), "temperature");
});

/** The outlook for a forecast with its fourth hour missing. */
const withoutFourth = () => outlook(forecast().filter((_, i) => i !== 3));

test("a missing hour ends the outlook there", () => {
  assert.equal(withoutFourth().heading, "FORECAST TO 3PM");
});

test("an outlook cut short by a missing hour says later hours are unavailable", () => {
  assert.ok(withoutFourth().summary.includes("Later hours unavailable"));
});

test("an hour that appears twice ends the outlook just before it", () => {
  const hours = forecast();
  assert.equal(outlook([...hours, hours[3]]).heading, "FORECAST TO 3PM");
});

test("a forecast older than two hours gives no outlook", () => {
  assert.ok(outlook(forecast(), { age: 3 * HOUR }).summary.includes("unavailable"));
});

test("without the hour in progress there is no outlook", () => {
  assert.ok(outlook(forecast().slice(1)).summary.includes("unavailable"));
});

test("an hour with no precipitation chance is reported as unknown, not as dry", () => {
  const hours = forecast();
  hours[3].rainChance = null;
  assert.ok(outlook(hours).summary.includes("Precip chance unavailable"));
  assert.ok(!outlook(hours).summary.includes("Mostly dry"));
});

test("without a time zone the outlook says local time is unavailable", () => {
  assert.ok(outlook(forecast(), { zone: null }).summary.includes("Local time unavailable"));
});

/** Three showers, the last of them a thunderstorm at 8PM. */
function stormAfterShowers() {
  const hours = forecast();
  wet(hours, 1, 2);
  wet(hours, 3, 4);
  wet(hours, 8, 9);
  hours[8].scene!.thunder = true;
  return outlook(hours);
}

test("a late thunderstorm is reported even after two earlier showers", () => {
  assert.ok(stormAfterShowers().summary.includes("Storms 8PM-9PM"));
});

test("an outlook that leaves a wet window out points to the wheel for more", () => {
  assert.ok(stormAfterShowers().summary.includes("More changes"));
});

test("the day the clocks fall back runs to its twenty-fifth local hour", () => {
  const at = Date.UTC(2026, 10, 1, 5, 15); // 00:15 local, before the change.
  const hours = forecast(at);
  wet(hours, 24, 25);
  const page = outlook(hours, { at, offset: CHICAGO_DAYLIGHT });
  assert.equal(page.heading, "REST OF TODAY");
  assert.ok(page.summary.includes("Rain 11PM-midnight (80%)"));
});

test("fifteen minutes before midnight, tomorrow's rain is not in today's outlook", () => {
  const late = Date.UTC(2026, 10, 30, 5, 45);
  const hours = forecast(late);
  wet(hours, 1, 25);
  assert.ok(outlook(hours, { at: late }).summary.includes("Mostly dry"));
  assert.ok(!outlook(hours, { at: late }).summary.includes("80%"));
});

// Days whose last local hour is easy to get wrong: each starts at 00:15 local.
const AWKWARD_DAYS = [
  ["spring DST", Date.UTC(2026, 2, 8, 6, 15), 23, CHICAGO_STANDARD],
  ["leap day", Date.UTC(2028, 1, 29, 6, 15), 24, CHICAGO_STANDARD],
  ["month end", Date.UTC(2026, 3, 30, 5, 15), 24, CHICAGO_DAYLIGHT],
  ["year end", Date.UTC(2026, 11, 31, 6, 15), 24, CHICAGO_STANDARD],
] as const;

for (const [name, at, dayHours, offset] of AWKWARD_DAYS) {
  /** Rain in the day's last local hour, then a certain thunderstorm in tomorrow's first. */
  const lastHourRain = () => {
    const hours = forecast(at);
    wet(hours, dayHours - 1, dayHours);
    hours[dayHours].scene!.thunder = true;
    hours[dayHours].rainChance = 100;
    return outlook(hours, { at, offset });
  };

  test("rest of today includes the last local hour at " + name, () => {
    const page = lastHourRain();
    assert.equal(page.heading, "REST OF TODAY");
    assert.ok(page.lines.includes("Rain 11PM-midnight (80%)"));
  });

  test("rest of today excludes tomorrow's first hour at " + name, () => {
    const page = lastHourRain();
    assert.ok(!page.summary.includes("Storms"));
    assert.ok(!page.summary.includes("100%"));
  });
}

// Provider hours fall at :30 or :45 UTC in these zones.
const FRACTIONAL_ZONES = [
  ["Asia/Kolkata", 19800],
  ["Asia/Kathmandu", 20700],
] as const;

for (const [zone, offset] of FRACTIONAL_ZONES) {
  test("rest of today runs through local midnight in a zone on a fractional offset: " + zone, () => {
    const now = Date.UTC(2026, 10, 29, 12, 12);
    const first = Math.floor((now + offset * 1000) / HOUR) * HOUR - offset * 1000;
    const page = outlook(
      clearHours(first, 25, () => ({ tempC: 20 })),
      { at: now, zone, offset, preferences: { ...DEFAULT_PREFERENCES, clock: "24" } },
    );
    assert.equal(page.heading, "REST OF TODAY");
    assert.ok(page.lines.includes("Through midnight"), page.lines.join(" | "));
  });
}

/** Both report pages for a clear day in Chicago when there is no current reading. */
function pagesWithoutReading() {
  return reportPages({
    obs: null,
    weather: null,
    hours: forecast(),
    fetchedAt: NOW,
    now: NOW,
    localTime: (at: number) => verifiedLocalTime("America/Chicago", CHICAGO_STANDARD, NOW, at),
    preferences: DEFAULT_PREFERENCES,
  });
}

test("without a current reading the first page says current weather is unavailable", () => {
  assert.ok(pagesWithoutReading()[0].summary.includes("unavailable"));
});

test("without a current reading the outlook page is still given", () => {
  assert.ok(pagesWithoutReading()[1].summary.includes("Mostly dry"));
});

test("the outlook page stays up long enough for its summary to scroll past", () => {
  const page = pagesWithoutReading()[1];
  assert.ok(reportDuration(page) >= 1500 + ((page.summary.length * 8 + 72) * 60000) / 1400);
});

const pageSaying = (summary: string): ReportPage => ({
  icon: "unknown",
  heading: "CURRENT WEATHER",
  lines: [],
  summary,
});

test("a page stays up for at least twelve seconds", () => {
  assert.equal(reportDuration(pageSaying("")), 12_000, "no summary");
  assert.equal(reportDuration(pageSaying("Mostly dry.")), 12_000, "a short summary");
});

test("a page stays up longer when its summary takes longer to scroll past", () => {
  // The front display is 72 pixels wide, a character at most 8, and text
  // scrolls at 1400 pixels a minute.
  const long = "x".repeat(100);
  assert.equal(reportDuration(pageSaying(long)), Math.ceil(1500 + ((100 * 8 + 72) * 60_000) / 1400));
  assert.ok(reportDuration(pageSaying(long + long)) > reportDuration(pageSaying(long)));
});

/** A current reading of 10 C, and a smoky scene with a 10 mph westerly. */
function smokyReading() {
  return {
    obs: { at: NOW, tempC: 10, feelsC: 8, description: "Clear" },
    weather: sceneWeather({ temp_c: 10, wind_kmh: 16.09344, wind_dir: 270, obscuration: "smoke" }),
  };
}

test("the current report gives temperature, what is in the air and the wind, in the chosen units", () => {
  const { obs, weather } = smokyReading();
  const report = currentReport(obs, weather, DEFAULT_PREFERENCES, NOW)!;
  assert.equal(report.summary, "NOW: 50F, feels 46F. Smoke. Wind W 10 mph.");
});

test("the current report calls freezing rain by its name", () => {
  const obs = { at: NOW, tempC: -1, feelsC: -5, description: "Freezing rain" };
  const report = currentReport(obs, sceneWeather({ temp_c: -1, cloud_frac: 1, rain: true }), DEFAULT_PREFERENCES, NOW)!;
  assert.equal(report.description, "Freezing rain");
});

test("with metric units the current report gives wind in km/h", () => {
  const { obs, weather } = smokyReading();
  assert.equal(currentReport(obs, weather, { ...DEFAULT_PREFERENCES, units: "c" }, NOW)!.wind, "Wind W 16 km/h");
});

test("a reading older than two hours gives no current report", () => {
  const { obs, weather } = smokyReading();
  assert.equal(currentReport(obs, weather, DEFAULT_PREFERENCES, NOW + 3 * HOUR), null);
});

test("without scene weather there is no current report", () => {
  assert.equal(currentReport(smokyReading().obs, null, DEFAULT_PREFERENCES, NOW), null);
});

// The symbol is chosen from structured weather, not the provider's prose.
const SYMBOL_CASES: [string, Partial<SceneWeather>, WeatherIcon][] = [
  ["clear sky", { cloud_frac: 0.1 }, "clear"],
  ["some cloud", { cloud_frac: 0.11 }, "partly"],
  ["mostly cloudy", { cloud_frac: 0.55 }, "cloud"],
  ["fog", { fog: true }, "fog"],
  ["smoke", { obscuration: "smoke" }, "fog"],
  ["rain", { rain: true }, "rain"],
  ["snow", { snow: true }, "snow"],
  ["mixed precipitation", { rain: true, snow: true }, "mix"],
  ["thunder over rain and snow", { thunder: true, rain: true, snow: true }, "storm"],
];

for (const [name, change, icon] of SYMBOL_CASES) {
  test("the current report's symbol identifies " + name, () => {
    const pages = reportPages({
      obs: smokyReading().obs,
      weather: sceneWeather(change),
      hours: forecast(),
      fetchedAt: NOW,
      now: NOW,
      localTime: () => ({ offset: CHICAGO_STANDARD, utc: false }),
      preferences: DEFAULT_PREFERENCES,
    });
    assert.equal(pages[0].icon, icon);
  });
}

test("today's symbol gives a late storm priority over earlier rain", () => {
  assert.equal(stormAfterShowers().icon, "storm");
});

test("today's symbol ignores weather beyond midnight and beyond a forecast gap", () => {
  const hours = forecast();
  hours[12].scene!.thunder = true;
  assert.equal(outlook(hours).icon, "partly", "tomorrow's storm stays out");
  hours[6].scene!.snow = true;
  assert.equal(outlook(hours.filter((_, i) => i !== 3)).icon, "partly", "the outlook stops before the snow");
  assert.equal(outlook(hours).icon, "snow", "snow within today's covered hours is shown");
});

test("an unspecified precipitation chance gets its own symbol, without claiming rain", () => {
  const hours = forecast();
  hours[1].rainChance = 19;
  assert.equal(outlook(hours).icon, "partly");
  hours[1].rainChance = 20;
  assert.equal(outlook(hours).icon, "precip");
  assert.ok(outlook(hours).summary.includes("Precip 1PM-2PM (20%)"));
});

test("unavailable reports have a neutral symbol", () => {
  assert.equal(pagesWithoutReading()[0].icon, "unknown");
  assert.equal(outlook(forecast(), { age: 3 * HOUR }).icon, "unknown");
  assert.equal(outlook(forecast(), { zone: null }).icon, "unknown");
  assert.equal(outlook(forecast().slice(1)).icon, "unknown");
});
