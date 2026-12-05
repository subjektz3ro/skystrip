// SPDX-License-Identifier: GPL-2.0-or-later
// A clock that only moves when the test moves it, shared by the app harness
// and the scene engine's suite.
import { setImmediate as settle } from "node:timers/promises";
import type { TestContext } from "node:test";

/** A timer as the fake clock keeps it. */
interface Timer {
  callback: () => void;
  /** Milliseconds from when it is set to when it falls due, and between repeats. */
  wait: number;
  repeats: boolean;
  /** When it next falls due. */
  due: number;
  /**
   * How many timers were set before it. Of timers due at the same instant, the
   * one with the lowest runs first.
   */
  order: number;
}

/**
 * The most timer callbacks the clock runs at one instant without moving on, in
 * case each timer keeps setting another that is due at once.
 */
const MAX_RUNS_AT_ONCE = 1000;

/**
 * A clock that only moves when the test advances it, with counts of the
 * timers the code under test holds on it.
 *
 * Node's mock timers stand in for `Date` alone. The clock keeps the timers
 * itself: for the length of the test, `setTimeout`, `setInterval` and their
 * `clear` functions are its own, and nothing set on them runs until the test
 * calls `advance`. A missing or negative delay counts as zero, and a timer set
 * with a zero delay falls due at the instant it is set, where Node would wait
 * a millisecond.
 *
 * `advance(ms)` first lets the promise callbacks already queued run. Then it
 * runs every timer due no later than `ms` from now, one callback at a time:
 * the timer due soonest first and, of timers due at the same instant, the one
 * set first (an interval keeps its place from when it was set). Before each
 * callback it moves `Date.now()` to that timer's due time; after each, it lets
 * the promise callbacks queued by then run before it takes the next timer,
 * even one due at the same instant. Last, it moves `Date.now()` to the end of
 * the window. So a one-second tick sees every second in turn, a reply that
 * arrives during one tick is handled before the next, and a timer set along
 * the way, by a timer or a promise callback, counts from the moment it was
 * set and still runs within the window if it falls due there.
 *
 * Letting promise callbacks run means waiting for one turn of Node's event
 * loop (`setImmediate`): every callback already queued runs, and so does each
 * one those queue in turn, but nothing that waits on a real timer or real
 * I/O. Node, too, runs queued promise callbacks between any two timer
 * callbacks; whether the bar's runtime does is for a run on the emulator or
 * a bar to show, not for these tests.
 *
 * A callback that throws stops the clock at its instant: `advance` rejects
 * with the error, and the timers still due are left for the next call.
 */
export function fakeClock(t: TestContext, now: number) {
  t.mock.timers.enable({ apis: ["Date"], now });
  /** Timeouts yet to run or be cleared, and intervals yet to be cleared. */
  const pending = new Set<Timer>();
  let timersSet = 0;

  /** Puts a timer on the clock, due `ms` from now. */
  function start(callback: () => void, ms: number | undefined, repeats: boolean): Timer {
    const wait = Math.max(0, ms || 0);
    const timer: Timer = { callback, wait, repeats, due: Date.now() + wait, order: timersSet++ };
    pending.add(timer);
    return timer;
  }

  /** Takes a timer off the clock. Anything that is not one of its timers is ignored. */
  function stop(id: unknown): void {
    pending.delete(id as Timer);
  }

  /** The timer to run next, if any is on the clock. */
  function next(): Timer | undefined {
    let first: Timer | undefined;
    for (const timer of pending) {
      if (!first || timer.due < first.due || (timer.due === first.due && timer.order < first.order)) first = timer;
    }
    return first;
  }

  t.mock.method(globalThis, "setTimeout", (callback: () => void, ms?: number) => start(callback, ms, false));
  t.mock.method(globalThis, "clearTimeout", stop);
  t.mock.method(globalThis, "setInterval", (callback: () => void, ms?: number) => start(callback, ms, true));
  t.mock.method(globalThis, "clearInterval", stop);

  return {
    /** All timeouts and intervals that could keep the firmware runtime alive. */
    pending: () => pending.size,
    /** How many intervals are set and not yet cleared. */
    intervals: () => [...pending].filter((timer) => timer.repeats).length,
    /**
     * Moves the clock on by `ms`, running each timer that falls due on the way
     * by itself, at its own time. The promise callbacks already waiting run
     * first, and those each timer leaves run before the next timer, even one
     * due at the same instant.
     */
    async advance(ms: number) {
      const end = Date.now() + ms;
      await settle();
      for (let runs = 0; ; runs++) {
        const timer = next();
        if (!timer || timer.due > end) break;
        if (timer.due > Date.now()) runs = 0;
        else if (runs === MAX_RUNS_AT_ONCE) throw Error("Timers kept setting new timers");
        t.mock.timers.tick(timer.due - Date.now());
        if (timer.repeats) timer.due += timer.wait;
        else pending.delete(timer);
        timer.callback();
        await settle();
      }
      t.mock.timers.tick(end - Date.now());
    },
  };
}
