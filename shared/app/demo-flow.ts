// SPDX-License-Identifier: GPL-2.0-or-later
// Entering and leaving demo weather.
import { DEMO_PRESETS } from "../scene/demo.ts";
import type { App } from "./context.ts";
import { cancelReadout, cancelStart, readout } from "./scene-flow.ts";
import { clearMessage } from "./state.ts";
import { saveScene } from "./storage.ts";

/** Demo weather returns to Settings by itself after this long untouched. */
export const DEMO_IDLE_MS = 180_000;

export function enterDemo(app: App): void {
  const { state, sceneFlow } = app;
  cancelStart(app);
  state.mode = "demo";
  state.demo = 0;
  state.forecast = null;
  clearMessage(state);
  sceneFlow.demoEnteredScene = state.scene;
  sceneFlow.lastTouched = Date.now();
  readout(app, DEMO_PRESETS[0].title);
}

/** Back to the Settings menu, where demo weather was opened. */
export function leaveDemo(app: App): void {
  const { state, sceneFlow } = app;
  cancelReadout(app);
  state.mode = "settings";
  // Take the demo scene down under the menu, so closing Settings shows the
  // live scene loading rather than a moment of the demo.
  sceneFlow.renderedKey = "";
  app.engine.invalidate();
  // Scenes chosen during the demo are kept, with one write on the way out.
  if (state.scene !== sceneFlow.demoEnteredScene) {
    try {
      saveScene(state.scene);
    } catch (error) {
      app.logError(error);
    }
  }
}
