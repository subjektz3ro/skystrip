// SPDX-License-Identifier: GPL-2.0-or-later
// The whole app under test: fake time, storage, input, display and weather,
// with the app's own code in between.
//
// The app is started with its own classes, built by the harness so that their
// side effects can be faked on each instance: the display channel's draws, the
// scene engine's requests and the weather client's downloads. The firmware's
// globals (`localStorage`, `listen`, `fetch`, the timers) are replaced, and
// restored when the test ends.
import { setImmediate as settle } from "node:timers/promises";
import type { TestContext } from "node:test";
import { startApp } from "../../shared/app/app.ts";
import type { AppServices } from "../../shared/app/app.ts";
import { LocationClient } from "../../shared/location/search.ts";
import { APP_ID } from "../../shared/util/identity.ts";
import { SceneEngine } from "../../shared/scene/engine.ts";
import type { SceneProgress } from "../../shared/scene/engine.ts";
import type { Asset } from "../../shared/scene/catalog.ts";
import { WeatherClient } from "../../shared/weather/client.ts";
import type { LiveWeather } from "../../shared/weather/client.ts";
import { DisplayChannel, LEASE_SECONDS } from "../../shared/display/channel.ts";
import type { BarWifi } from "../../shared/display/wifi.ts";
import { HOUR } from "../../shared/util/time.ts";
import type { SceneInput, SceneWeather } from "../../shared/model/scene.ts";
import { fakeClock } from "./clock.ts";
import { sceneWeather } from "./scene.ts";
import { clearHours, PLACE } from "./weather.ts";

/**
 * An element as a test reads it back from the JSON of a draw request. Looser
 * than the firmware's element union, so a test can look at any field by name.
 */
export interface Drawn {
  id: string;
  type: string;
  x: number;
  y: number;
  display?: string;
  text?: string;
  data?: string;
  path?: string;
  stock_path?: string;
  timestamp?: string;
  direction?: string;
  show_hours?: string;
  section?: string;
  loop?: boolean;
  opacity?: number;
  await_previous_end?: boolean;
  z_index?: number;
  timeout?: number;
  display_until?: string;
}

/** The body of one draw request. */
export interface Draw {
  elements: Drawn[];
  /** The colour the bar's notification light is asked to show, on a reminder. */
  led_notification_color?: string;
}

/** An element on the fake bar, and when its lease runs out. */
type Shown = Drawn & { until: number };

/** Input as the harness sends it; the wheel may report several detents at once. */
interface Input {
  key: string;
  action?: string;
  delta?: number;
}

type InputHandler = (event: Input) => void;

/**
 * Where the fake clock starts unless a test says otherwise: 12:15 in Chicago on
 * 29 November 2026.
 */
const DEFAULT_NOW = Date.UTC(2026, 10, 29, 18, 15);

/** The storage key the app keeps its place under. */
const PLACE_KEY = "location-v1";

/** What the recording engine reports for every scene it is asked for: drawn and in place. */
const SCENE_IN_PLACE: SceneProgress = { ready: true, building: false, error: false, settled: true };

/** A fair day in Chicago: the live conditions `now`, and 25 clear, slowly cooling hours. */
export function weather(at = Date.now(), offset = -21600, now: Partial<SceneWeather> = {}): LiveWeather {
  return {
    model: {
      at,
      offset,
      offsetAt: at,
      timezone: "America/Chicago",
      current: { at, tempC: 10, feelsC: 8, description: "Clear" },
      scene: sceneWeather(now),
      hours: clearHours(Math.floor(at / HOUR) * HOUR, 25, (i) => ({
        tempC: 10 - i / 2,
        scene: sceneWeather({ temp_c: 10 - i / 2 }),
      })),
    },
    station: null,
    fetchedAt: at,
  };
}

/**
 * As `weather`, but from two hours on it snows, and every hour is a degree
 * colder than the last.
 */
export function snowAhead(at = Date.now()): LiveWeather {
  const live = weather(at);
  live.model.hours = live.model.hours.map((hour, i) => ({
    ...hour,
    tempC: -i,
    feelsC: -i - 2,
    windKmh: 20,
    rainChance: i >= 2 ? 90 : 0,
    description: i >= 2 ? "Snow" : "Clear",
    scene: sceneWeather({ temp_c: -i, snow: i >= 2, snow_depth_m: i >= 2 ? 0.2 : 0, cloud_frac: i >= 2 ? 1 : 0.2 }),
  }));
  return live;
}

