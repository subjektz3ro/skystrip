// SPDX-License-Identifier: GPL-2.0-or-later
// How the weather and the sun are reduced to the steps the artwork is indexed
// by: the side the wind carries everything to, read back through the plan as
// the app does, and the light that details lit by the sky are drawn in. The
// calendar's part is in calendar.test.ts, the moon's in moon.test.ts and
// fog in fog.test.ts.
import assert from "node:assert/strict";
import test from "node:test";
import { ambientLight } from "../../shared/scene/conditions.ts";
import { inputFor, layer, preset } from "../helpers/scene.ts";

test("a wind from due north or due south carries rain, snow, streaks and smoke to the right", () => {
  const blown = (title: string, name: string, wind_dir: number | null) => {
    const weather = { ...preset(title).weather, wind_kmh: 40, wind_dir, temp_c: 0 };
    return layer(inputFor(title, "house", { weather }), name);
  };
  for (const [title, name] of [
    ["STORM", "rain"],
    ["STORM", "wind"],
    ["STORM", "chimney"],
    ["SNOWFALL", "snow"],
  ]) {
    const right = blown(title, name, 270);
    assert.notEqual(right, blown(title, name, 90), name);
    // Neither has any push across the panel; the sine of 180 degrees is only nearly zero.
    for (const along of [0, 180, 360]) assert.equal(blown(title, name, along), right, `${name} from ${along}`);
    assert.equal(blown(title, name, null), right, name + " with no direction reported");
  }
});

test("details lit by the sky are in the dark to six degrees down, and in twilight below three degrees up", () => {
  assert.equal(ambientLight(-6), 0, "six degrees down");
  assert.equal(ambientLight(-5.9), 1, "just above");
  assert.equal(ambientLight(2.9), 1, "just under three degrees up");
  assert.equal(ambientLight(3), 2, "three degrees up is day");
});
