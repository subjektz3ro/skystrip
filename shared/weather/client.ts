// SPDX-License-Identifier: GPL-2.0-or-later
// Fetches the weather for a place: one Open-Meteo request for current
// conditions and the hourly forecast, plus, in the US, the nearest National
// Weather Service station for what a model cannot see, such as smoke or fog.
// Two optional jobs follow a poll: the daily history behind the trees and the
// lake's ice, and, in frost, the hourly record that says what snow still lies.
import { timezoneName } from "../location/names.ts";
import { discardBody, SMALL_RESPONSE_BYTES, smallJson } from "../util/stream.ts";
import { parseModelWeather } from "./open-meteo.ts";
import type { ModelSnapshot } from "./open-meteo.ts";
import { fresh, FUTURE_HOURS } from "../model/weather.ts";
import { parseStation } from "./station.ts";
import type { StationSnapshot } from "./station.ts";
import type { Place } from "../model/place.ts";
import { NWS, NWS_HEADERS, nwsCovers, pointKey } from "./nws.ts";
import { record } from "../util/json.ts";
import { initialFoliage, seasonalMonth, TROPIC, LEAF, BARE } from "../model/foliage.ts";
import type { Foliage } from "../model/foliage.ts";
import { FOLIAGE_DAYS, parseFoliage } from "./foliage.ts";
import { foliageCycle, storedFoliage } from "./foliage-cache.ts";
import type { FoliageStore, SavedFoliage } from "./foliage-cache.ts";
import { DAY, HOUR, MINUTE, localDay } from "../util/time.ts";
import { parseSnowRecord, RECORD_HOURS, RECORD_UP_TO_C, reportedSnow, settle, storedSnow } from "./snow-cover.ts";
import type { ReportedSnow, SnowStore } from "./snow-cover.ts";

const MODEL = "https://api.open-meteo.com/v1/forecast";
const CURRENT =
  "temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,rain,showers,snow_depth,visibility,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m";
const HOURLY =
  "temperature_2m,apparent_temperature,precipitation_probability,weather_code,wind_speed_10m,wind_direction_10m,cloud_cover,relative_humidity_2m,visibility,snow_depth,precipitation";

const SUPERSEDED = "Weather request superseded";

/**
 * A station's latest observation is longer: it repeats every reading with units
 * and quality flags.
 */
const MAX_OBSERVATION_BYTES = 24576;

/** Seven days of hourly times, temperatures and depths come to about 4 KB. */
const MAX_SNOW_RECORD_BYTES = 8192;
/** How often the snow record is read while it is cold enough for snow to lie. */
const SNOW_RECORD_EVERY_MS = HOUR;
/** How soon a record that failed is asked for again. */
const SNOW_RECORD_RETRY_MS = 10 * MINUTE;

/** How long a place's station and coverage are remembered. */
const DISCOVERY_LIFETIME_MS = 24 * HOUR;
/** How soon a failed lookup is tried again. */
const DISCOVERY_RETRY_MS = 5 * MINUTE;

type Service = "NWS" | "Open-Meteo";

class WeatherRequestError extends Error {
  status: number;
  constructor(service: Service, status: number) {
    super(`${service} unavailable (${status})`);
    this.status = status;
  }
}

/** Firmware fetch reports a timeout only through its message. */
export function timedOut(error: unknown): boolean {
  return error instanceof Error && /timeout|timed out/i.test(error.message);
}

/**
 * A size-bounded JSON response from `service`. An HTTP error status throws a
 * `WeatherRequestError`; any other failure throws an Error naming the service.
 */
async function getJson(service: Service, url: string, limit: number): Promise<unknown> {
  // The BUSY device certificate is intentionally absent from these requests.
  try {
    const response = await fetch(url, service === "NWS" ? { headers: NWS_HEADERS } : {});
    if (!response.ok) {
      await discardBody(response);
      throw new WeatherRequestError(service, response.status);
    }
    return await smallJson(response, limit);
  } catch (error) {
    if (error instanceof WeatherRequestError) throw error;
    throw new Error(service + ": " + (error instanceof Error ? error.message : "Request failed"));
  }
}

/**
 * The identifier of the station nearest a point, from the station-list URL
 * its point record gave. Throws when the URL, the request or the answer is
 * not as expected.
 */