/** A promise a test settles by hand, to hold a request open for as long as it likes. */
export function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

export interface AppHarnessOptions {
  /**
   * Where the fake clock starts, in epoch milliseconds. Defaults to 12:15 in
   * Chicago on 29 November 2026.
   */
  now?: number;
  /** Start with nothing saved, so the app opens on first-run setup. */
  setup?: boolean;
  /**
   * Storage entries to start with, as key and value. One for the place replaces
   * the default saved place.
   */
  stored?: [string, string][];
  /**
   * Run the real scene engine, which draws each scene and reports it in place
   * only once the bar has accepted the draw, instead of reporting every scene
   * in place as soon as it is asked for.
   */
  realEngine?: boolean;
}

/** A `localStorage` that records every write and can be made to fail like full flash. */
function fakeStorage(t: TestContext, initial: [string, string][]) {
  const saved = new Map<string, string>(initial);
  const writes: string[] = [];
  let failing = false;
  let failingKey: string | undefined;
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => saved.get(key) || null,
      setItem: (key: string, value: string) => {
        if (failing && (!failingKey || failingKey === key)) throw Error("Storage full");
        writes.push(key);
        saved.set(key, value);
      },
      clear: () => {
        if (failing) throw Error("Storage full");
        writes.push("clear");
        saved.clear();
      },
    },
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, "localStorage", original);
    else Reflect.deleteProperty(globalThis, "localStorage");
  });
  return {
    saved,
    writes,
    failSave(fail = true, key?: string) {
      failing = fail;
      failingKey = key;
    },
  };
}

/** The firmware's `listen`: keeps the app's input handler, and counts how often it is released. */
function fakeInput(t: TestContext) {
  let handler: InputHandler = () => {};
  let unbound = 0;
  Object.assign(globalThis, {
    listen: (_event: string, onInput: InputHandler) => {
      handler = onInput;
      return () => {
        unbound++;
      };
    },
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, "listen");
  });
  return {
    send: (event: Input) => handler(event),
    unbound: () => unbound,
  };
}

/** Records every scene the app asks the engine for. The engine itself runs only when `real`. */
function recordingEngine(real: boolean) {
  const scenes: SceneInput[] = [];
  const previews: Asset[] = [];
  const pauses: boolean[] = [];
  let failNext = false;
  const build: AppServices["engine"] = (channel, change, logError) => {
    const engine = new SceneEngine(APP_ID, channel, change, logError);
    const request = engine.request.bind(engine);
    const pause = engine.pause.bind(engine);
    engine.request = (value: SceneInput | Asset) => {
      if (failNext) {
        failNext = false;
        throw Error("Scene could not be planned");
      }
      if ("path" in value) previews.push(value);
      else scenes.push(value);
      if (real) request(value);
      else change(SCENE_IN_PLACE);
    };
    engine.pause = (paused: boolean) => {
      pauses.push(paused);
      pause(paused);
    };
    return engine;
  };
  return {
    scenes,
    previews,
    build,
    paused: () => pauses.at(-1),
    failNext: () => {
      failNext = true;
    },
  };
}

/**
 * The bar's display. Every draw is recorded, then applied to `visible` the
 * way the firmware would: an element stays until it is retired or its lease
 * runs out.
 */
