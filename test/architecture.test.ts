// SPDX-License-Identifier: GPL-2.0-or-later
// The shape of the source tree: what the firmware entry point pulls in, and
// which folder may import which.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const IMPORT = /\b(?:import|export)\s+(type\s+)?(?:[^;'"]*?\s+from\s+)?["'](\.[^"']+)["']/g;

/** The relative imports of a source file, as repo-relative paths. */
function imports(file: string, includeTypes: boolean): string[] {
  const source = readFileSync(join(ROOT, file), "utf8");
  return [...source.matchAll(IMPORT)]
    .filter((match) => includeTypes || !match[1])
    .map((match) => normalize(join(dirname(file), match[2])));
}

function sources(folder: string): string[] {
  return readdirSync(join(ROOT, folder), { recursive: true, encoding: "utf8" })
    .filter((name) => /\.(?:ts|js)$/.test(name))
    .map((name) => join(folder, name));
}

test("the installed module graph pulls in no tests or tools", () => {
  const visited = new Set<string>();
  const visit = (file: string): void => {
    if (visited.has(file) || !/\.(?:ts|js)$/.test(file)) return;
    visited.add(file);
    imports(file, false).forEach(visit);
  };
  visit("src/main.ts");
  assert.ok(visited.has(join("shared", "scene", "plan.ts")), "the walk reaches the scene planner");
  for (const file of visited) assert.ok(!/^(?:test|tools|node_modules)\//.test(file), file);
});

// Lowest first. A folder may import from itself and from any folder before it.
const LAYERS = ["data", "util", "model", "display", "sky", "location", "weather", "alerts", "scene", "app"];

test("folders under shared/ only import downward", () => {
  const layer = (file: string) => relative("shared", file).split("/")[0];
  const upward: string[] = [];
  for (const file of sources("shared")) {
    assert.ok(LAYERS.includes(layer(file)), file + " is in a folder with no place in the layering");
    for (const target of imports(file, true)) {
      if (!target.startsWith("shared/")) continue;
      if (LAYERS.indexOf(layer(target)) > LAYERS.indexOf(layer(file))) upward.push(`${file} -> ${target}`);
    }
  }
  assert.deepEqual(upward, []);
});
