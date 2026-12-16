// SPDX-License-Identifier: GPL-2.0-or-later
// Builds the app, starts its one-second tick and input listener, and shuts
// both down again. The firmware keeps the app alive only while a listener,
// timer or request is pending, so quitting means releasing all of them.
import { APP_ID, APP_NAME } from "../util/identity.ts";
import { AlertPresenter } from "../alerts/presenter.ts";
import { CapState } from "../alerts/cap-state.ts";
import { DisplayChannel } from "../display/channel.ts";
import { barWifi } from "../display/wifi.ts";
import type { BarWifi } from "../display/wifi.ts";
import { WeatherClient } from "../weather/client.ts";
import { LocationClient } from "../location/search.ts";
import { newSearch } from "./location-entry.ts";
import { SceneEngine } from "../scene/engine.ts";
import type { SceneProgress } from "../scene/engine.ts";
import { frame, stableLayout } from "./view.ts";
import { guarded } from "./context.ts";
import type { App, Job } from "./context.ts";
import { DEMO_IDLE_MS, leaveDemo } from "./demo-flow.ts";
import { handleInput } from "./input.ts";
import { createJobQueue } from "./job-queue.ts";
import { abandonJob, runJob } from "./jobs.ts";
import { cancelReadout, cancelStart, endReveal, nextReportPage, SCRUB_IDLE_MS, updateScene } from "./scene-flow.ts";
import { tutorialSettled, tutorialTick } from "./modes/tutorial.ts";
import { suggestedPreferences } from "./location-flow.ts";
import { createPainter } from "./painter.ts";
import { initialState, showsScene } from "./state.ts";
import { foliageStore, loadProfile, snowStore } from "./storage.ts";
import { stopAlertTimer, syncAlert } from "./warnings.ts";

const TICK_MS = 1000;
/** Keeps a report's scrolling text from being restarted by a lease renewal. */
const REPORT_RENEWAL_MARGIN_MS = 1000;

function logError(error: unknown): void {
  console.error(`${APP_NAME}: ${error instanceof Error ? error.message : String(error)}`);
}

/**
 * What the app is built on. `startApp` builds its own; a test passes stand-ins.
 * Each part that can fail is handed the app's error log.
 */
export interface AppServices {
  channel(logError: (error: unknown) => void): DisplayChannel;
  engine(
    channel: DisplayChannel,
    change: (progress: SceneProgress) => void,
    logError: (error: unknown) => void,
  ): SceneEngine;
  weatherClient(): WeatherClient;
  locations(): LocationClient;
  /** The bar's Wi-Fi as it says itself; rejects when the bar cannot say. */
  wifi(): Promise<BarWifi>;
}

const BAR_SERVICES: AppServices = {
  channel: (log) => new DisplayChannel(log),
  engine: (channel, change, log) => new SceneEngine(APP_ID, channel, change, log),
  weatherClient: () => new WeatherClient(foliageStore, snowStore),
  locations: () => new LocationClient(),
  wifi: barWifi,
};

function createApp(quit: () => Promise<void>, services: AppServices): App {
  const state = initialState();
  const channel = services.channel(logError);
  const warning = new AlertPresenter();

  const engine = services.engine(
    channel,
    (progress) => {
      if (app.stopped) return;
      state.sceneProgress = progress;
      tutorialSettled(state);
      if (progress.settled || progress.error) endReveal(app);
      app.redraw();
    },
    logError,
  );

  const painter = createPainter({
    application: APP_ID,
    channel,
    engine,
    warning,
    view: (now) => ({ elements: frame(state, now), layout: stableLayout(state, now) }),
    renewalHold: () => (state.report ? app.sceneFlow.reportUntil + REPORT_RENEWAL_MARGIN_MS : 0),
    stopped: () => app.stopped,
    logError,
  });

  const app: App = {
    id: APP_ID,
    launched: Date.now(),
    state,
    channel,
    engine,
    weatherClient: services.weatherClient(),
    locations: services.locations(),
    alerts: new CapState(),
    warning,
    painter,
    jobs: createJobQueue<Job>({
      run: (job, valid) => runJob(app, job, valid),
      abandoned: (job) => abandonJob(app, job),
      logError,
    }),
    refresh: {
      nextWeather: 0,
      weatherFailures: 0,
      manualRetryAt: 0,
      nextAlerts: 0,
      alertFailures: 0,
      foliagePending: false,
      offWifi: false,
      nextWifiCheck: 0,
      joiningSince: 0,
    },
    sceneFlow: {
      readoutTimer: null,
      startTimer: null,
      alertTimer: null,
      reportUntil: 0,
      lastTouched: 0,
      lastRain: -Infinity,
      demoEnteredScene: state.scene,
      renderedKey: "",
      renderedAt: 0,
    },
    live: null,
    stopped: false,
    preferencesStored: false,
    locationFromSettings: false,
    editOriginal: null,
    logError,
    wifi: () => services.wifi(),
    redraw() {
      const covered = warning.active || !showsScene(state) || Date.now() < state.readoutUntil;
      engine.pause(covered);
      painter.request();
    },
    quit,
  };
  return app;
}

