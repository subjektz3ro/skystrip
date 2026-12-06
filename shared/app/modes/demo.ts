// SPDX-License-Identifier: GPL-2.0-or-later
// Input in demo weather: the wheel steps through conditions, Start through scenes.
import { mod } from "../../util/math.ts";
import { DEMO_PRESETS } from "../../scene/demo.ts";
import { leaveDemo } from "../demo-flow.ts";
import { readout, showNextScene } from "../scene-flow.ts";
import type { ModeHandler } from "./types.ts";

export const demo: ModeHandler = {
  turn(app, delta) {
    const { state } = app;
    state.demo = mod(state.demo + delta, DEMO_PRESETS.length);
    app.sceneFlow.lastTouched = Date.now();
    readout(app, DEMO_PRESETS[state.demo].title);
  },
  press(app, button) {
    if (button !== "start") {
      leaveDemo(app);
      return;
    }
    showNextScene(app);
  },
};
