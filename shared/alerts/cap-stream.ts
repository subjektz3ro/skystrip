// SPDX-License-Identifier: GPL-2.0-or-later
// Reads the National Weather Service alert feed as it streams in, keeping
// only the fields named in `MASK` and handing over one alert at a time.
//
// The feed is GeoJSON with large polygons and long descriptions, far more
// than fits the app's heap, so it cannot be buffered and passed to
// JSON.parse. This is a small incremental JSON parser instead: everything is
// checked for well-formedness, but only masked values are kept.
import { MAX_REFERENCES } from "./cap.ts";
import { utf8, utf8LeadBits, utf8Scalar, utf8Trail } from "../util/stream.ts";

/** What to keep of a value: all of it, the named properties, or every item of an array. */
type Mask = true | { [key: string]: Mask } | [Mask];

/** The fields `parseCapFeature` reads. Everything else in the feed is checked and dropped. */
const MASK: Mask = {
  features: [
    {
      type: true,
      id: true,
      properties: {
        identifier: true,
        id: true,
        "@id": true,
        event: true,
        headline: true,
        status: true,
        messageType: true,
        severity: true,
        urgency: true,
        certainty: true,
        effective: true,
        onset: true,
        expires: true,
        ends: true,
        references: [{ identifier: true, id: true, "@id": true }],
      },
    },
  ],
};

// Where a container is in its grammar. Arrays use START, EXPECT_VALUE and
// AFTER_VALUE; objects use all five.
const START = 0; // just opened: a first key or value, or the close
const AFTER_KEY = 1; // a key was read: expect the colon
const EXPECT_VALUE = 2; // after a colon, or after a comma in an array
const AFTER_VALUE = 3; // a value was read: expect a comma or the close
const EXPECT_KEY = 4; // after a comma in an object

// Budgets. An alert feed can be large; nothing here may grow with it.
const MAX_FEATURES = 256;
const MAX_DEPTH = 32;
/** Longest string kept, in bytes of UTF-8; a skipped one is passed over without being held. */
const MAX_STRING = 4096;
/** Kept text per alert, in bytes of UTF-8. */
const MAX_FEATURE_TEXT = 8192;
/** Longest number or literal. */
const MAX_SCALAR = 128;
const MAX_RESPONSE_BYTES = 1024 * 1024;
const MAX_CHUNK_BYTES = 16384;
/** Parsing yields to the rest of the app after this long. */
const YIELD_AFTER_MS = 12;
/** The parser hands back control after this many bytes, so a caller can check the clock. */
const YIELD_EVERY_BYTES = 256;

/** The characters JSON allows after a backslash. */
const ESCAPES = '"\\/bfnrtu';
/** Hex digits in a `\u` escape. */
const UNICODE_ESCAPE_DIGITS = 4;

/** An object or array being read. */
type Frame = {
  kind: "object" | "array";
  /** One of START to EXPECT_KEY. */
  state: number;
  /** The property whose value is being read. */
  key: string;
  /** Items read so far, for an array. */
  index: number;
  mask: Mask | undefined;
  /** The kept part of the container, or null when none of it is kept. */
  value: Record<string, unknown> | unknown[] | null;
  /** True for the top-level `features` array, whose items are handed over one by one. */
  features: boolean;
};

const own = (value: object, key: string) => Object.prototype.hasOwnProperty.call(value, key);

/** Whether a byte is an ASCII hex digit: 0-9, A-F or a-f. */
function hexDigit(code: number): boolean {
  return (code >= 48 && code <= 57) || (code >= 65 && code <= 70) || (code >= 97 && code <= 102);
}

/**
 * The incremental parser. Bytes go in through `feed`; each item of the
 * top-level `features` array comes out through `receive`, reduced to `MASK`,
 * as soon as it closes. `finish` then confirms the document was complete.
 *
 * `byte` runs once for every byte of a response of up to a megabyte, so it
 * compares character codes written as literals: the bundler does not inline
 * module constants, and a one-character string per byte is slower still.
 */
