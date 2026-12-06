// SPDX-License-Identifier: GPL-2.0-or-later
// When a screen widget can be reused, and which of its fields that depends on.
import assert from "node:assert/strict";
import test from "node:test";
import type { Element } from "../../shared/display/channel.ts";
import { sameWidget, WIDGET_STYLE_FIELDS } from "../../shared/display/ui-elements.ts";
import { screenFixtures } from "../helpers/ui-fixtures.ts";

/** A line of text on the rear display. */
function label(): Extract<Element, { type: "text" }> {
  return {
    id: "scene-name",
    type: "text",
    text: "Skyline 10/80",
    x: 3,
    y: 28,
    display: "back",
    font: "small",
    color: "#FFFFFFFF",
  };
}

/** The opaque rectangle behind the rear display's text. */
function background(): Extract<Element, { type: "rectangle" }> {
  return { id: "back-bg", type: "rectangle", fill_colors: ["#000000FF"], width: 160, height: 80 };
}

test("a widget whose text alone changed is reused", () => {
  assert.equal(sameWidget(label(), { ...label(), text: "Skyline 20/80" }), true);
});

test("a widget whose id, type, position or appearance changed is replaced, whichever way round they are compared", () => {
  const before = label();
  for (const change of [
    { id: "another" },
    { x: 4 },
    { y: 29 },
    { display: "front" },
    { font: "condensed" },
    { color: "#FFC000FF" },
    { type: "image" },
    { width: 72 },
    { scroll_rate: 1400 },
    { z_index: 32 },
  ]) {
    const changed = { ...before, ...change } as Element;
    assert.equal(sameWidget(before, changed), false, JSON.stringify(change));
    assert.equal(sameWidget(changed, before), false, JSON.stringify(change) + ", reversed");
  }
});

test("an animation that plays another file, section or looping is replaced", () => {
  const cue: Element = {
    id: "animation",
    type: "animation",
    path: "appmeta/ui/buttons.anim",
    section: "start",
    loop: true,
  };
  assert.equal(sameWidget(cue, { ...cue }), true, "the same cue");
  for (const change of [{ path: "appmeta/ui/other.anim" }, { section: "other" }, { loop: false }]) {
    assert.equal(sameWidget(cue, { ...cue, ...change } as Element), false, JSON.stringify(change));
  }
});

test("a different stock animation is replaced instead of retaining the old file", () => {
  const before: Element = {
    id: "activity",
    type: "animation",
    stock_path: "shared/spinner_front_8x8.anim",
    loop: true,
  };
  assert.equal(sameWidget(before, { ...before, stock_path: "shared/spinner_back_16x16.anim" }), false);
});

test("a rectangle with the same fill colours is reused", () => {
  assert.equal(sameWidget(background(), background()), true);
});

test("a rectangle whose fill colours changed, or gained one, is replaced", () => {
  assert.equal(sameWidget(background(), { ...background(), fill_colors: ["#FFFFFFFF"] }), false, "another colour");
  assert.equal(
    sameWidget(background(), { ...background(), fill_colors: ["#000000FF", "#FFFFFFFF"] }),
    false,
    "a second colour",
  );
});

test("every field a screen widget uses is either compared for reuse or updatable in place", () => {
  const known = new Set<string>([...WIDGET_STYLE_FIELDS, "id", "type", "text", "data", "fill_colors"]);
  for (const [name, elements] of Object.entries(screenFixtures().fixtures)) {
    for (const element of elements) {
      for (const key of Object.keys(element)) {
        assert.ok(known.has(key), `${name}: ${element.id} uses unchecked field ${key}`);
      }
    }
  }
});
