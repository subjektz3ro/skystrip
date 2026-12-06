// SPDX-License-Identifier: GPL-2.0-or-later
// Native activity continues while JavaScript waits for a network or display reply.
import type { Element } from "./channel.ts";

/** An indeterminate wait: a named phase and the firmware's looping spinner. */
export function loadingElements(text = "PAINTING", retrying = false): Element[] {
  return [
    {
      id: "scene-loading",
      type: "text",
      text: retrying ? "TRYING AGAIN" : text,
      x: 36,
      y: 0,
      width: 72,
      align: "top_mid",
      font: "small",
      color: "#E2E2CEFF",
    },
    {
      id: "loading-activity",
      type: "animation",
      stock_path: "shared/spinner_front_8x8.anim",
      x: 32,
      y: 8,
      loop: true,
    },
  ];
}

/** Elapsed waiting time, not an estimate of when a provider will answer. */
export function waitingElement(since: number): Element {
  return {
    id: "weather-wait",
    type: "countdown",
    display: "back",
    x: 57,
    y: 28,
    timestamp: String(Math.floor(since / 1000)),
    direction: "time_since",
    show_hours: "when_non_zero",
  };
}
