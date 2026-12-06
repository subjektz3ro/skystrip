// SPDX-License-Identifier: GPL-2.0-or-later
// The globals the BUSY Bar's JavaScript runtime provides, as far as this app
// uses them. The app is type-checked against these instead of the browser's
// library, so reaching for something the bar lacks (TextDecoder, Intl, URL,
// AbortController, the DOM) fails to compile.

declare const console: { error(...data: unknown[]): void };

type TimerId = number;
declare function setTimeout(handler: () => void, delayMs?: number): TimerId;
declare function clearTimeout(id: TimerId | null | undefined): void;
declare function setInterval(handler: () => void, delayMs?: number): TimerId;
declare function clearInterval(id: TimerId | null | undefined): void;

/** Per-app storage. Every write rewrites the whole store to flash. */
declare const localStorage: {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  clear(): void;
};

interface RequestInit {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

/**
 * The firmware's stream also has getReader(), left out here on purpose: on
 * firmware 1.5.1, freeing a spent reader can restart the bar (docs/DESIGN.md,
 * "Runtime constraints").
 */
interface ReadableStream {
  cancel(): Promise<void>;
}

interface Response {
  readonly ok: boolean;
  readonly status: number;
  readonly headers: { get(name: string): string | null };
  /** Null when the response has no body. */
  readonly body: ReadableStream | null;
  /** The whole body. Its bytes stay in the firmware's memory. */
  arrayBuffer(): Promise<ArrayBuffer>;
  text(): Promise<string>;
}

declare function fetch(url: string, init?: RequestInit): Promise<Response>;
