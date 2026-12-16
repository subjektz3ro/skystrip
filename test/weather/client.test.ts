// SPDX-License-Identifier: GPL-2.0-or-later
// The weather client against a fake network: which requests a poll makes,
// what it remembers about a place between polls, and what a failure costs.
import assert from "node:assert/strict";
import test from "node:test";
import type { TestContext } from "node:test";
import { WeatherClient } from "../../shared/weather/client.ts";
import type { FoliageStore, SavedFoliage } from "../../shared/weather/foliage-cache.ts";
import type { SnowStore } from "../../shared/weather/snow-cover.ts";
import { liveScene } from "../../shared/weather/current.ts";
import { DAY, HOUR, MINUTE, localDay } from "../../shared/util/time.ts";
import { PLACE } from "../helpers/weather.ts";

const STATION_LIST = "https://api.weather.gov/gridpoints/LOT/66,77/stations";

/** An Open-Meteo reply with a current reading taken just now and no forecast. */
function model() {
  return {
    utc_offset_seconds: -21600,
    current: {
      time: Math.floor(Date.now() / 1000),
      interval: 900,
      temperature_2m: 7,
      apparent_temperature: 3,
      is_day: 1,
      weather_code: 2,
      cloud_cover: 30,
      relative_humidity_2m: 60,
      wind_speed_10m: 12,
      wind_direction_10m: 270,
      visibility: 16000,
      snow_depth: 0.2,
      precipitation: 0,
      rain: 0,
      showers: 0,
    },
    hourly: {},
  };
}

/** A station observation of smoke, taken just now. */
function observation() {
  return {
    properties: {
      timestamp: new Date().toISOString(),
      textDescription: "Smoke",
      presentWeather: [{ weather: "smoke" }],
      cloudLayers: [{ amount: "BKN" }],
      windSpeed: { value: 19 },
      temperature: { value: 13 },
      relativeHumidity: { value: 70 },
      visibility: { value: 2000 },
    },
  };
}

const answer = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });

/** An Open-Meteo reply with a reading taken just now, in frost, with the given snow depth. */
function frost(depth: number, temperature = -2) {
  const reply = model();
  return { ...reply, current: { ...reply.current, temperature_2m: temperature, snow_depth: depth } };
}

/** The service's hourly record up to the hour underway: [°C, metres of snow], oldest first. */
function snowRecord(rows: [number, number][]) {
  const last = Math.floor(Date.now() / HOUR) * HOUR;
  return {
    utc_offset_seconds: -21600,
    hourly: {
      time: rows.map((_, i) => (last - (rows.length - 1 - i) * HOUR) / 1000),
      temperature_2m: rows.map((row) => row[0]),
      snow_depth: rows.map((row) => row[1]),
    },
  };
}

/** Six centimetres that fell in frost, which the service then stopped reporting. */
const DROPPED: [number, number][] = [
  [1, 0],
  [-1, 0.06],
  [-2, 0.06],
  [-2, 0.03],
  [-2, 0],
];

type Endpoint = "history" | "record" | "model" | "point" | "stations" | "observation";

/** Which of the requests a poll can make `url` is. */
function endpoint(url: string): Endpoint {
  if (url.startsWith("https://historical-forecast-api.open-meteo.com/")) return "history";
  if (url.startsWith("https://api.open-meteo.com/") && url.includes("past_hours=")) return "record";
  if (url.startsWith("https://api.open-meteo.com/")) return "model";
  if (url.includes("/points/")) return "point";
  if (url.includes("/gridpoints/")) return "stations";
  return "observation";
}

interface Request {
  url: string;
  options?: { headers?: Record<string, string>; dispatcher?: unknown };
}

/**
 * Both weather services, answering every request successfully: the place is
 * covered, in Chicago's time zone, and its nearest station is KORD. A test
 * replaces an entry of `reply` to make one endpoint answer differently.
 */
function services(t: TestContext) {
  const requests: Request[] = [];
  const reply: Record<Endpoint, () => Response | Promise<Response>> = {
    model: () => answer(model()),
    history: () => answer(history()),
    record: () => answer(snowRecord([[-2, 0]])),
    point: () => answer({ properties: { timeZone: "America/Chicago", observationStations: STATION_LIST } }),
    stations: () => answer({ features: [{ properties: { stationIdentifier: "KORD" } }] }),
    observation: () => answer(observation()),
  };
  t.mock.method(globalThis, "fetch", async (url: string, options?: Request["options"]) => {
    requests.push({ url, options });
    return reply[endpoint(url)]();
  });
  return {
    reply,
    requests,
    /** The requests made to one endpoint so far. */
    asked: (which: Endpoint) => requests.filter((request) => endpoint(request.url) === which),
  };
}

/** `Date.now()` under the test's control, starting from the real time. */
function clock(t: TestContext) {
  let now = Date.now();
  t.mock.method(Date, "now", () => now);
  return {
    pass(ms: number) {
      now += ms;
    },
  };
}

