// SPDX-License-Identifier: GPL-2.0-or-later
// Reading a small JSON response by hand: UTF-8 decoded without TextDecoder, a
// limit on the size, and replies that break off.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SMALL_RESPONSE_BYTES, smallJson, utf8 } from "../../shared/util/stream.ts";

/** The same response delivered whole, slowly, or across UTF-8 character boundaries. */
function chunked(bytes: Uint8Array, size: number): Response {
  let at = 0;
  return new Response(
    new ReadableStream({
      pull(controller) {
        if (at === bytes.length) {
          controller.close();
        } else {
          controller.enqueue(bytes.subarray(at, at + size));
          at = Math.min(at + size, bytes.length);
        }
      },
    }),
  );
}

test("a response at the size limit survives tiny reads and large chunks without losing text", async () => {
  const prefix = '{"value":"';
  const suffix = 'é🌧終"}';
  const encoder = new TextEncoder();
  const text =
    prefix +
    "abc".repeat(SMALL_RESPONSE_BYTES).slice(0, SMALL_RESPONSE_BYTES - encoder.encode(prefix + suffix).length) +
    suffix;
  const bytes = encoder.encode(text);
  assert.equal(bytes.length, SMALL_RESPONSE_BYTES);
  for (const size of [1, 127, 128, 129, 2048, SMALL_RESPONSE_BYTES]) {
    assert.deepEqual(await smallJson(chunked(bytes, size)), JSON.parse(text), `chunk size ${size}`);
  }
});

test("the size limit counts UTF-8 bytes across reads, including a final partial block", async () => {
  const expected = { value: "é🌧終".repeat(30) };
  const bytes = new TextEncoder().encode(JSON.stringify(expected));
  assert.deepEqual(await smallJson(chunked(bytes, 17), bytes.length), expected);
  await assert.rejects(smallJson(chunked(bytes, 17), bytes.length - 1), /too large/);
});

test("a long multilingual response preserves every code point and its ASCII suffix", async () => {
  const expected = { value: "é🌧終".repeat(900) + " END" };
  const bytes = new TextEncoder().encode(JSON.stringify(expected));
  assert.deepEqual(await smallJson(chunked(bytes, 129)), expected);
});

test("UTF-8 survives arbitrary stream boundaries without TextDecoder on the bar", async () => {
  const expected = { place: "Añasco", symbol: "🌧" };
  const bytes = new TextEncoder().encode(JSON.stringify(expected));
  const stream = new ReadableStream({
    start(c) {
      for (const b of bytes) c.enqueue(Uint8Array.of(b));
      c.close();
    },
  });
  assert.deepEqual(await smallJson(new Response(stream)), expected);
});

test("bytes that are not UTF-8 are refused", () => {
  assert.throws(() => utf8(String.fromCharCode(192, 128)), /Invalid UTF-8/, "an overlong two-byte form");
  assert.throws(() => utf8(String.fromCharCode(240, 128, 128, 128)), /Invalid UTF-8/, "an overlong four-byte form");
  assert.throws(() => utf8(String.fromCharCode(248, 144, 128, 128)), /Invalid UTF-8/, "a five-byte lead");
  for (const [bytes, why] of [
    [[0x61, 0x80, 0x62], "a stray continuation byte"],
    [[0x61, 0xc3], "a sequence cut off at the end"],
    [[0xc3, 0x61], "a lead byte followed by ASCII"],
    [[0xe0, 0x80, 0x80], "an overlong three-byte form"],
    [[0xed, 0xa0, 0x80], "an encoded surrogate"],
    [[0xf4, 0x90, 0x80, 0x80], "a code point beyond U+10FFFF"],
    [[0xc1, 0xbf], "a C1 lead"],
    [[0xf5, 0x80, 0x80, 0x80], "an F5 lead"],
  ] as const) {
    assert.throws(() => utf8(String.fromCharCode(...bytes)), /Invalid UTF-8/, why);
  }
});

/** The bytes as the reader holds them: one character per byte. */
const latin1 = (bytes: Uint8Array) => Buffer.from(bytes).toString("latin1");