export class CapProjection {
  private stack: Frame[] = [];
  /** A top-level value has begun, and has ended. */
  private started = false;
  private done = false;
  /** The top-level object had a `features` array. */
  private features = false;
  private root: unknown = null;
  /** Inside a string, inside a number or literal, or between tokens. */
  private mode: "idle" | "string" | "word" = "idle";
  /** The token so far: raw bytes, one character each, escapes still encoded. */
  private token = "";
  /** Whether the current token is wanted; an unwanted string is validated but not stored. */
  private keep = false;
  /** The previous byte in a string was an unescaped backslash. */
  private escaped = false;
  /** Hex digits still expected in a `\u` escape. */
  private unicode = 0;
  // The UTF-8 sequence in progress: continuation bytes still expected, how
  // many it has in all, and the code point so far.
  private utfRemaining = 0;
  private utfTrail = 0;
  private utfCode = 0;
  private bytes = 0;
  /** Bytes kept for the alert being read. */
  private featureBytes = 0;
  private inFeature = false;
  private receive: (feature: unknown) => void;

  constructor(receive: (feature: unknown) => void) {
    this.receive = receive;
  }

  /** The mask for the value about to be read, or undefined when it is not kept. */
  private selected(): Mask | undefined {
    if (!this.stack.length) return MASK;
    const parent = this.stack[this.stack.length - 1];
    if (!parent.mask) return undefined;
    if (parent.mask === true) return true;
    if (parent.kind === "array") return Array.isArray(parent.mask) ? parent.mask[0] : undefined;
    return !Array.isArray(parent.mask) && own(parent.mask, parent.key) ? parent.mask[parent.key] : undefined;
  }

  private expectingValue(): boolean {
    if (!this.stack.length) return !this.started;
    const top = this.stack[this.stack.length - 1];
    return top.state === EXPECT_VALUE || (top.kind === "array" && top.state === START);
  }

  /** Places a finished value in its container, or hands it over if it is an alert. */
  private attach(value: unknown): void {
    if (!this.stack.length) {
      this.started = true;
      this.done = true;
      this.root = value;
      return;
    }
    const parent = this.stack[this.stack.length - 1];
    if (parent.kind === "object") {
      if (parent.value && this.selected() !== undefined) (parent.value as Record<string, unknown>)[parent.key] = value;
    } else {
      if (parent.features) {
        if (++parent.index > MAX_FEATURES) throw new Error("Too many CAP features");
        this.receive(value);
        this.featureBytes = 0;
        this.inFeature = false;
      } else {
        parent.index++;
        if (parent.value && this.selected() !== undefined) {
          if (parent.index > MAX_REFERENCES) throw new Error("Too many CAP references");
          (parent.value as unknown[]).push(value);
        }
      }
    }
    parent.state = AFTER_VALUE;
  }

  /** Ends the innermost container on `}` or `]`, given as its character code. */
  private close(code: number, top: Frame | undefined): void {
    const object = code === 125; // }
    if (!top || (top.kind === "object") !== object || !(top.state === START || top.state === AFTER_VALUE)) {
      throw new Error("Malformed CAP JSON container");
    }
    this.stack.pop();
    this.attach(top.value);
  }

  /** Begins a container on `{` or `[`, given as its character code. */
  private open(code: number, top: Frame | undefined): void {
    if (code !== 123 && code !== 91) throw new Error("Malformed CAP JSON value"); // { [
    if (this.stack.length >= MAX_DEPTH) throw new Error("CAP JSON nesting exceeds budget");
    const selected = this.selected();
    const kind = code === 123 ? "object" : "array";
    const features = this.stack.length === 1 && top?.kind === "object" && top.key === "features" && kind === "array";
    if (features) this.features = true;
    if (top?.features) {
      this.featureBytes = 0;
      this.inFeature = true;
    }
    this.stack.push({
      kind,
      state: START,
      key: "",
      index: 0,
      mask: selected,
      value: selected ? (kind === "object" ? Object.create(null) : []) : null,
      features,
    });
    this.started = true;
  }