test("no weather request carries the device certificate", async (t) => {
  const net = services(t);
  const client = new WeatherClient();
  const live = await client.fetch(PLACE);
  await client.refreshFoliage(PLACE, live);
  assert.equal(net.requests.length, 5);
  for (const request of net.requests) assert.equal(request.options?.dispatcher, undefined, request.url);
});

/** The query of the request the model was asked with. */
async function modelQuery(t: Parameters<typeof services>[0]) {
  const net = services(t);
  await new WeatherClient().fetch(PLACE);
  return new URL(net.asked("model")[0].url).searchParams;
}

test("the model is asked for twenty-five hours", async (t) => {
  assert.equal((await modelQuery(t)).get("forecast_hours"), "25");
});

test("the model is asked for each hour's snow depth", async (t) => {
  assert.ok((await modelQuery(t)).get("hourly")!.includes("snow_depth"));
});

test("every request to the National Weather Service names the app", async (t) => {
  const net = services(t);
  await new WeatherClient().fetch(PLACE);
  for (const which of ["point", "stations", "observation"] as const) {
    assert.match(net.asked(which)[0].options!.headers!["User-Agent"], /^WeatherStrip\//, which);
  }
});

test("only the nearest station is asked for, not the whole directory", async (t) => {
  const net = services(t);
  await new WeatherClient().fetch(PLACE);
  assert.ok(net.asked("stations")[0].url.endsWith("?limit=1"));
});

test("a second poll of the same place does not look its station up again", async (t) => {
  const net = services(t);
  const client = new WeatherClient();
  const first = await client.fetch(PLACE);
  await client.fetch(PLACE, first.station);
  assert.equal(net.asked("point").length, 1);
  assert.equal(net.asked("stations").length, 1);
});

test("a poll joins the station's observation to the model's reading", async (t) => {
  services(t);
  const client = new WeatherClient();
  const first = await client.fetch(PLACE);
  const second = await client.fetch(PLACE, first.station);
  const scene = liveScene(second.model, second.station, Date.now())!;
  assert.equal(scene.obscuration, "smoke", "from the station");
  assert.equal(scene.temp_c, 7, "from the model");
  assert.equal(scene.snow_depth_m, 0.2, "from the model");
});

test("a failed observation keeps the previous one while it is fresh", async (t) => {
  const net = services(t);
  const client = new WeatherClient();
  const first = await client.fetch(PLACE);
  net.reply.observation = () => answer({}, 503);
  const same = await client.fetch(PLACE, first.station);
  assert.deepEqual(same.station, first.station);
});

test("an observation is never carried over to a different place", async (t) => {
  const net = services(t);
  const client = new WeatherClient();
  const first = await client.fetch(PLACE);
  net.reply.observation = () => answer({}, 503);
  const different = await client.fetch({ ...PLACE, lat: 0, lon: 0 }, first.station);
  assert.equal(different.station, null);
  assert.equal(liveScene(different.model, different.station, Date.now())!.obscuration, "");
});

test("an observation 404 means the station is gone, so the next poll looks the place up afresh", async (t) => {
  const net = services(t);
  const client = new WeatherClient();
  await client.fetch(PLACE);
  net.reply.observation = () => answer({}, 404);
  await client.fetch(PLACE);
  assert.equal(net.asked("point").length, 1, "the poll that met the 404 used the remembered station");
  await client.fetch(PLACE);
  assert.equal(net.asked("point").length, 2);
  assert.equal(net.asked("stations").length, 2);
});

test("any other observation failure keeps the remembered station", async (t) => {
  const net = services(t);
  const client = new WeatherClient();
  await client.fetch(PLACE);
  net.reply.observation = () => answer({}, 503);
  await client.fetch(PLACE);
  await client.fetch(PLACE);
  assert.equal(net.asked("point").length, 1);
});

/**
 * Polls the place and cancels the poll while its request to `during` is out.
 * Returns the fake network, to see which requests were still made.
 */
async function cancelledDuring(t: TestContext, during: Endpoint) {
  const net = services(t);
  let wanted = true;
  const reply = net.reply[during];
  net.reply[during] = () => {
    wanted = false;
    return reply();
  };
  await assert.rejects(
    new WeatherClient().fetch(PLACE, null, () => wanted),
    /superseded/,
  );
  return net;
}

test("a poll cancelled while the model is being asked asks the weather service nothing", async (t) => {
  const net = await cancelledDuring(t, "model");
  assert.equal(net.asked("point").length, 0);
});

test("a poll cancelled while its point is being looked up does not go on to ask for the stations", async (t) => {
  const net = await cancelledDuring(t, "point");
  assert.equal(net.asked("stations").length, 0);
});

test("a poll cancelled while the stations are being asked for does not ask for an observation", async (t) => {
  const net = await cancelledDuring(t, "stations");
  assert.equal(net.asked("observation").length, 0);
});

/** What the client knows about the saved place after polling it once. */
async function polledOnce(t: Parameters<typeof services>[0]) {
  services(t);
  const client = new WeatherClient();
  await client.fetch(PLACE);
  return client.metadata(PLACE);
}

test("a point that answers is covered", async (t) => {
  assert.equal((await polledOnce(t)).coverage, true);
});

test("the time zone a point names is kept", async (t) => {
  assert.equal((await polledOnce(t)).timezone, "America/Chicago");
});

test("a point is covered even when its station list cannot be had", async (t) => {
  const net = services(t);
  net.reply.stations = () => answer({}, 404);
  const client = new WeatherClient();
  await client.fetch(PLACE);
  assert.deepEqual(client.metadata(PLACE), { coverage: true, timezone: "America/Chicago" });
});

test("nothing is known about the coverage of a place that has not been polled", async (t) => {
  services(t);
  const client = new WeatherClient();
  await client.fetch(PLACE);
  assert.equal(client.metadata({ ...PLACE, lat: 0 }).coverage, null);
});

test("a station list 404 is tried again after five minutes", async (t) => {
  const time = clock(t);
  const net = services(t);
  net.reply.stations = () => answer({}, 404);
  const client = new WeatherClient();
  await client.fetch(PLACE);
  time.pass(4 * MINUTE);
  await client.fetch(PLACE);
  assert.equal(net.asked("point").length, 1, "not within five minutes");
  time.pass(2 * MINUTE);
  await client.fetch(PLACE);
  assert.equal(net.asked("point").length, 2);
});

test("a point 404 means the place has no coverage", async (t) => {
  const net = services(t);
  net.reply.point = () => answer({}, 404);
  const client = new WeatherClient();
  await client.fetch(PLACE);
  assert.deepEqual(client.metadata(PLACE), { coverage: false, timezone: null });
});

test("a point 404 is remembered for twenty-four hours", async (t) => {
  const time = clock(t);
  const net = services(t);
  net.reply.point = () => answer({}, 404);
  const client = new WeatherClient();
  await client.fetch(PLACE);
  time.pass(6 * MINUTE);
  await client.fetch(PLACE);
  assert.equal(net.asked("point").length, 1, "not asked again six minutes later");
  time.pass(24 * HOUR);
  assert.equal(client.metadata(PLACE).coverage, null, "a day later the answer has expired");
});

/** Ways the point request can fail that say nothing about whether the place is covered. */
const POINT_FAILURES: [string, () => Response][] = [
  ["a 500", () => answer({}, 500)],
  ["a 503", () => answer({}, 503)],
  ["a 429", () => answer({}, 429)],
  [
    "a timeout",
    () => {
      throw Error("Inactivity timeout");
    },
  ],
];

for (const [name, failure] of POINT_FAILURES) {
  test(`only a point 404 is cached as no coverage: ${name} leaves coverage unknown`, async (t) => {
    const net = services(t);
    net.reply.point = failure;
    const client = new WeatherClient();
    await client.fetch(PLACE);
    assert.equal(client.metadata(PLACE).coverage, null);
  });

  test(`only a point 404 is cached for a day: ${name} is tried again after five minutes`, async (t) => {
    const time = clock(t);
    const net = services(t);
    net.reply.point = failure;
    const client = new WeatherClient();
    await client.fetch(PLACE);
    time.pass(4 * MINUTE);
    await client.fetch(PLACE);
    assert.equal(net.asked("point").length, 1, "not within five minutes");
    time.pass(2 * MINUTE);
    await client.fetch(PLACE);
    assert.equal(net.asked("point").length, 2);
  });
}

test("a model request that times out is reported as the provider's name and the reason, nothing else", async (t) => {
  t.mock.method(globalThis, "fetch", async () => {
    throw Error("Inactivity timeout");
  });
  await assert.rejects(new WeatherClient().fetch(PLACE), { message: "Open-Meteo: Inactivity timeout" });
});

/** A place recorded in Britain, with its own time zone. */
const LONDON_PLACE = { zip: "", name: "London", lat: 51.5, lon: 0, country: "GB", timezone: "Europe/London" };

test("a place recorded outside the US has no warning coverage", () => {
  assert.equal(new WeatherClient().metadata(LONDON_PLACE).coverage, false);
});

test("the weather service names no zone for a place outside the US", () => {
  assert.equal(new WeatherClient().metadata(LONDON_PLACE).timezone, null);
});

/** Cold history through yesterday, using the same local day as the model. */
function history(mean = 0) {
  const today = localDay(Date.now(), -21600);
  return {
    utc_offset_seconds: -21600,
    daily: {
      time: Array.from({ length: 400 }, (_, i) => ((today - 400 + i) * DAY) / 1000 + 21600),
      temperature_2m_mean: Array<number>(400).fill(mean),
    },
  };
}

function winterClock(t: TestContext) {
  let now = Date.UTC(2026, 11, 3, 18);
  t.mock.method(Date, "now", () => now);
  return (ms: number) => {
    now += ms;
  };
}

/** The two serial jobs, explicitly separate so weather can be published first. */
async function refreshed(client: WeatherClient, place = PLACE) {
  const live = await client.fetch(place);
  await client.refreshFoliage(place, live);
  return live;
}

test("leaf history requests a complete year, at most once per local day", async (t) => {
  const pass = winterClock(t);
  const net = services(t);
  const client = new WeatherClient();
  assert.equal((await refreshed(client)).foliage, 0);
  const query = new URL(net.asked("history")[0].url).searchParams;
  assert.equal(query.get("start_date"), "2025-10-29");
  assert.equal(query.get("end_date"), "2026-12-02");
  assert.equal(query.get("daily"), "temperature_2m_mean");
  assert.equal(query.get("temperature_unit"), "celsius");
  assert.equal(query.get("timezone"), "auto");
  pass(10 * HOUR);
  await refreshed(client);
  assert.equal(net.asked("history").length, 1, "UTC midnight does not start a new local day");
  pass(2 * HOUR);
  await refreshed(client);
  assert.equal(net.asked("history").length, 2, "the first poll after local midnight refreshes history");
});

test("history is rebuilt after a restart and never carried to another place", async (t) => {
  winterClock(t);
  const net = services(t);
  const client = new WeatherClient();
  assert.equal((await refreshed(client)).foliage, 0);
  assert.equal((await refreshed(new WeatherClient())).foliage, 0);
  net.reply.history = () => answer(history(24));
  assert.equal((await refreshed(client, { ...PLACE, lat: 26, lon: -80 })).foliage, 1);
  assert.equal(net.asked("history").length, 3);
});

test("tropical locations stay leafy without a history request", async (t) => {
  winterClock(t);
  const net = services(t);
  assert.equal((await refreshed(new WeatherClient(), { ...PLACE, lat: -15, country: "BR" })).foliage, 1);
  assert.equal(net.asked("history").length, 0);
});

test("history failure retains bare trees through a winter warm spell and retries after six hours", async (t) => {
  const pass = winterClock(t);
  const net = services(t);
  const client = new WeatherClient();
  assert.equal((await refreshed(client)).foliage, 0);
  pass(DAY);
  net.reply.history = () => answer({}, 503);
  net.reply.model = () => {
    const warm = model();
    warm.current.temperature_2m = 25;
    return answer(warm);
  };
  const live = await refreshed(client);
  assert.equal(live.foliage, 0);
  assert.equal(live.model.scene?.temp_c, 25, "optional history failure does not lose current weather");
  pass(5 * HOUR);
  await refreshed(client);
  assert.equal(net.asked("history").length, 2);
  pass(HOUR);
  await refreshed(client);
  assert.equal(net.asked("history").length, 3);
});

test("an unavailable first history freezes its fallback until valid history arrives", async (t) => {
  const pass = winterClock(t);
  const net = services(t);
  net.reply.history = () => answer({});
  const client = new WeatherClient();
  assert.equal((await refreshed(client)).foliage, 0);
  net.reply.model = () => {
    const warm = model();
    warm.current.temperature_2m = 25;
    return answer(warm);
  };
  assert.equal((await refreshed(client)).foliage, 0);
  pass(6 * HOUR);
  net.reply.history = () => answer(history(24));
  assert.equal((await refreshed(client)).foliage, 1, "a valid warm-climate history replaces the guess");
});

test("cancellation during an observation never starts optional history", async (t) => {
  const net = await cancelledDuring(t, "observation");
  assert.equal(net.asked("history").length, 0);
});

for (const success of [true, false]) {
  test(`cancelled history cannot cache ${success ? "a stage" : "a retry delay"}`, async (t) => {
    winterClock(t);
    const net = services(t);
    const client = new WeatherClient();
    let wanted = true;
    net.reply.history = () => {
      wanted = false;
      return success ? answer(history(24)) : answer({}, 503);
    };
    const live = await client.fetch(PLACE);
    await client.refreshFoliage(PLACE, live, () => wanted);
    assert.equal(live.foliage, 0, "the cancelled reply did not replace the initial stage");
    net.reply.history = () => answer(history());
    wanted = true;
    assert.equal((await refreshed(client)).foliage, 0);
    assert.equal(net.asked("history").length, 2);
  });
}

/** A reboot keeps this store but loses the WeatherClient instance. */
function rememberedFoliage() {
  let value: unknown = null;
  const writes: SavedFoliage[] = [];
  const store: FoliageStore = {
    load: () => value,
    save(saved) {
      value = { ...saved };
      writes.push({ ...saved });
    },
  };
  return {
    store,
    writes,
    clear: () => {
      value = null;
    },
  };
}

test("weather is returned before the optional history request even begins", async (t) => {
  winterClock(t);
  const net = services(t);
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  net.reply.history = async () => {
    await held;
    return answer(history());
  };
  const client = new WeatherClient();
  const live = await client.fetch(PLACE);
  assert.equal(live.model.current?.tempC, 7);
  assert.equal(net.asked("history").length, 0);
  let finished = false;
  const optional = client.refreshFoliage(PLACE, live).then(() => {
    finished = true;
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(net.asked("history").length, 1);
  assert.equal(finished, false, "history is still pending after weather was delivered");
  release();
  await optional;
  assert.equal(live.foliage, 0);
});

test("a restart during a warm winter outage restores confirmed bare trees", async (t) => {
  winterClock(t);
  const net = services(t);
  const cache = rememberedFoliage();
  assert.equal((await refreshed(new WeatherClient(cache.store))).foliage, 0);
  net.reply.model = () => {
    const warm = model();
    warm.current.temperature_2m = 12;
    return answer(warm);
  };
  net.reply.history = () => answer({}, 503);
  const restarted = new WeatherClient(cache.store);
  const live = await restarted.fetch(PLACE);
  assert.equal(live.foliage, 0, "the saved stage is available before any history request");
  await restarted.refreshFoliage(PLACE, live);
  assert.equal(live.foliage, 0);
  assert.equal(cache.writes.length, 1, "an outage never saves a fallback over the known stage");
});

test("a hard week freezes the lake, is saved with the stage, and thaws with a mild one", async (t) => {
  const pass = winterClock(t);
  const net = services(t);
  const cache = rememberedFoliage();
  net.reply.history = () => answer(history(-8));
  const client = new WeatherClient(cache.store);
  assert.equal((await client.fetch(PLACE)).frozen, false, "no ice is assumed before the history");
  const live = await refreshed(client);
  assert.equal(live.frozen, true);
  assert.equal(cache.writes.at(-1)?.frozen, true);
  const restarted = new WeatherClient(cache.store);
  assert.equal((await restarted.fetch(PLACE)).frozen, true, "a restart keeps the ice before any request");
  pass(DAY);
  net.reply.history = () => answer(history(-1));
  assert.equal((await refreshed(client)).frozen, false, "a merely cold week thaws it");
  assert.equal(cache.writes.at(-1)?.frozen, false, "the thaw is saved, though the stage is unchanged");
});

test("the tropics never freeze", async (t) => {
  winterClock(t);
  const net = services(t);
  net.reply.history = () => answer(history(-8));
  const tropical = { ...PLACE, lat: 10 };
  const live = await refreshed(new WeatherClient(), tropical);
  assert.equal(live.frozen, false);
  assert.equal(net.asked("history").length, 0);
});

test("a revised warm history cannot regrow confirmed bare trees during winter", async (t) => {
  const pass = winterClock(t);
  const net = services(t);
  const cache = rememberedFoliage();
  const client = new WeatherClient(cache.store);
  await refreshed(client);
  pass(DAY);
  net.reply.history = () => answer(history(24));
  assert.equal((await refreshed(client)).foliage, 0);
  assert.equal((await refreshed(new WeatherClient(cache.store))).foliage, 0);
  pass(Date.UTC(2027, 2, 2, 18) - Date.now());
  assert.equal((await refreshed(client)).foliage, 1, "spring permits growth again in the running app");
  assert.equal(cache.writes.length, 2);
});

for (const [hemisphere, latitude, lastWinterDay] of [
  ["northern", 45, Date.UTC(2027, 1, 28, 18)],
  ["southern", -45, Date.UTC(2027, 7, 31, 18)],
] as const) {
  test(`unchanged bare trees survive a restart across the ${hemisphere} growing-cycle boundary`, async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: lastWinterDay });
    const net = services(t);
    net.reply.history = () => answer(history(-12));
    const place = { ...LONDON_PLACE, lat: latitude };
    const cache = rememberedFoliage();
    const client = new WeatherClient(cache.store);
    assert.equal((await refreshed(client, place)).foliage, 0);
    t.mock.timers.tick(DAY);
    assert.equal((await refreshed(client, place)).foliage, 0, "the new cycle's history still confirms bare trees");
    net.reply.history = () => answer({}, 503);
    assert.equal((await refreshed(new WeatherClient(cache.store), place)).foliage, 0);
    assert.equal(cache.writes.length, 2, "each cycle needs its own confirmed cache even without a stage change");
  });
}