function fakeDisplay() {
  const draws: Draw[] = [];
  const visible = new Map<string, Shown>();
  let loseNextReply = false;
  let refusing = false;
  let held: Promise<void> | null = null;
  let sceneHeld: Promise<void> | null = null;

  function apply(draw: Draw): void {
    for (const element of draw.elements) {
      if (element.display_until === "1") visible.delete(element.id);
      else visible.set(element.id, { ...element, until: Date.now() + (element.timeout || LEASE_SECONDS) * 1000 });
    }
  }

  let clears = 0;
  const build: AppServices["channel"] = (logError) => {
    const channel = new DisplayChannel(logError);
    // The painter marks its draws as `ui`; the scene engine's are not marked.
    channel.draw = async (body: string, ui = false) => {
      const draw: Draw = JSON.parse(body);
      draws.push(draw);
      // Firmware refuses the whole request, including its LED, without an element.
      if (!draw.elements.length) throw new Error("Display unavailable (400): Elements array is empty");
      const hold = held || (ui ? null : sceneHeld);
      if (hold) await hold;
      if (refusing) return false;
      apply(draw);
      if (loseNextReply) {
        loseNextReply = false;
        return false;
      }
      return true;
    };
    channel.clear = async () => {
      clears++;
      visible.clear();
    };
    return channel;
  };

  return {
    draws,
    visible,
    expireLeases() {
      for (const [id, element] of visible) if (element.until <= Date.now()) visible.delete(id);
    },
    build,
    cleared: () => clears,
    lose() {
      loseNextReply = true;
    },
    refuse(refuse = true) {
      refusing = refuse;
    },
    holdDraw(until: Promise<void> | null) {
      held = until;
    },
    holdSceneDraw(until: Promise<void> | null) {
      sceneHeld = until;
    },
  };
}

/** The weather service, and a network that fails any request a test did not expect. */
function fakeServices(t: TestContext) {
  let conditions: Partial<SceneWeather> = {};
  const client = new WeatherClient();
  const fetchWeather = t.mock.method(client, "fetch", async () => weather(Date.now(), undefined, conditions));
  const refreshFoliage = t.mock.method(client, "refreshFoliage", async () => {});
  const refreshSnowCover = t.mock.method(client, "refreshSnowCover", async () => {});
  const metadata = t.mock.method(client, "metadata", () => ({ coverage: false, timezone: null }));
  const fetch = t.mock.method(globalThis, "fetch", async () => {
    throw Error("Unexpected external request");
  });
  return {
    client,
    fetchWeather,
    refreshFoliage,
    refreshSnowCover,
    metadata,
    fetch,
    setConditions(value: Partial<SceneWeather>) {
      conditions = value;
    },
  };
}

/**
 * What the bar says about its Wi-Fi: on (true), off (false), still joining, or
 * "fail" when it cannot say.
 */
type WifiAnswer = boolean | "joining" | "fail" | Promise<boolean>;

/** The bar's answer about its Wi-Fi: on, unless a test says otherwise. */
function fakeWifi() {
  let answer: WifiAnswer = true;
  let asks = 0;
  return {
    async wifi(): Promise<BarWifi> {
      asks++;
      if (answer === "fail") throw new Error("Wi-Fi status unavailable (503)");
      if (answer === "joining") return "joining";
      return (await answer) ? "on" : "off";
    },
    set(value: WifiAnswer) {
      answer = value;
    },
    asks: () => asks,
  };
}

/**
 * Starts from a saved place in fair weather, with nothing else stored. Time
 * only moves through `advance`, one due timer at a time, and every draw is
 * applied to `visible` the way the firmware would: elements stay until retired
 * or until their lease runs out.
 */
