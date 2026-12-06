// SPDX-License-Identifier: GPL-2.0-or-later
// Errors whose message is written for the person at the bar.

/**
 * A failure explained in words fit for the display, such as "Enter a US ZIP".
 * Any other error is reported to the log, and the screen shows a fixed
 * message instead of its text.
 */
export class ShownError extends Error {}

/** `error`'s message if it was written for the display, otherwise `fallback`. */
export function shownMessage(error: unknown, fallback: string): string {
  return error instanceof ShownError ? error.message : fallback;
}