test("a saved stage never follows the user to another location", async (t) => {
  winterClock(t);
  const net = services(t);
  const cache = rememberedFoliage();
  await refreshed(new WeatherClient(cache.store));
  net.reply.history = () => answer(history(24));
  const moved = new WeatherClient(cache.store);
  assert.equal((await refreshed(moved, { ...PLACE, lat: 26, lon: -80 })).foliage, 1);
  assert.notEqual(cache.writes[0].key, cache.writes[1].key);
});

test("unchanged daily stages and restarts do not rewrite flash", async (t) => {
  const pass = winterClock(t);
  services(t);
  const cache = rememberedFoliage();
  const client = new WeatherClient(cache.store);
  await refreshed(client);
  for (let i = 0; i < 3; i++) {
    pass(DAY);
    await refreshed(client);
    await refreshed(new WeatherClient(cache.store));
  }
  assert.equal(cache.writes.length, 1);
});

test("a cache read failure does not withhold weather or a later valid tree stage", async (t) => {
  winterClock(t);
  services(t);
  const cache = rememberedFoliage();
  cache.store.load = () => {
    throw Error("Storage unavailable");
  };
  const live = await refreshed(new WeatherClient(cache.store));
  assert.equal(live.model.current?.tempC, 7);
  assert.equal(live.foliage, 0);
  assert.equal(cache.writes.length, 1);
});

