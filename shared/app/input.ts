// SPDX-License-Identifier: GPL-2.0-or-later
// Routes wheel and button events to the handler for the current screen.
import type { App } from "./context.ts";
import { cancelStart } from "./scene-flow.ts";
import { MODES } from "./modes/index.ts";
import { syncAlert } from "./warnings.ts";

/** The first gesture during a warning only acknowledges it. */
function acknowledgedWarning(app: App): boolean {
  app.alerts.expire(Date.now());
  syncAlert(app);
  if (!app.alerts.acknowledge()) return false;
  syncAlert(app);
  return true;
}

export function handleInput(app: App, event: BusyInputEvent): void {
  if (app.stopped) return;
  const turned = event.key === "encoder";
  // Buttons act on `short` (a completed press), never on the `press` edge,
  // so holds and repeats cannot trigger anything.
  if (!turned && event.action !== "short") return;
  if (acknowledgedWarning(app)) return;

  const handler = MODES[app.state.mode];
  if (event.key === "encoder") {
    if (handler.turn) handler.turn(app, event.delta);
  } else {
    // Any other button ends a pending Start double-press.
    if (event.key !== "start") cancelStart(app);
    if (handler.press) handler.press(app, event.key);
  }
  // Most handlers only change state. One that already asked for a redraw, such
  // as the forecast wheel, costs nothing more: requests made in the same turn
  // are drawn from one build of the view.
  app.redraw();
}