function restoreProfile(app: App): void {
  const { state } = app;
  const profile = loadProfile();
  state.place = profile.place;
  state.scene = profile.scene;
  state.preferences = profile.preferences;
  app.preferencesStored = profile.preferencesStored;
  // Until preferences have been saved once, units and the clock follow the saved place.
  state.preferences = suggestedPreferences(app, state.place);
  state.search = newSearch(state.place);
  // A saved place skips setup and goes straight to weather.
  if (!state.place) return;
  state.zip = state.place.zip || state.zip;
  state.mode = "scene";
  state.weatherLoading = true;
}

/** Once a second: expire what is due, keep the scene current and poll when it is time. */
function tick(app: App): void {
  const { state, refresh } = app;
  const now = Date.now();
  app.alerts.expire(now);
  syncAlert(app);
  let changed = tutorialTick(state, now, app.painter.pending);
  if (state.mode === "report" && now >= app.sceneFlow.reportUntil) nextReportPage(app);
  if (state.forecast && now - app.sceneFlow.lastTouched >= SCRUB_IDLE_MS) {
    // An untouched forecast preview returns to live weather.
    cancelReadout(app);
    state.forecast = null;
    state.mode = "scene";
    changed = true;
  }
  if (state.mode === "demo" && now - app.sceneFlow.lastTouched >= DEMO_IDLE_MS) {
    leaveDemo(app);
    changed = true;
  }
  updateScene(app);
  app.engine.tick(now);
  // Nothing is fetched while the tutorial offer is up; see `answerOffer`.
  if (state.place && !app.jobs.busy && state.mode !== "offer") {
    const watching = state.mode === "scene" || state.mode === "report" || state.mode === "tutorial";
    if (refresh.offWifi) {
      // No poll can get through: the bar is asked instead, each minute, or every
      // few seconds while it is joining.
      if (now >= refresh.nextWifiCheck) app.jobs.enqueue("wifi");
    } else if (watching && now >= refresh.nextWeather) {
      app.jobs.enqueue("weather");
    } else if (now >= refresh.nextAlerts && app.weatherClient.metadata(state.place, now).coverage !== false) {
      app.jobs.enqueue("alerts");
    } else if (watching && refresh.foliagePending) {
      app.jobs.enqueue("foliage");
    }
  }
  if (changed || app.warning.due(now) || app.painter.due(now)) app.redraw();
}

export function startApp(services: AppServices = BAR_SERVICES): void {
  // `quit` is declared below; it runs only on input, after everything it uses exists.
  const app = createApp(quit, services);
  restoreProfile(app);

  // A throw is logged and the next tick or event carries on, rather than
  // ending in the firmware's handler.
  const timer = setInterval(() => {
    guarded(app, () => tick(app));
  }, TICK_MS);
  const unbind = listen("input", (event) => {
    guarded(app, () => handleInput(app, event));
  });

  async function quit(): Promise<void> {
    app.stopped = true;
    app.jobs.cancel();
    clearInterval(timer);
    cancelStart(app);
    cancelReadout(app);
    stopAlertTimer(app);
    await app.engine.stop();
    await app.painter.settled();
    await app.channel.idle();
    try {
      await app.channel.clear(app.id);
    } catch (error) {
      logError(error);
    }
    // The listener is the last thing keeping the app alive. Release it after
    // this callback returns, not from inside it.
    setTimeout(unbind, 0);
  }

  app.redraw();
  if (app.state.place) app.jobs.enqueue("weather");
}
