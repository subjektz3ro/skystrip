// SPDX-License-Identifier: GPL-2.0-or-later
// The scene demo screen.
import { DEMO_PRESETS } from "../../scene/demo.ts";
import { loadingElements } from "../../display/loading.ts";
import { SCENE_LABELS } from "../../scene/scenes.ts";
import { readingOut, title } from "./parts.ts";
import type { Canvas } from "./parts.ts";

export function demoScreen({ state, now, elements, rear }: Canvas): void {
  const preset = DEMO_PRESETS[state.demo];
  if (state.revealing) elements.push(...loadingElements(state.readoutLabel || preset.title, state.sceneProgress.error));
  else if (readingOut(state, now)) elements.push(title(state.readoutLabel || preset.title));
  else if (!state.sceneProgress.ready) elements.push(...loadingElements("PAINTING", state.sceneProgress.error));
  rear("heading", `SCENE DEMO ${state.demo + 1}/${DEMO_PRESETS.length}`, 2);
  rear("preset", preset.label, 17);
  rear("scene-name", SCENE_LABELS[state.scene], 30);
  rear("turn", "Turn: weather", 45);
  rear("start", "Start: scene", 57);
  rear("back", "Press / Back: settings", 70);
}