export function appHarness(t: TestContext, options: AppHarnessOptions = {}) {
  const clock = fakeClock(t, options.now ?? DEFAULT_NOW);
  const savedPlace: [string, string][] = options.setup ? [] : [[PLACE_KEY, JSON.stringify(PLACE)]];
  const storage = fakeStorage(t, [...savedPlace, ...(options.stored || [])]);
  const input = fakeInput(t);
  const errors: unknown[] = [];
  t.mock.method(console, "error", (error: unknown) => errors.push(error));
  const engine = recordingEngine(!!options.realEngine);
  const display = fakeDisplay();
  const services = fakeServices(t);
  const wifi = fakeWifi();

  return {
    /** What storage holds now, by key. */
    saved: storage.saved,
    /** The key of every storage write so far, in order; a wipe is recorded as "clear". */
    writes: storage.writes,
    /** Every scene the app has asked the engine for, oldest first. */
    scenes: engine.scenes,
    previews: engine.previews,
    /** Everything the app has reported through `console.error`. */
    errors,
    /** The body of every draw request, oldest first, whether or not it was accepted. */
    draws: display.draws,
    /** What the bar is showing: every accepted element not yet retired or expired, by id. */
    visible: display.visible,

    /** Launches the app and lets its first draws and requests settle. */
    async start() {
      startApp({
        channel: display.build,
        engine: engine.build,
        weatherClient: () => services.client,
        locations: () => new LocationClient(),
        wifi: wifi.wifi,
      });
      await settle();
    },
    /**
     * Moves the clock on by `ms`, then drops elements whose lease has run out.
     * Each timer that falls due on the way runs by itself at its own time, and
     * the promise callbacks it leaves run before the next timer, even one due
     * at the same instant: the one-second tick sees every second in turn, and
     * a reply that comes back during the window is handled when it arrives. A
     * timer set on the way counts from when it was set, so a chain of timers
     * runs out within one call.
     */
    async advance(ms: number) {
      await clock.advance(ms);
      display.expireLeases();
    },
    /**
     * Sends a button event. "ok" is the wheel's press; `action` defaults to a
     * completed short press.
     */
    async press(key: string, action = "short") {
      input.send({ key, action });
      await settle();
    },
    /** Turns the wheel by `delta` detents; negative is anticlockwise. */
    async turn(delta = 1) {
      input.send({ key: "encoder", delta });
      await settle();
    },

    /**
     * The mocked `WeatherClient.fetch`: fair weather over `setConditions`
     * unless a test replaces it.
     */
    fetchWeather: services.fetchWeather,
    refreshFoliage: services.refreshFoliage,
    /** The mocked `WeatherClient.refreshSnowCover`: no record is read unless a test replaces it. */
    refreshSnowCover: services.refreshSnowCover,
    /**
     * The mocked `WeatherClient.metadata`: no warnings coverage by default, so
     * nothing polls for alerts.
     */
    metadata: services.metadata,
    /** The mocked global `fetch`, which rejects until a test gives it an implementation. */
    fetch: services.fetch,
    /** Sets the live conditions the next weather poll reports, over the fair default. */
    setConditions: services.setConditions,
    /**
     * What the bar answers about its Wi-Fi: on by default, false for off,
     * "joining", "fail" when it cannot say, or a promise a test settles later.
     */
    setWifi: wifi.set,
    /** How many times the app has asked the bar about its Wi-Fi. */
    wifiChecks: wifi.asks,

    /**
     * The text of every visible text element: on the front display ("front"),
     * the rear display ("back"), or both.
     */
    texts: (side?: string) =>
      [...display.visible.values()]
        .filter((element) => !side || (element.display || "front") === side)
        .flatMap((element) => (element.text ? [element.text] : [])),
    /** Ids of the control hints on the front display, sorted. */
    hints: () =>
      [...display.visible.values()]
        // The painter appends a generation number to every id it draws.
        .map((element) => /^hint-(press|start|back)-[01](?=-|$)/.exec(element.id)?.[0])
        .filter(Boolean)
        .sort(),
    /**
     * The visible elements the view calls `id`. The painter appends a
     * generation number to every id it draws, so `"hint-start-0"` finds `"hint-start-0-12"`.
     */
    onBar: (id: string) =>
      [...display.visible.values()].filter((element) => new RegExp(`^${id}(-\\d+)?$`).test(element.id)),
    /** How many times the app has released its input listener. */
    unbound: input.unbound,
    /** How many times the app has wiped its own drawing from the display. */
    cleared: display.cleared,
    /** Whether the app last told the scene engine that the scene is covered. */
    paused: engine.paused,
    /** Makes the app's next scene request throw, as a scene that cannot be planned would. */
    failNextScene: engine.failNext,
    /** How many intervals the app is still holding. */
    intervals: clock.intervals,

    /**
     * Makes storage writes fail, all of them or only those to `key`; `false`
     * lets them succeed again.
     */
    failSave: storage.failSave,
    /**
     * Applies the next draw to the bar but reports it as failed, like a reply
     * lost on the way back.
     */
    lose: display.lose,
    /** Makes the bar refuse every draw without applying it, until called with `false`. */
    refuse: display.refuse,
    /** Keeps every draw unanswered until the promise resolves; `null` answers at once again. */
    holdDraw: display.holdDraw,
    /**
     * As `holdDraw`, for the scene engine's draws only: the menus and readouts
     * are answered as usual.
     */
    holdSceneDraw: display.holdSceneDraw,
  };
}

/** What a helper that drives the app takes. */
export type AppHarness = ReturnType<typeof appHarness>;
