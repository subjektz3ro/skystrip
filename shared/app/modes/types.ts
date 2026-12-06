// SPDX-License-Identifier: GPL-2.0-or-later
// The shape of a mode's input handlers.
import type { App } from "../context.ts";

type Button = "ok" | "start" | "back";

/** What the wheel and a short button press do on one screen. */
export interface ModeHandler {
  turn?(app: App, delta: number): void;
  press?(app: App, button: Button): void;
}
