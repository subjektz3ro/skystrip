// SPDX-License-Identifier: GPL-2.0-or-later
// The saved place's local time: its IANA zone, from whichever source has named
// one, checked against the UTC offset the weather provider reported.
import { localOffset, UNKNOWN_LOCAL_TIME, verifiedLocalTime } from "../location/local-time.ts";
import type { LocalTime } from "../location/local-time.ts";
import type { LiveWeather } from "../weather/client.ts";
import type { App } from "./context.ts";

/**
 * The saved place's IANA zone: the weather provider's, the place's own, or the
 * one the National Weather Service named. Null when none has named one.
 */
export function placeZone(app: App): string | null {
  const { live, state } = app;
  if (!state.place) return null;
  return live?.model.timezone || state.place.timezone || app.weatherClient.metadata(state.place).timezone;
}

/**
 * The saved place's local time at `at`. The zone is checked against the
 * offset the provider reported with the last weather; before any weather has
 * arrived there is nothing to check it against, and its own rules are used.
 */
export function clockAt(app: App, at: number): LocalTime {
  const zone = placeZone(app);
  const { live } = app;
  if (live) return verifiedLocalTime(zone, live.model.offset, live.model.offsetAt, at);
  const offset = localOffset(zone, at);
  return offset === null ? UNKNOWN_LOCAL_TIME : { offset, utc: false };
}

/**
 * The offset to show "now" in: verified local time, else the offset `live`
 * weather was reported with.
 */
export function liveOffset(app: App, live: LiveWeather, now: number): number {
  const local = clockAt(app, now);
  return local.utc ? live.model.offset : local.offset;
}
