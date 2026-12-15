// SPDX-License-Identifier: GPL-2.0-or-later
// The weather in words, from the readings a scene is drawn from.
import assert from "node:assert/strict";
import test from "node:test";
import { skyWords } from "../../shared/weather/words.ts";
import { sceneWeather } from "../helpers/scene.ts";

test("cloud is named by how much of the sky it covers", () => {
  const named = (cloud_frac: number) => skyWords(sceneWeather({ cloud_frac }));
  assert.equal(named(0), "Clear");
  assert.equal(named(0.1), "Clear");
  assert.equal(named(0.2), "Partly cloudy");
  assert.equal(named(0.54), "Partly cloudy");
  assert.equal(named(0.55), "Mostly cloudy");
  assert.equal(named(0.84), "Mostly cloudy");
  assert.equal(named(0.85), "Overcast");
  assert.equal(named(1), "Overcast");
});

test("what is falling or in the air is named before the cloud", () => {
  const overcast = { cloud_frac: 1 };
  assert.equal(skyWords(sceneWeather({ ...overcast, thunder: true, rain: true })), "Thunderstorms");
  assert.equal(skyWords(sceneWeather({ ...overcast, rain: true, snow: true })), "Rain and snow");
  assert.equal(skyWords(sceneWeather({ ...overcast, snow: true })), "Snow");
  assert.equal(skyWords(sceneWeather({ ...overcast, rain: true })), "Rain");
  assert.equal(skyWords(sceneWeather({ ...overcast, fog: true })), "Fog");
  assert.equal(skyWords(sceneWeather({ ...overcast, obscuration: "smoke" })), "Smoke");
});

test("the forecast model's word is kept only to tell freezing rain from rain", () => {
  assert.equal(skyWords(sceneWeather({ rain: true }), "Freezing rain"), "Freezing rain");
  assert.equal(skyWords(sceneWeather({ rain: true }), "Overcast"), "Rain");
  assert.equal(skyWords(sceneWeather({ cloud_frac: 0.2 }), "Freezing rain"), "Partly cloudy", "nothing is falling");
  assert.equal(skyWords(sceneWeather({ cloud_frac: 0.2 }), "Overcast"), "Partly cloudy");
  assert.equal(skyWords(sceneWeather({ rain: true, snow: true }), "Freezing rain"), "Rain and snow");
});