test("a cache write failure retains the live stage and retries storage on the next successful day", async (t) => {
  const pass = winterClock(t);
  const net = services(t);
  net.reply.model = () => {
    const warm = model();
    warm.current.temperature_2m = 25;
    return answer(warm);
  };
  const cache = rememberedFoliage();
  const save = cache.store.save;
  let attempts = 0;
  cache.store.save = (value) => {
    if (++attempts === 1) throw Error("Storage full");
    save(value);
  };
  const client = new WeatherClient(cache.store);
  const live = await client.fetch(PLACE);
  assert.equal(live.foliage, 1);
  await client.refreshFoliage(PLACE, live);
  assert.equal(live.foliage, 0);
  await refreshed(client);
  assert.equal(attempts, 1, "a failed flash write is not retried on every poll");
  pass(DAY);
  assert.equal((await refreshed(client)).foliage, 0);
  assert.equal(cache.writes.length, 1);
});

test("Reset forgets the in-memory tree stage after the persistent cache is cleared", async (t) => {
  winterClock(t);
  const net = services(t);
  const cache = rememberedFoliage();
  const client = new WeatherClient(cache.store);
  await refreshed(client);
  cache.clear();
  client.forgetFoliage();
  net.reply.model = () => {
    const warm = model();
    warm.current.temperature_2m = 12;
    return answer(warm);
  };
  net.reply.history = () => answer({}, 503);
  assert.equal((await refreshed(client)).foliage, 2, "Reset leaves no old bare-tree lock");
});