async function nearestStation(url: unknown): Promise<string> {
  if (
    typeof url !== "string" ||
    !/^https:\/\/api\.weather\.gov\/gridpoints\/[A-Z]{3}\/-?\d+,-?\d+\/stations$/.test(url)
  ) {
    throw new Error("NWS station list unavailable");
  }
  // This endpoint documents limit=1. A complete station directory can be
  // larger than the app's heap, and only the nearest station is needed.
  const collection = record(await getJson("NWS", url + "?limit=1", SMALL_RESPONSE_BYTES));
  const feature = Array.isArray(collection.features) ? record(collection.features[0]) : {};
  const station = record(feature.properties).stationIdentifier;
  if (typeof station !== "string" || !/^[A-Z0-9_-]{1,32}$/.test(station)) {
    throw new Error("NWS station unavailable");
  }
  return station;
}

/** One poll's result: the forecast model and, where there is one, a station observation. */
export interface LiveWeather {
  model: ModelSnapshot;
  station: StationSnapshot | null;
  fetchedAt: number;
  foliage?: Foliage;
  /** The lakefront's lake is frozen over, from the same daily history as `foliage`. */
  frozen?: boolean;
  /**
   * The snow depths as the service reported them. The model's reading and
   * hours hold the snow that lies instead, which in frost can be deeper.
   */
  reportedSnow?: ReportedSnow;
}

/** What the National Weather Service said about a point. */
interface PointMetadata {
  /** Whether the service covers the point; null while that is not known. */
  coverage: boolean | null;
  /** The point's IANA zone, when the service named a plausible one. */
  timezone: string | null;
}

/** The remembered answer for one place. */
interface Discovery extends PointMetadata {
  /** The place, as `pointKey` writes it. */
  key: string;
  station: string | null;
  /** Time after which the place is looked up again, in milliseconds. */
  expires: number;
}

interface Leaves {
  key: string;
  cycle: number;
  day: number;
  retry: number;
  stage: Foliage;
  saved: Foliage | null;
  frozen: boolean;
  savedFrozen: boolean;
}

/** The snow lying at one place, carried from poll to poll. */
interface Cover {
  key: string;
  /** The snow lying after the latest reading, in metres. */
  lying: number;
  /** When that reading was taken; 0 before the first. */
  at: number;
  /** When the hourly record was last read; 0 before the first time. */
  readAt: number;
  /** A record that failed is not asked for again before this time. */
  retry: number;
  /** The depth last saved, or -1 before any. */
  saved: number;
}

/**
 * Fetches weather for one place at a time, remembering which station serves
 * it so that only the first poll has to ask.
 */
export class WeatherClient {
  private discovery: Discovery | null = null;
  private lastPlace = "";
  private leaves: Leaves | null = null;
  private cover: Cover | null = null;
  private readonly foliageStore?: FoliageStore;

  private readonly snowStore?: SnowStore;

  constructor(foliageStore?: FoliageStore, snowStore?: SnowStore) {
    this.foliageStore = foliageStore;
    this.snowStore = snowStore;
  }

  /** Reset and location changes drop the in-memory stage and lying snow, with pending weather. */
  forgetFoliage(): void {
    this.leaves = null;
    this.cover = null;
  }

  private coverFor(place: Place): Cover {
    const key = pointKey(place);
    if (this.cover?.key !== key) {
      let saved = null;
      try {
        saved = storedSnow(this.snowStore?.load(), key, Date.now());
      } catch {
        // Storage is optional: without it the record supplies the snow a few seconds later.
      }
      this.cover = {
        key,
        lying: saved?.lying ?? 0,
        at: saved?.at ?? 0,
        readAt: 0,
        retry: 0,
        saved: saved?.lying ?? -1,
      };
    }
    return this.cover;
  }

  /** Saves the lying snow once it changes by a millimetre or more: flash is rarely written. */
  private keep(cover: Cover): void {
    if (Math.abs(cover.lying - cover.saved) < 0.001) return;
    cover.saved = cover.lying;
    try {
      this.snowStore?.save({ key: cover.key, lying: cover.lying, at: cover.at });
    } catch {
      // A failed write is not retried until the snow changes again.
    }
  }

