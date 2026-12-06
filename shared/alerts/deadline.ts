// SPDX-License-Identifier: GPL-2.0-or-later
// How a warning's end time is worded on its card.
import { monthDay, timeOfDay } from "../model/units.ts";
import type { ClockFormat } from "../model/scene.ts";
import { localDay } from "../util/time.ts";
import type { LocalTime } from "../location/local-time.ts";
import { capDeadline } from "./cap.ts";
import type { CapAlert } from "./cap.ts";

/**
 * When a warning ends, as "UNTIL 3:30 AM" or "UNTIL 3/9 15:30", in the place's
 * local time, or in UTC when that is not known.
 */
export function deadlineLabel(
  alert: CapAlert,
  now: number,
  localTime: (at: number) => LocalTime,
  clock: ClockFormat = "12",
): string {
  const deadline = capDeadline(alert);
  const today = localTime(now);
  const end = localTime(deadline);
  const utc = today.utc || end.utc;
  const nowOffset = utc ? 0 : today.offset;
  const endOffset = utc ? 0 : end.offset;
  const sameDay = localDay(now, nowOffset) === localDay(deadline, endOffset);
  const day = sameDay ? "" : " " + monthDay(deadline, endOffset);
  const time = timeOfDay(deadline, endOffset, { clock, meridiem: " " });
  return `UNTIL${day} ${time}${utc ? " UTC" : ""}`;
}