test("decoding agrees with a strict UTF-8 decoder on random text and corrupted bytes", () => {
  const strict = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
  const encoder = new TextEncoder();
  let seed = 7;
  const random = (limit: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % limit;
  };
  const points = [0x41, 0x7f, 0x80, 0xb0, 0x7ff, 0x800, 0xfeff, 0xffff, 0x10000, 0x1f327, 0x10ffff];
  for (let round = 0; round < 3000; round++) {
    let text = "";
    for (let i = random(8); i > 0; i--) {
      text += String.fromCodePoint(random(3) ? points[random(points.length)] : 0x20 + random(0x7f00));
    }
    const bytes = encoder.encode(text);
    // Corrupt some samples: change, drop or add a byte anywhere.
    if (round % 2 && bytes.length) bytes[random(bytes.length)] = random(256);
    const input = round % 3 === 1 ? bytes.subarray(0, bytes.length - 1) : bytes;
    let expected: string | null;
    try {
      expected = strict.decode(input);
    } catch {
      expected = null;
    }
    if (expected === null) assert.throws(() => utf8(latin1(input)), /Invalid UTF-8/, [...input].join(","));
    else assert.equal(utf8(latin1(input)), expected, [...input].join(","));
  }
});

// The bar's JerryScript keeps a string that holds any character from 128 up as
// CESU-8, so reading such a string by index walks it from the start, and
// spreading a typed array takes an iterator step per byte. On a BUSY Bar with
// firmware 1.5.1, a 6.6 KB Open-Meteo reply took 4.3 s to decode character by
// character and 38 ms through the regular-expression engine; collecting its
// bytes took 1.4 s with spread and 106 ms with apply. Node cannot show those
// costs, so these tests count the operations that caused them.

test("decoding a reply does not read it one character at a time", () => {
  const reply = latin1(new TextEncoder().encode(`{"unit":"°C","rest":"${"x".repeat(16000)}"}`));
  const charCodeAt = String.prototype.charCodeAt;
  let reads = 0;
  String.prototype.charCodeAt = function (this: string, index: number) {
    reads++;
    return charCodeAt.call(this, index);
  };
  try {
    assert.equal(JSON.parse(utf8(reply)).unit, "°C");
  } finally {
    String.prototype.charCodeAt = charCodeAt;
  }
  assert.ok(reads <= 4, `${reads} character reads for one multi-byte character`);
});

test("collecting a reply's bytes converts whole blocks, with no iterator step per byte", async () => {
  const typedArray = Object.getPrototypeOf(Uint8Array.prototype) as { [Symbol.iterator]: () => unknown };
  const iterate = typedArray[Symbol.iterator];
  const fromCharCode = String.fromCharCode;
  let steps = 0;
  let conversions = 0;
  typedArray[Symbol.iterator] = function (this: Uint8Array) {
    steps++;
    return iterate.call(this);
  };
  String.fromCharCode = function (...codes: number[]) {
    conversions++;
    return fromCharCode(...codes);
  };
  const bytes = new TextEncoder().encode(JSON.stringify({ unit: "°C", hours: Array(400).fill(12.5) }));
  const response = new Response(bytes);
  try {
    assert.equal(((await smallJson(response)) as { unit: string }).unit, "°C");
  } finally {
    typedArray[Symbol.iterator] = iterate;
    String.fromCharCode = fromCharCode;
  }
  assert.equal(steps, 0);
  assert.equal(conversions, Math.ceil(bytes.length / 128));
});

test("a long reply is converted in slices, giving way to the rest of the app between them", async () => {
  const bytes = new TextEncoder().encode(JSON.stringify({ rest: "x".repeat(5000) }));
  let otherWork = false;
  setTimeout(() => (otherWork = true), 0);
  await smallJson(new Response(bytes));
  assert.equal(otherWork, true);
});

test("a short reply is converted without giving way", async () => {
  let otherWork = false;
  const timer = setTimeout(() => (otherWork = true), 0);
  await smallJson(new Response('{"short":true}'));
  clearTimeout(timer);
  assert.equal(otherWork, false);
});

test("a reply is read whole, never through a stream reader", async () => {
  // On firmware 1.5.1, freeing a spent stream reader can restart the bar.
  const response = new Response('{"ok":true}');
  Object.defineProperty(response, "body", {
    get() {
      throw new Error("the stream was used");
    },
  });
  assert.deepEqual(await smallJson(response), { ok: true });
});

test("a response over the size limit fails", async () => {
  await assert.rejects(smallJson(new Response(new Uint8Array(101)), 100), /too large/);
});

test("a response that declares more than the limit is released unread", async () => {
  let released = false;
  const body = new ReadableStream({
    cancel() {
      released = true;
    },
  });
  await assert.rejects(smallJson(new Response(body, { headers: { "content-length": "101" } }), 100), /too large/);
  assert.equal(released, true);
});

test("a response cut off mid-JSON fails", async () => {
  await assert.rejects(smallJson(new Response('{"broken":')), SyntaxError);
});

test("a reply lost in transit fails with the firmware's reason", async () => {
  const lost = {
    headers: new Headers(),
    arrayBuffer: async () => {
      throw new TypeError("TLS error");
    },
  };
  await assert.rejects(smallJson(lost as unknown as Response), /TLS error/);
});