test("a cancelled optional job performs no requests or cache writes", async (t) => {
  winterClock(t);
  const net = services(t);
  const cache = rememberedFoliage();
  const client = new WeatherClient(cache.store);
  const live = await client.fetch(PLACE);
  await client.refreshFoliage(PLACE, live, () => false);
  assert.equal(net.asked("history").length, 0);
  assert.equal(cache.writes.length, 0);
});

test("a cancelled history reply cannot persist a stage", async (t) => {
  winterClock(t);
  const net = services(t);
  const cache = rememberedFoliage();
  const client = new WeatherClient(cache.store);
  const live = await client.fetch(PLACE);
  let wanted = true;
  net.reply.history = () => {
    wanted = false;
    return answer(history(24));
  };
  await client.refreshFoliage(PLACE, live, () => wanted);
  assert.equal(cache.writes.length, 0);
  assert.equal(live.foliage, 0);
});

test("moving the clock backwards drops a future in-memory stage", async (t) => {
  const pass = winterClock(t);
  const net = services(t);
  const cache = rememberedFoliage();
  const client = new WeatherClient(cache.store);
  await refreshed(client);
  pass(-2 * DAY);
  net.reply.history = () => answer(history(24));
  assert.equal((await refreshed(client)).foliage, 1);
});

// --- Lying snow stays while it freezes ---------------------------------------------

