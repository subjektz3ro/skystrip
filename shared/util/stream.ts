// SPDX-License-Identifier: GPL-2.0-or-later
// Reads provider responses and decodes their UTF-8. JerryScript has no
// TextDecoder, and every network buffer is bounded. Bodies are read whole with
// arrayBuffer(), never through a stream reader: on firmware 1.5.1, freeing a
// spent reader can restart the bar (docs/DESIGN.md, "Runtime constraints").

/**
 * How many continuation bytes follow a UTF-8 lead byte, or 0 for a byte that
 * cannot start a sequence. Leads 192, 193 and 245 upward only occur in
 * overlong or out-of-range encodings.
 */
export function utf8Trail(lead: number): number {
  return lead < 194 || lead > 244 ? 0 : lead >= 240 ? 3 : lead >= 224 ? 2 : 1;
}

/** The code-point bits a lead byte carries, given its `utf8Trail` count. */
export function utf8LeadBits(lead: number, trail: number): number {
  return lead & (trail === 3 ? 7 : trail === 2 ? 15 : 31);
}

/**
 * Whether a code point decoded from a lead and `trail` continuation bytes is
 * valid: in range, not a surrogate, and too large for a shorter encoding.
 */
export function utf8Scalar(codePoint: number, trail: number): boolean {
  return (
    codePoint <= 0x10ffff &&
    !(codePoint >= 0xd800 && codePoint <= 0xdfff) &&
    codePoint >= (trail === 3 ? 65536 : trail === 2 ? 2048 : 128)
  );
}

/**
 * UTF-8 written one character per byte: a well-formed two-, three- or
 * four-byte sequence in the first group, or else any byte from 128 up, which
 * cannot begin or continue a sequence at that point.
 */
const SEQUENCE = /([\xc2-\xdf][\x80-\xbf]|[\xe0-\xef][\x80-\xbf]{2}|[\xf0-\xf4][\x80-\xbf]{3})|[\x80-\xff]/g;
const NON_ASCII = /[\x80-\xff]/;

/** One character from a `SEQUENCE` match; throws for a stray byte or an invalid code point. */
function decodeSequence(sequence: string, wellFormed: string | undefined): string {
  if (!wellFormed) throw new Error("Invalid UTF-8");
  const trail = sequence.length - 1;
  let codePoint = utf8LeadBits(sequence.charCodeAt(0), trail);
  for (let i = 1; i <= trail; i++) codePoint = (codePoint << 6) | (sequence.charCodeAt(i) & 63);
  if (!utf8Scalar(codePoint, trail)) throw new Error("Invalid UTF-8");
  return String.fromCodePoint(codePoint);
}

/**
 * Decodes UTF-8 held as a string of one character per byte. Throws on any
 * malformed, truncated, overlong or surrogate sequence.
 *
 * JerryScript keeps a string that holds any character from 128 up as CESU-8,
 * so reading it by index walks it from the start and a character loop is
 * quadratic: one degree sign made a 6.6 KB Open-Meteo reply take 4.3 s on the
 * bar. The regular-expression engine scans natively instead (38 ms there), and
 * ASCII needs no decoding at all.
 */
export function utf8(bytes: string): string {
  return NON_ASCII.test(bytes) ? bytes.replace(SEQUENCE, decodeSequence) : bytes;
}

/** Lets go of a response's body unread, so the connection is released. */
export async function discardBody(response: Response): Promise<void> {
  if (response.body) await response.body.cancel();
}

/** The most a small JSON response may weigh, in bytes, unless a caller knows better. */
export const SMALL_RESPONSE_BYTES = 16384;

/** Bytes converted between yields, about one network read's worth on the bar. */
const SLICE_BYTES = 2048;

/**
 * A response's whole body. One that declares more than `maxBytes` is released
 * unread; one that turns out longer is refused. The bytes stay in the
 * firmware's memory, behind a small ArrayBuffer object in the app's heap.
 */
export async function bodyBytes(response: Response, maxBytes: number): Promise<Uint8Array> {
  if (Number(response.headers.get("content-length")) > maxBytes) {
    await discardBody(response);
    throw new Error("Response too large");
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > maxBytes) throw new Error("Response too large");
  return bytes;
}

/**
 * The response body parsed as JSON. Fails when the body is longer than
 * `maxBytes`, lost in transit, or not valid UTF-8 and JSON.
 */
export async function smallJson(response: Response, maxBytes = SMALL_RESPONSE_BYTES): Promise<unknown> {
  const bytes = await bodyBytes(response, maxBytes);
  const blocks: string[] = [];
  // Repeatedly extending one string copies the whole response on JerryScript,
  // so 128-byte blocks are joined once. Small native conversions bound the
  // argument stack. `apply` reads the bytes as an array-like; spreading them
  // takes an iterator step per byte, which on the bar cost 1.4 s for a 6.6 KB
  // reply against 106 ms this way. Yielding between slices keeps input and
  // drawing responsive while a long reply is converted.
  for (let i = 0; i < bytes.length; i += 128) {
    if (i > 0 && i % SLICE_BYTES === 0) await new Promise<void>((resolve) => setTimeout(resolve, 0));
    blocks.push(String.fromCharCode.apply(null, bytes.subarray(i, i + 128) as unknown as number[]));
  }
  let text = blocks.join("");
  // The blocks and the undecoded text are let go before parsing, which is the
  // reply's largest moment in the heap.
  blocks.length = 0;
  text = utf8(text);
  return JSON.parse(text);
}