  /**
   * A separate optional job: what snow lies. The forecast model can stop
   * reporting snow that is still on the ground, so while it is cold enough for
   * snow to lie the service's hourly record of the last seven days is read, at
   * most once an hour, and the snow that lies by that record is laid on the
   * snapshot (`snow-cover.ts`). Between records each poll carries it on
   * (`fetch`). A record that fails or cannot be read leaves what is known and
   * is asked for again after ten minutes.
   */
  async refreshSnowCover(place: Place, live: LiveWeather, valid: () => boolean = () => true): Promise<void> {
    const scene = live.model.scene;
    if (!valid() || !scene || !live.reportedSnow || scene.temp_c > RECORD_UP_TO_C) return;
    const now = Date.now();
    const cover = this.coverFor(place);
    if (now - cover.readAt < SNOW_RECORD_EVERY_MS || now < cover.retry) return;
    try {
      const before = parseSnowRecord(
        await getJson(
          "Open-Meteo",
          `${MODEL}?latitude=${place.lat}&longitude=${place.lon}&hourly=temperature_2m,snow_depth` +
            `&past_hours=${RECORD_HOURS}&forecast_hours=1&timezone=auto&timeformat=unixtime&temperature_unit=celsius`,
          MAX_SNOW_RECORD_BYTES,
        ),
        now,
      );
      if (before === null) throw new Error("Snow record unreadable");
      if (valid()) {
        cover.readAt = now;
        // The record runs up to the hour underway, so no time has passed since.
        cover.lying = settle(live.model, live.reportedSnow, before, 0);
        this.keep(cover);
      }
    } catch {
      if (valid()) cover.retry = now + SNOW_RECORD_RETRY_MS;
    }
  }

  private leavesFor(place: Place, model: ModelSnapshot): Leaves {
    const day = localDay(Date.now(), model.offset);
    const key = pointKey(place);
    const cycle = foliageCycle(day, place.lat);
    if (this.leaves?.key !== key || this.leaves.cycle !== cycle || this.leaves.day > day) {
      let saved: SavedFoliage | null = null;
      try {
        saved = storedFoliage(this.foliageStore?.load(), key, day, place.lat);
      } catch {
        // Storage is optional: a read failure cannot withhold current weather.
      }
      this.leaves = {
        key,
        cycle,
        day: -1,
        retry: 0,
        stage: saved?.stage ?? initialFoliage(new Date(day * DAY), place.lat, model.scene?.temp_c),
        saved: saved?.stage ?? null,
        frozen: !!saved?.frozen,
        savedFrozen: !!saved?.frozen,
      };
    }
    return this.leaves;
  }

  /** A separate optional job; weather is already usable while its history is pending. */
  async refreshFoliage(place: Place, live: LiveWeather, valid: () => boolean = () => true): Promise<void> {
    if (!valid() || Math.abs(place.lat) < TROPIC) return;
    const now = Date.now();
    const day = localDay(now, live.model.offset);
    const leaves = this.leavesFor(place, live.model);
    if (leaves.day === day || now < leaves.retry) return;
    const date = (at: number) => new Date(at * DAY).toISOString().slice(0, 10);
    try {
      const history = await getJson(
        "Open-Meteo",
        `https://historical-forecast-api.open-meteo.com/v1/forecast?latitude=${place.lat}&longitude=${place.lon}` +
          `&start_date=${date(day - FOLIAGE_DAYS)}&end_date=${date(day - 1)}` +
          "&daily=temperature_2m_mean&timezone=auto&timeformat=unixtime&temperature_unit=celsius",
        12000,
      );
      const seasons = parseFoliage(history, day, place.lat);
      let stage = seasons.stage;
      if (valid()) {
        const month = seasonalMonth(new Date(day * DAY).getUTCMonth() + 1, place.lat);
        const known = leaves.day >= 0 || leaves.saved !== null;
        // A revised history cannot regrow a confirmed bare tree during autumn/winter.
        // A first-launch calendar guess has no such authority.
        if (known && leaves.stage === BARE && (month < 3 || month > 8)) stage = BARE;
        leaves.stage = stage;
        leaves.frozen = seasons.frozen;
        leaves.day = day;
        live.foliage = stage;
        live.frozen = seasons.frozen;
        // Flash is rewritten only for a new stage, ice, place or growing cycle.
        // Install the live stage first so a failed write still leaves useful scenery.
        if (leaves.saved !== stage || leaves.savedFrozen !== seasons.frozen) {
          this.foliageStore?.save({ key: leaves.key, day, stage, frozen: seasons.frozen });
          leaves.saved = stage;
          leaves.savedFrozen = seasons.frozen;
        }
      }
    } catch {
      if (valid()) leaves.retry = now + 6 * HOUR;
    }
  }

  /**
   * What is currently known about National Weather Service coverage of `place`,
   * without a request.
   */
  metadata(place: Place, now = Date.now()): PointMetadata {
    if (!nwsCovers(place)) return { coverage: false, timezone: null };
    const discovery = this.discovery;
    return discovery?.key === pointKey(place) && discovery.expires > now
      ? { coverage: discovery.coverage, timezone: discovery.timezone }
      : { coverage: null, timezone: null };
  }

