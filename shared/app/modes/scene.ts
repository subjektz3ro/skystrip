// SPDX-License-Identifier: GPL-2.0-or-later
// Input on the live scene and the written report.
import type { App } from "../context.ts";
import { backToLive, cancelReadout, cancelStart, nextReportPage, scrub, startPress } from "../scene-flow.ts";
import { openSettings } from "../settings-flow.ts";
import type { ModeHandler } from "./types.ts";
import { weatherMissing } from "../state.ts";

function retryWeather(app: App): void {
  cancelStart(app);
  cancelReadout(app);
  const idle = !app.state.weatherLoading && !app.jobs.busy;
  if (idle && Date.now() >= app.refresh.manualRetryAt) app.jobs.enqueue("weather");
}

export const scene: ModeHandler = {
  turn: scrub,
  press(app, button) {
    const previewing = !!app.state.forecast;
    if (button === "start") {
      if (!previewing && weatherMissing(app.state, Date.now())) retryWeather(app);
      else startPress(app);
    } else if (previewing) {
      if (button === "ok" || button === "back") backToLive(app);
    } else if (button === "ok") {
      openSettings(app);
    } else if (button === "back") {
      void app.quit().catch(app.logError);
    }
  },
};

export const report: ModeHandler = {
  turn: scrub,
  press(app, button) {
    if (button === "start") nextReportPage(app);
    else backToLive(app);
  },
};
