// SPDX-License-Identifier: GPL-2.0-or-later
// Brings the on-screen weather warning in line with the current alert.
import { deadlineLabel } from "../alerts/deadline.ts";
import { guarded } from "./context.ts";
import type { App } from "./context.ts";
import { clockAt } from "./local-clock.ts";
import { cancelReadout, cancelStart, updateScene } from "./scene-flow.ts";

const ALERT_FRAME_MS = 200;

export function syncAlert(app: App): void {
  const { state, warning, sceneFlow } = app;
  const now = Date.now();
  const alert = app.alerts.current;
  const clock = state.preferences.clock;
  const expiry = alert ? deadlineLabel(alert, now, (at) => clockAt(app, at), clock) : "";
  const wasActive = warning.active;
  if (!warning.update(alert?.event || null, expiry, app.alerts.acknowledged)) return;
  if (warning.active) {
    // A live warning interrupts previews and drops pending gestures, so that
    // acknowledging it cannot replay a scene change or open a report.
    cancelStart(app);
    cancelReadout(app);
    state.forecast = null;
    if (state.mode === "report") {
      state.mode = "scene";
      state.report = null;
    }
    if (!wasActive) updateScene(app, true);
  }
  state.alert = warning.labels || null;
  if (warning.active && sceneFlow.alertTimer === null) {
    sceneFlow.alertTimer = setInterval(() => guarded(app, app.redraw), ALERT_FRAME_MS);
  } else if (!warning.active && sceneFlow.alertTimer !== null) {
    clearInterval(sceneFlow.alertTimer);
    sceneFlow.alertTimer = null;
  }
  app.redraw();
}

export function stopAlertTimer(app: App): void {
  if (app.sceneFlow.alertTimer !== null) clearInterval(app.sceneFlow.alertTimer);
  app.sceneFlow.alertTimer = null;
}
