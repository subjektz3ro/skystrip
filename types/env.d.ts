// SPDX-License-Identifier: GPL-2.0-or-later
// The BUSY Bar firmware's own globals: the build-time address, input events
// and `listen`. firmware.d.ts declares the standard globals the runtime has
// (timers, fetch, storage); the tests get Node's versions of those instead,
// so only this file is shared with them, and their harness fakes `listen`.

/**
 * The BUSY Bar address the app sends its requests to, set at build time with
 * `busy-cli build --addr`. By default `localhost`: the bar the app runs on.
 */
declare const __BUSY_ADDR__: string;

/** A device input event. */
type BusyInputEvent =
  | {
      readonly key: "encoder";
      readonly action: "clockwise" | "counterclockwise";
      readonly delta: 1 | -1;
    }
  | {
      readonly key: "ok" | "start" | "back";
      readonly action: "press" | "release" | "short" | "long" | "repeat";
    };

/** Detaches the handler. The runtime may stop the app once nothing else keeps it alive. */
type BusyUnbind = () => void;

/**
 * Subscribes to device input. Throws a TypeError on an unknown type, or when
 * a handler is already attached.
 * @param type - Only 'input' is accepted.
 */
declare function listen(type: "input", handler: (event: BusyInputEvent) => void): BusyUnbind;