  /**
   * Advances the grammar by one token. `value` is the decoded string, the
   * parsed scalar, or the character code of a punctuation mark.
   */
  private accept(type: "string" | "scalar" | "punctuation", value: unknown): void {
    const top = this.stack[this.stack.length - 1];
    if (type === "punctuation" && (value === 125 || value === 93)) {
      this.close(value, top); // } ]
      return;
    }
    if (top?.kind === "object" && (top.state === START || top.state === EXPECT_KEY)) {
      if (type !== "string") throw new Error("Malformed CAP JSON key");
      top.key = value as string;
      if (top.value && own(top.value, top.key)) throw new Error("Duplicate CAP JSON property");
      top.state = AFTER_KEY;
      return;
    }
    if (top?.kind === "object" && top.state === AFTER_KEY) {
      if (type !== "punctuation" || value !== 58) throw new Error("Missing CAP JSON colon"); // :
      top.state = EXPECT_VALUE;
      return;
    }
    if (top && top.state === AFTER_VALUE) {
      if (type !== "punctuation" || value !== 44) throw new Error("Missing CAP JSON comma"); // ,
      top.state = top.kind === "object" ? EXPECT_KEY : EXPECT_VALUE;
      return;
    }
    if (!this.expectingValue() || this.done) throw new Error("Unexpected CAP JSON value");
    if (type === "punctuation") this.open(value as number, top);
    else this.attach(value);
  }

  /** Checks and delivers a finished number or literal. */
  private finishWord(): void {
    const word = this.token;
    if (!/^(?:null|true|false|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)$/.test(word)) {
      throw new Error("Malformed CAP JSON scalar");
    }
    this.mode = "idle";
    this.token = "";
    this.accept("scalar", this.keep ? JSON.parse(word) : null);
  }

  /** Decodes and delivers a finished string. A string that is not kept is delivered empty. */
  private finishString(): void {
    const value = this.keep ? JSON.parse('"' + utf8(this.token) + '"') : "";
    this.mode = "idle";
    this.token = "";
    this.accept("string", value);
  }

  /**
   * One byte of a multi-byte UTF-8 character inside a string: its lead, or a
   * continuation of the sequence in progress.
   */
  private multibyte(code: number): void {
    if (this.utfRemaining) {
      if ((code & 192) !== 128) throw new Error("Invalid CAP UTF-8 continuation");
      this.utfCode = this.utfCode * 64 + (code & 63);
      if (--this.utfRemaining === 0 && !utf8Scalar(this.utfCode, this.utfTrail)) {
        throw new Error("Invalid CAP UTF-8 codepoint");
      }
      return;
    }
    const trail = utf8Trail(code);
    if (this.escaped || this.unicode || !trail) throw new Error("Invalid CAP UTF-8 lead");
    this.utfRemaining = trail;
    this.utfTrail = trail;
    this.utfCode = utf8LeadBits(code, trail);
  }