/** A poll and the optional job that follows it. */
async function polled(client: WeatherClient, place = PLACE) {
  const live = await client.fetch(place);
  await client.refreshSnowCover(place, live);
  return live;
}

test("snow the service stops reporting in frost is kept from its own record", async (t) => {
  const net = services(t);
  net.reply.model = () => answer(frost(0));
  net.reply.record = () => answer(snowRecord(DROPPED));
  const client = new WeatherClient();
  const live = await client.fetch(PLACE);
  assert.equal(live.model.scene?.snow_depth_m, 0, "the weather is usable before the record is read");
  await client.refreshSnowCover(PLACE, live);
  assert.equal(live.model.scene?.snow_depth_m, 0.06);
});

test("the record asked for is the last seven days of hourly temperature and snow depth", async (t) => {
  const net = services(t);
  net.reply.model = () => answer(frost(0));
  await polled(new WeatherClient());
  const url = new URL(net.asked("record")[0].url);
  assert.equal(url.origin + url.pathname, "https://api.open-meteo.com/v1/forecast");
  const query = url.searchParams;
  assert.equal(query.get("latitude"), String(PLACE.lat));
  assert.equal(query.get("longitude"), String(PLACE.lon));
  assert.equal(query.get("hourly"), "temperature_2m,snow_depth");
  assert.equal(query.get("past_hours"), "168");
  assert.equal(query.get("forecast_hours"), "1");
  assert.equal(query.get("timeformat"), "unixtime");
  assert.equal(query.get("temperature_unit"), "celsius");
  assert.equal(net.asked("record")[0].options?.dispatcher, undefined, "without the device certificate");
});

test("warmer than 3 degrees no record is asked for, and the service's depth is drawn", async (t) => {
  const net = services(t);
  net.reply.model = () => answer(frost(0.02, 3.1));
  const live = await polled(new WeatherClient());
  assert.equal(net.asked("record").length, 0);
  assert.equal(live.model.scene?.snow_depth_m, 0.02);
});

