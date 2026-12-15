// SPDX-License-Identifier: GPL-2.0-or-later
// The running app: its state, the services it talks to and the few actions
// every part of the controller needs.
import type { AlertPresenter } from "../alerts/presenter.ts";
import type { CapState } from "../alerts/cap-state.ts";
import type { DisplayChannel } from "../display/channel.ts";
import type { BarWifi } from "../display/wifi.ts";
import type { LiveWeather, WeatherClient } from "../weather/client.ts";
import type { LocationClient } from "../location/search.ts";
import type { SceneEngine } from "../scene/engine.ts";
import type { Preferences } from "../model/preferences.ts";
import type { SceneName } from "../model/scene.ts";
import type { JobQueue } from "./job-queue.ts";
import type { Painter } from "./painter.ts";
import type { State } from "./state.ts";

export type Job = "auto" | "locate" | "search" | "weather" | "alerts" | "foliage" | "wifi";
type Timer = ReturnType<typeof setTimeout>;

/** When the next poll of each source is due, and how often it has failed. */
interface RefreshSchedule {
  nextWeather: number;
  weatherFailures: number;
  /** Start may retry a failed download no earlier than this. */
  manualRetryAt: number;
  nextAlerts: number;
  alertFailures: number;
  foliagePending: boolean;
  /**
   * The bar said it is off Wi-Fi or joining it: polls wait, and the bar is
   * asked again at `nextWifiCheck`.
   */
  offWifi: boolean;
  nextWifiCheck: number;
  /** When the bar was first found joining in the present spell; 0 otherwise. */
  joiningSince: number;
}

/** Timers and bookkeeping behind the live scene, its readout and reports. */
interface SceneFlow {
  /** Pending end of the wheel readout. */
  readoutTimer: Timer | null;
  /** Pending single-press action, waiting to see whether a second press follows. */
  startTimer: Timer | null;
  /** Redraws the animated warning while one is showing. */
  alertTimer: Timer | null;
  reportUntil: number;
  /**
   * The last wheel movement or scene change: the forecast preview and demo
   * weather time out from it.
   */
  lastTouched: number;
  /** When live weather last had rain; long ago if never. */
  lastRain: number;
  /** The scene that was showing when demo weather was opened. */
  demoEnteredScene: SceneName;
  /** Identifies the scene last sent to the engine, and when. */
  renderedKey: string;
  renderedAt: number;
}

export interface App {
  /** Application id, used as the display namespace. */
  readonly id: string;
  readonly launched: number;
  readonly state: State;
  readonly channel: DisplayChannel;
  readonly engine: SceneEngine;
  readonly weatherClient: WeatherClient;
  readonly locations: LocationClient;
  readonly alerts: CapState;
  readonly warning: AlertPresenter;
  readonly painter: Painter;
  readonly jobs: JobQueue<Job>;
  readonly refresh: RefreshSchedule;
  readonly sceneFlow: SceneFlow;

  /** The last complete weather snapshot for the saved place. */
  live: LiveWeather | null;
  stopped: boolean;
  /** False until preferences have been saved once; see `suggestedPreferences`. */
  preferencesStored: boolean;
  /** The location editor was opened from Settings and returns there. */
  locationFromSettings: boolean;
  /** The draft as it was before the field being edited was changed. */
  editOriginal: Preferences | null;

  logError(error: unknown): void;
  /** The bar's Wi-Fi, as it says itself; rejects when it cannot say. */
  readonly wifi: () => Promise<BarWifi>;
  /** Repaints the UI and pauses the scene while something covers it. */
  redraw(): void;
  readonly quit: () => Promise<void>;
}

/**
 * Runs `work`, logging what it throws instead of passing it on. The tick, input
 * and the controller's timers go through this; the scene engine, the painter
 * and the job queue catch their own failures.
 */
export function guarded(app: App, work: () => void): void {
  try {
    work();
  } catch (error) {
    app.logError(error);
  }
}
