// SPDX-License-Identifier: GPL-2.0-or-later
// The live scene, merged from the forecast model and the nearest station,
// each of which goes stale on its own.
import assert from "node:assert/strict";
import test from "node:test";
import { HOUR } from "../../shared/util/time.ts";
import { liveScene } from "../../shared/weather/current.ts";
import { parseModelWeather } from "../../shared/weather/open-meteo.ts";
import { parseStation } from "../../shared/weather/station.ts";
import { modelReply, stationReport } from "../helpers/weather.ts";

const NOW = Date.parse("2026-11-26T12:30:00Z");

/** A clear, windy model reading taken at `at`. */
function modelAt(at = NOW) {
  const reply = modelReply(NOW);
  if (at !== NOW) reply.current.time = at / 1000;
  return parseModelWeather(reply, at);
}

/** A station report of smoke on a strong easterly, an hour old at `NOW`. */
const smokyStation = () => parseStation({ properties: stationReport(NOW) }, NOW)!;

test("a fresh station supplies what is in the air and the wind", () => {
  const fused = liveScene(modelAt(), smokyStation(), NOW)!;
  assert.equal(fused.obscuration, "smoke");
  assert.equal(fused.wind_kmh, 42);
  assert.equal(fused.wind_dir, 90);
});

test("the model keeps the temperature and the settled snow when a station reports", () => {
  const fused = liveScene(modelAt(), smokyStation(), NOW)!;
  assert.equal(fused.temp_c, 8);
  assert.equal(fused.snow_depth_m, 0.15);
});

test("a station report older than two hours is dropped while the model is fresh", () => {
  const later = NOW + HOUR + 1;
  const station = smokyStation();
  assert.equal(liveScene(modelAt(later), station, later)?.obscuration, "", "its smoke has gone");
  assert.equal(liveScene(modelAt(later), station, later)?.wind_kmh, 25, "the wind is the model's again");
});

test("without a fresh model reading there is no live scene", () => {
  assert.equal(liveScene(modelAt(), smokyStation(), NOW + 3 * HOUR), null);
});