  private byte(code: number): void {
    if (this.mode === "string") {
      // Validate UTF-8 even in discarded descriptions. Retained strings are
      // decoded only when complete, so arbitrary transport boundaries work.
      if (this.utfRemaining || code >= 128) {
        this.multibyte(code);
      } else if (this.unicode) {
        if (!hexDigit(code)) throw new Error("Invalid CAP Unicode escape");
        this.unicode--;
      } else if (this.escaped) {
        if (ESCAPES.indexOf(String.fromCharCode(code)) < 0) throw new Error("Invalid CAP JSON escape");
        this.escaped = false;
        if (code === 117) this.unicode = UNICODE_ESCAPE_DIGITS; // u
      } else if (code === 34) {
        this.finishString(); // "
        return;
      } else if (code === 92) {
        this.escaped = true; // backslash
      } else if (code < 32) {
        throw new Error("Control character in CAP JSON string");
      }
      if (this.keep) {
        if (this.token.length >= MAX_STRING) throw new Error("CAP string exceeds the memory budget");
        this.token += String.fromCharCode(code);
        if (this.inFeature && ++this.featureBytes > MAX_FEATURE_TEXT) {
          throw new Error("CAP feature exceeds the memory budget");
        }
      }
      return;
    }
    // Space, tab, line feed, carriage return.
    const whitespace = code === 32 || code === 9 || code === 10 || code === 13;
    if (this.mode === "word") {
      // A number or literal runs until whitespace or one of , ] } :
      if (!(whitespace || code === 44 || code === 93 || code === 125 || code === 58)) {
        if (this.token.length >= MAX_SCALAR) throw new Error("CAP scalar exceeds budget");
        this.token += String.fromCharCode(code);
        return;
      }
      this.finishWord();
    }
    if (whitespace) return;
    // { } [ ] , :
    if (code === 123 || code === 125 || code === 91 || code === 93 || code === 44 || code === 58) {
      this.accept("punctuation", code);
      return;
    }
    if (code === 34) {
      // An opening quote. Keys are always kept: duplicate detection and the mask need them.
      const top = this.stack[this.stack.length - 1];
      const key = top?.kind === "object" && (top.state === START || top.state === EXPECT_KEY);
      this.mode = "string";
      this.keep = key || this.selected() !== undefined;
      this.token = "";
      return;
    }
    this.mode = "word";
    this.keep = this.selected() !== undefined;
    this.token = String.fromCharCode(code);
  }

  /**
   * Parses one chunk. A generator so the caller can check the clock: it
   * yields after every `YIELD_EVERY_BYTES`.
   */
  *feed(chunk: Uint8Array): Generator<void> {
    this.bytes += chunk.length;
    if (this.bytes > MAX_RESPONSE_BYTES) throw new Error("CAP response exceeds the memory budget");
    for (let i = 0; i < chunk.length; i++) {
      this.byte(chunk[i]);
      if (i % YIELD_EVERY_BYTES === YIELD_EVERY_BYTES - 1) yield;
    }
  }

  /**
   * Call after the last chunk. Throws unless the bytes formed one complete
   * object with a `features` array.
   */
  finish(): void {
    if (this.mode === "word") this.finishWord();
    if (
      this.mode !== "idle" ||
      !this.done ||
      this.stack.length ||
      !this.features ||
      !this.root ||
      Array.isArray(this.root)
    ) {
      throw new Error("Incomplete CAP feature collection");
    }
  }
}

/**
 * Streams `response` through a `CapProjection`, yielding to the rest of the
 * app between slices and stopping as soon as `valid` turns false.
 *
 * `receive` stages candidates only. Publish them after this promise resolves:
 * a malformed tail or a later transport failure invalidates the whole poll.
 */
export async function projectCap(
  response: Response,
  receive: (feature: unknown) => void,
  valid: () => boolean = () => true,
): Promise<void> {
  if (!response.body) throw new Error("Empty CAP response");
  const reader = response.body.getReader();
  const parser = new CapProjection(receive);
  let slice = Date.now();
  try {
    while (true) {
      if (!valid()) throw new Error("CAP request superseded");
      const part = await reader.read();
      if (part.done) {
        if (part.value !== undefined) throw new Error("Interrupted CAP response");
        parser.finish();
        return;
      }
      if (!(part.value instanceof Uint8Array) || part.value.length > MAX_CHUNK_BYTES) {
        throw new Error("CAP transport chunk exceeds budget");
      }
      for (const checkpoint of parser.feed(part.value)) {
        void checkpoint;
        if (!valid()) throw new Error("CAP request superseded");
        if (Date.now() - slice >= YIELD_AFTER_MS) {
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
          slice = Date.now();
        }
      }
    }
  } finally {
    await reader.cancel();
  }
}