  /**
   * The station serving `place`, or null. Asks the service only when the
   * remembered answer has expired; that takes two requests, and a poll that
   * `valid` shows cancelled during the first throws instead of making the second.
   */
  private async stationFor(place: Place, now: number, valid: () => boolean): Promise<string | null> {
    if (!nwsCovers(place)) return null;
    const key = pointKey(place);
    if (this.discovery?.key === key && this.discovery.expires > now) return this.discovery.station;
    let point: unknown;
    try {
      point = await getJson("NWS", `${NWS}/points/${key}`, SMALL_RESPONSE_BYTES);
    } catch (error) {
      // Only a point 404 establishes lack of NWS point coverage. Other errors
      // get a short retry window.
      const noCoverage = error instanceof WeatherRequestError && error.status === 404;
      this.discovery = {
        key,
        station: null,
        coverage: noCoverage ? false : null,
        timezone: null,
        expires: now + (noCoverage ? DISCOVERY_LIFETIME_MS : DISCOVERY_RETRY_MS),
      };
      return null;
    }
    if (!valid()) throw new Error(SUPERSEDED);
    const properties = record(record(point).properties);
    const timezone = timezoneName(properties.timeZone) ?? null;
    let station: string | null = null;
    try {
      station = await nearestStation(properties.observationStations);
    } catch {
      // The point answered, so the place is covered. A failing station never
      // disables a region: the place goes without an observation until the
      // short retry window has passed.
    }
    this.discovery = {
      key,
      station,
      coverage: true,
      timezone,
      expires: now + (station ? DISCOVERY_LIFETIME_MS : DISCOVERY_RETRY_MS),
    };
    return station;
  }

  /**
   * One complete snapshot: the model, then the nearest station where there is
   * one. `valid` is checked between requests so a cancelled poll stops early.
   */
  async fetch(
    place: Place,
    previous: StationSnapshot | null = null,
    valid: () => boolean = () => true,
  ): Promise<LiveWeather> {
    const key = pointKey(place);
    if (key !== this.lastPlace) previous = null;
    this.lastPlace = key;
    const query =
      `?latitude=${place.lat}&longitude=${place.lon}&current=${CURRENT}&hourly=${HOURLY}` +
      `&forecast_hours=${FUTURE_HOURS + 1}&timezone=auto&timeformat=unixtime&temperature_unit=celsius&wind_speed_unit=kmh&precipitation_unit=mm`;
    // Keep the model candidate local until optional station work completes;
    // consumers install one coherent snapshot, not airport/model flicker.
    const model = parseModelWeather(await getJson("Open-Meteo", MODEL + query, SMALL_RESPONSE_BYTES), Date.now());
    let station = previous && fresh(previous.at, Date.now()) ? previous : null;
    if (!valid()) throw new Error(SUPERSEDED);
    const name = await this.stationFor(place, Date.now(), valid);
    if (!valid()) throw new Error(SUPERSEDED);
    if (name) {
      try {
        const next = parseStation(
          await getJson("NWS", `${NWS}/stations/${name}/observations/latest`, MAX_OBSERVATION_BYTES),
          Date.now(),
        );
        if (next) station = next;
      } catch (error) {
        // The observation only refines a snapshot the model has already
        // completed, so its failure is not the poll's failure: the previous
        // observation is kept while it is fresh, and the next poll asks again.
        // A 404 means the remembered station no longer exists, so the place
        // is looked up afresh.
        if (error instanceof WeatherRequestError && error.status === 404) this.discovery = null;
      }
    }
    if (!valid()) throw new Error(SUPERSEDED);
    // The tropics keep their leaves and never freeze.
    const leaves = Math.abs(place.lat) < TROPIC ? null : this.leavesFor(place, model);
    // The snow that lay at the last poll still lies, less what a thaw has melted since.
    const reported = reportedSnow(model);
    const cover = this.coverFor(place);
    const now = Date.now();
    cover.lying = settle(model, reported, cover.lying, Math.max(0, now - cover.at) / HOUR);
    cover.at = now;
    this.keep(cover);
    return {
      model,
      station,
      fetchedAt: Date.now(),
      foliage: leaves ? leaves.stage : LEAF,
      frozen: !!leaves?.frozen,
      reportedSnow: reported,
    };
  }
}