test("just above freezing the record is still read, and its snow still lies", async (t) => {
  const net = services(t);
  net.reply.model = () => answer(frost(0, 3));
  net.reply.record = () => answer(snowRecord(DROPPED));
  const live = await polled(new WeatherClient());
  assert.equal(net.asked("record").length, 1);
  assert.equal(live.model.scene?.snow_depth_m, 0.06);
});

test("the record is read at most once an hour", async (t) => {
  const time = clock(t);
  const net = services(t);
  net.reply.model = () => answer(frost(0));
  const client = new WeatherClient();
  await polled(client);
  time.pass(59 * MINUTE);
  await polled(client);
  assert.equal(net.asked("record").length, 1);
  time.pass(MINUTE);
  await polled(client);
  assert.equal(net.asked("record").length, 2);
});

test("between records each poll keeps the snow that lay at the one before", async (t) => {
  const time = clock(t);
  const net = services(t);
  net.reply.model = () => answer(frost(0));
  net.reply.record = () => answer(snowRecord(DROPPED));
  const client = new WeatherClient();
  await polled(client);
  time.pass(10 * MINUTE);
  const next = await client.fetch(PLACE);
  assert.equal(next.model.scene?.snow_depth_m, 0.06, "at once, with no request of its own");
  assert.equal(net.asked("record").length, 1);
});

test("a poll above freezing melts what was kept for the time since the poll before", async (t) => {
  const time = clock(t);
  const net = services(t);
  net.reply.model = () => answer(frost(0));
  net.reply.record = () => answer(snowRecord(DROPPED));
  const client = new WeatherClient();
  await polled(client);
  time.pass(15 * MINUTE);
  net.reply.model = () => answer(frost(0, 2));
  // A quarter of an hour at 2 degrees melts a millimetre.
  const thawing = (await client.fetch(PLACE)).model.scene?.snow_depth_m ?? NaN;
  assert.ok(Math.abs(thawing - 0.059) < 1e-6, String(thawing));
  time.pass(45 * MINUTE);
  net.reply.model = () => answer(frost(0, 40));
  assert.equal((await client.fetch(PLACE)).model.scene?.snow_depth_m, 0, "45 minutes at 40 degrees melt the rest");
  time.pass(15 * MINUTE);
  net.reply.model = () => answer(frost(0));
  assert.equal((await client.fetch(PLACE)).model.scene?.snow_depth_m, 0, "frost after the thaw has nothing to keep");
});

test("new snow in frost is drawn as the service reports it, and then kept", async (t) => {
  const time = clock(t);
  const net = services(t);
  net.reply.model = () => answer(frost(0.12));
  const client = new WeatherClient();
  assert.equal((await polled(client)).model.scene?.snow_depth_m, 0.12);
  time.pass(10 * MINUTE);
  net.reply.model = () => answer(frost(0));
  assert.equal((await client.fetch(PLACE)).model.scene?.snow_depth_m, 0.12);
});

for (const [name, reply] of [
  ["fails", () => answer({}, 503)],
  ["cannot be read", () => answer({ hourly: {} })],
] as const) {
  test(`a record that ${name} keeps what was known and is asked for again after ten minutes`, async (t) => {
    const time = clock(t);
    const net = services(t);
    net.reply.model = () => answer(frost(0));
    net.reply.record = () => answer(snowRecord(DROPPED));
    const client = new WeatherClient();
    await polled(client);
    time.pass(HOUR);
    net.reply.record = reply;
    assert.equal((await polled(client)).model.scene?.snow_depth_m, 0.06);
    assert.equal(net.asked("record").length, 2);
    time.pass(9 * MINUTE);
    await polled(client);
    assert.equal(net.asked("record").length, 2, "not before ten minutes have passed");
    time.pass(MINUTE);
    net.reply.record = () => answer(snowRecord([[-2, 0]]));
    assert.equal((await polled(client)).model.scene?.snow_depth_m, 0, "the record read at last says no snow lies");
    assert.equal(net.asked("record").length, 3);
  });
}

test("lying snow is never carried to another place", async (t) => {
  const net = services(t);
  net.reply.model = () => answer(frost(0));
  net.reply.record = () => answer(snowRecord(DROPPED));
  const client = new WeatherClient();
  await polled(client);
  const elsewhere = { ...PLACE, lat: 45.5, lon: -93.2 };
  net.reply.record = () => answer(snowRecord([[-2, 0]]));
  assert.equal((await client.fetch(elsewhere)).model.scene?.snow_depth_m, 0);
  await polled(client, elsewhere);
  assert.equal(net.asked("record").length, 2, "the new place's own record is read at once");
});

test("Reset forgets the lying snow", async (t) => {
  const net = services(t);
  net.reply.model = () => answer(frost(0));
  net.reply.record = () => answer(snowRecord(DROPPED));
  const client = new WeatherClient();
  await polled(client);
  client.forgetFoliage();
  assert.equal((await client.fetch(PLACE)).model.scene?.snow_depth_m, 0);
});

