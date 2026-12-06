// SPDX-License-Identifier: GPL-2.0-or-later
// One successful tree stage, scoped to a place and its current growing cycle.
import type { Foliage } from "../model/foliage.ts";
import { record, within } from "../util/json.ts";
import { DAY } from "../util/time.ts";

export interface SavedFoliage {
  key: string;
  day: number;
  stage: Foliage;
  /** The lakefront's lake was frozen over on `day`; records from before ice was kept have none. */
  frozen?: boolean;
}

export interface FoliageStore {
  load(): unknown;
  save(value: SavedFoliage): void;
}

/** A new spring releases last autumn's bare-tree state, in either hemisphere. */
export function foliageCycle(day: number, latitude: number): number {
  const date = new Date(day * DAY);
  return date.getUTCFullYear() - (date.getUTCMonth() < (latitude < 0 ? 8 : 2) ? 1 : 0);
}

export function storedFoliage(value: unknown, key: string, today: number, latitude: number): SavedFoliage | null {
  const data = record(value);
  const day = within(data.day, today - 366, today);
  const stage = within(data.stage, 0, 5);
  if (
    data.key !== key ||
    day === null ||
    Math.floor(day) !== day ||
    stage === null ||
    Math.floor(stage) !== stage ||
    foliageCycle(day, latitude) !== foliageCycle(today, latitude)
  ) {
    return null;
  }
  return { key, day, stage: stage as Foliage, frozen: data.frozen === true };
}
