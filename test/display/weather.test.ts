// SPDX-License-Identifier: GPL-2.0-or-later
// Read the report header back as pixels, including its boundary with the text and control hint.
import assert from "node:assert/strict";
import test from "node:test";
import { reportIdentity } from "../../shared/display/weather.ts";
import { hintElement } from "../../shared/display/hints.ts";
import { WEATHER_ICONS } from "../../shared/model/weather.ts";
import { composite } from "../helpers/xpm.ts";

const ICONS = [...WEATHER_ICONS, "unknown"] as const;

test("every weather header fits above the scrolling row and leaves a gap before Start", () => {
  for (const icon of ICONS) {
    for (const title of ["NOW", "TODAY"] as const) {
      const header = reportIdentity(icon, title);
      assert.equal(header.type, "xpmbitmap");
      if (header.type !== "xpmbitmap") throw new Error("expected a bitmap");
      const [width, height] = header.data.split("\n")[1].split(" ").map(Number);
      assert.equal(header.display, "front");
      assert.equal(header.x, 0);
      assert.equal(header.y, 0);
      assert.ok(width < hintElement("start", 0).x!);
      assert.ok(height < 8, "a clear row before the scrolling text");
      const pixels = composite([header, hintElement("start", 0)]);
      assert.ok(pixels.some((value) => value > 0));
      assert.ok(
        pixels.slice(8 * 72 * 3).every((value) => value === 0),
        "no ink in the scrolling row",
      );
    }
  }
});

test("weather symbols remain distinguishable with the same page name", () => {
  const symbols = ICONS.map((icon) => Buffer.from(composite([reportIdentity(icon, "NOW")])).toString("hex"));
  assert.equal(new Set(symbols).size, ICONS.length);
});

test("the page name changes while its weather symbol and geometry stay put", () => {
  const now = reportIdentity("rain", "NOW");
  const today = reportIdentity("rain", "TODAY");
  const nowPixels = composite([now]);
  const todayPixels = composite([today]);
  assert.equal(now.id, today.id);
  assert.deepEqual([now.x, now.y], [today.x, today.y]);
  for (let y = 0; y < 7; y++) {
    const start = y * 72 * 3;
    assert.deepEqual(nowPixels.slice(start, start + 9 * 3), todayPixels.slice(start, start + 9 * 3));
  }
  assert.notDeepEqual(nowPixels, todayPixels, "NOW and TODAY have different lettering");
});