test("a cancelled job asks for no record", async (t) => {
  const net = services(t);
  net.reply.model = () => answer(frost(0));
  const client = new WeatherClient();
  const live = await client.fetch(PLACE);
  await client.refreshSnowCover(PLACE, live, () => false);
  assert.equal(net.asked("record").length, 0);
});

for (const success of [true, false]) {
  test(`a job cancelled while the record is asked for leaves ${success ? "the snapshot" : "the next request's time"} alone`, async (t) => {
    const net = services(t);
    net.reply.model = () => answer(frost(0));
    let wanted = true;
    net.reply.record = () => {
      wanted = false;
      return success ? answer(snowRecord(DROPPED)) : answer({}, 503);
    };
    const client = new WeatherClient();
    const live = await client.fetch(PLACE);
    await client.refreshSnowCover(PLACE, live, () => wanted);
    assert.equal(live.model.scene?.snow_depth_m, 0);
    wanted = true;
    net.reply.record = () => answer(snowRecord(DROPPED));
    await client.refreshSnowCover(PLACE, live);
    assert.equal(net.asked("record").length, 2, "the record is asked for again at once");
    assert.equal(live.model.scene?.snow_depth_m, 0.06);
  });
}

test("a reading with no scene asks for no record", async (t) => {
  const net = services(t);
  const reply = frost(0);
  net.reply.model = () => answer({ ...reply, current: { ...reply.current, visibility: null } });
  const client = new WeatherClient();
  const live = await client.fetch(PLACE);
  assert.equal(live.model.scene, null);
  await client.refreshSnowCover(PLACE, live);
  assert.equal(net.asked("record").length, 0);
});

// --- The lying snow is kept across a restart --------------------------------------

/** A saved-snow store in memory, counting its writes. */
function rememberedSnow(initial: unknown = null) {
  let value: unknown = initial;
  const writes: unknown[] = [];
  const store: SnowStore = {
    load: () => value,
    save(next) {
      writes.push(next);
      value = JSON.parse(JSON.stringify(next));
    },
  };
  return { store, writes, value: () => value };
}

test("the first poll after a restart draws the snow kept before it, before any record is read", async (t) => {
  const net = services(t);
  net.reply.model = () => answer(frost(0));
  net.reply.record = () => answer(snowRecord(DROPPED));
  const saved = rememberedSnow();
  await polled(new WeatherClient(undefined, saved.store));
  const restarted = new WeatherClient(undefined, saved.store);
  assert.equal((await restarted.fetch(PLACE)).model.scene?.snow_depth_m, 0.06);
  assert.equal(net.asked("record").length, 1, "the restarted client has not asked for the record yet");
});

test("saved snow melts for the time the app was off, at the temperature found on return", async (t) => {
  services(t).reply.model = () => answer(frost(0, 2));
  const saved = rememberedSnow({ key: "41.9742,-87.9073", lying: 0.06, at: Date.now() - 3 * HOUR });
  const depth = (await new WeatherClient(undefined, saved.store).fetch(PLACE)).model.scene?.snow_depth_m ?? NaN;
  assert.ok(Math.abs(depth - 0.048) < 1e-6, String(depth));
});

for (const [name, value] of [
  ["for another place", { key: "45.5000,-93.2000", lying: 0.06, at: Date.now() - HOUR }],
  ["older than seven days", { key: "41.9742,-87.9073", lying: 0.06, at: Date.now() - 8 * DAY }],
  ["from the future", { key: "41.9742,-87.9073", lying: 0.06, at: Date.now() + HOUR }],
  ["of an impossible depth", { key: "41.9742,-87.9073", lying: 99, at: Date.now() - HOUR }],
  ["that is not a record", "snow"],
] as const) {
  test(`saved snow ${name} is not used`, async (t) => {
    services(t).reply.model = () => answer(frost(0));
    const saved = rememberedSnow(value);
    assert.equal((await new WeatherClient(undefined, saved.store).fetch(PLACE)).model.scene?.snow_depth_m, 0);
  });
}

test("the saved snow is written only when it changes by a millimetre or more", async (t) => {
  const time = clock(t);
  const net = services(t);
  net.reply.model = () => answer(frost(0.06));
  const saved = rememberedSnow();
  const client = new WeatherClient(undefined, saved.store);
  await polled(client);
  assert.equal(saved.writes.length, 1);
  for (let i = 0; i < 4; i++) {
    time.pass(15 * MINUTE);
    await polled(client);
  }
  assert.equal(saved.writes.length, 1, "unchanged snow is not written again");
  time.pass(15 * MINUTE);
  net.reply.model = () => answer(frost(0.12));
  await polled(client);
  assert.equal(saved.writes.length, 2);
});

test("a store that fails to read or write does not withhold the weather", async (t) => {
  services(t).reply.model = () => answer(frost(0.06));
  const store: SnowStore = {
    load() {
      throw Error("Storage unreadable");
    },
    save() {
      throw Error("Storage full");
    },
  };
  assert.equal((await polled(new WeatherClient(undefined, store))).model.scene?.snow_depth_m, 0.06);
});
