// SPDX-License-Identifier: GPL-2.0-or-later
// The streaming reader for the alert feed: it keeps the few fields the
// warning policy reads, and treats anything malformed as a failed poll.
import assert from "node:assert/strict";
import test from "node:test";
import { CapProjection, projectCap } from "../../shared/alerts/cap-stream.ts";

/** Feeds `bytes` to a projection `size` at a time and returns what it let through. */
function project(bytes: Uint8Array, size: number): unknown[] {
  const out: unknown[] = [];
  const projection = new CapProjection((feature) => out.push(feature));
  for (let i = 0; i < bytes.length; i += size) {
    // The parser yields so that a long response cannot block the bar.
    for (const checkpoint of projection.feed(bytes.subarray(i, i + size))) void checkpoint;
  }
  projection.finish();
  return out;
}

// `any[]`: the tests reach into whatever JSON the projection let through.
function parse(text: string, size = 7): any[] {
  return JSON.parse(JSON.stringify(project(new TextEncoder().encode(text), size)));
}

/**
 * A feature with accents, a symbol outside the BMP, an escaped quote, and bulk
 * the policy never reads.
 */
const FEATURE = {
  type: "Feature",
  id: "urn:public:1",
  properties: {
    event: "Sevère ① 🌧 Warning",
    status: "Actual",
    severity: "Severe",
    headline: "First\nsecond",
    effective: "2026-11-27T00:00:00Z",
    references: [{ identifier: "previous", sender: "ignored" }, "old-id"],
    description: 'irrelevant \\" text',
    instruction: "not presentation",
    parameters: { hidden: [1, 2, 3] },
  },
  geometry: {
    type: "Polygon",
    coordinates: [
      [
        [1.25, -20.1],
        [2.3e-5, 0],
      ],
    ],
  },
};

test("a feature keeps only the fields the warning policy reads, wherever the stream is cut", () => {
  const text = JSON.stringify({ type: "FeatureCollection", features: [FEATURE], updated: "ignored" });
  const expected = JSON.parse(JSON.stringify(FEATURE));
  delete expected.geometry;
  delete expected.properties.description;
  delete expected.properties.instruction;
  delete expected.properties.parameters;
  delete expected.properties.references[0].sender;
  for (const size of [1, 2, 3, 7, 256, 4096]) assert.deepEqual(parse(text, size), [expected], `${size}-byte chunks`);
});

test("an empty feature list is a complete answer with no features", () => {
  assert.deepEqual(parse('{"features":[]}'), []);
});

test("list entries that are not objects are passed on as they are", () => {
  assert.deepEqual(parse('{"features":[null,3,"not a feature",true,false]}'), [null, 3, "not a feature", true, false]);
});

test("a long description and a large geometry are never held in memory", () => {
  const huge = {
    ...FEATURE,
    geometry: { coordinates: Array(8000).fill([1.123456, -20.123456]) },
    properties: { ...FEATURE.properties, description: "☁".repeat(70000) },
  };
  const result = parse(JSON.stringify({ features: [huge] }), 4096);
  assert.ok(JSON.stringify(result).length < 600);
  assert.equal(result[0].properties.event, FEATURE.properties.event);
  assert.equal(result[0].geometry, undefined);
});

test("a malformed reply is an error, never an empty answer", () => {
  const bad = [
    "",
    "{}",
    "[]",
    '{"features":{}}',
    '{"features":null}',
    '{"features":[],}',
    '{"features":[,]}',
    '{"features":[]}{"features":[]}',
    '{"features":[] garbage}',
    '{"features":[] "x":1}',
    '{"features":[{}}',
    '{"features":[1 2]}',
    '{"features":01}',
    '{"features":[]}false',
    '{"features":[],"features":[]}',
    '{"features":[],"other":"\\q"}',
    '{"features":[],"other":"\\u0XX0"}',
    '{"features":[],"other":"\n"}',
    '{"features":[],"other":[1,]}',
    '{"features":[1e,2]}',
  ];
  for (const input of bad) assert.throws(() => parse(input), Error, input);
});

test("a reply beyond one of the reader's limits is an error that names the limit", () => {
  const oversized = { id: "A".repeat(4000), properties: { headline: "B".repeat(4000), event: "C".repeat(300) } };
  const cases: [string, unknown, RegExp][] = [
    ["257 features", { features: Array(257).fill(null) }, /features/],
    ["65 references", { features: [{ properties: { references: Array(65).fill("x") } }] }, /references/],
    ["a 4097-character field", { features: [{ properties: { event: "A".repeat(4097) } }] }, /string/],
    ["a feature of several long fields", { features: [oversized] }, /feature/],
  ];
  for (const [name, reply, limit] of cases) assert.throws(() => parse(JSON.stringify(reply)), limit, name);
  assert.throws(
    () => parse(JSON.stringify({ features: [], ignored: "A".repeat(1024 * 1024) }), 4096),
    /response/,
    "a megabyte reply",
  );
  assert.throws(
    () => parse('{"features":[],"deep":' + "[".repeat(33) + "0" + "]".repeat(33) + "}"),
    /nesting/,
    "33 levels of nesting",
  );
});

test("invalid UTF-8 is an error even inside a field that is not kept", () => {
  const encode = (text: string) => new TextEncoder().encode(text);
  for (const invalid of [[0xc0, 0xaf], [0xed, 0xa0, 0x80], [0xf4, 0x90, 0x80, 0x80], [0xe2, 0x22], [0x80]]) {
    const bytes = new Uint8Array([...encode('{"features":[],"description":"'), ...invalid, ...encode('"}')]);
    assert.throws(() => project(bytes, bytes.length), /UTF-8/, invalid.join(" "));
  }
});

/**
 * A response whose stream delivers one whole feature and is then lost, counting
 * how often its reader is released.
 */
function lostMidStream() {
  let chunk = 0;
  const released = { count: 0 };
  const response = {
    body: {
      getReader: () => ({
        async read() {
          return chunk++ === 0
            ? { done: false, value: new TextEncoder().encode('{"features":[' + JSON.stringify(FEATURE) + ",") }
            : { done: true, value: new Error("transport lost") };
        },
        async cancel() {
          released.count++;
        },
      }),
    },
  } as unknown as Response;
  return { response, released };
}

/** Reads a stream that is lost part-way, keeping what it delivers before then. */
function readLostStream() {
  const { response, released } = lostMidStream();
  const staged: unknown[] = [];
  let published = false;
  const read = (async () => {
    await projectCap(response, (feature) => staged.push(feature));
    published = true;
  })();
  return { read, staged, published: () => published, released };
}

test("a stream lost part-way is an error, and nothing is published", async () => {
  const lost = readLostStream();
  await assert.rejects(lost.read, /Interrupted/);
  assert.equal(lost.published(), false);
});

test("what a lost stream delivered before it broke off stays staged", async () => {
  const lost = readLostStream();
  await lost.read.catch(() => {});
  assert.equal(lost.staged.length, 1);
});

test("a stream lost part-way has its reader released", async () => {
  const lost = readLostStream();
  await lost.read.catch(() => {});
  assert.equal(lost.released.count, 1);
});

/** Reads a stream for a request that is no longer wanted, counting what it delivers. */
function readSuperseded() {
  const { response, released } = lostMidStream();
  let delivered = 0;
  const read = projectCap(
    response,
    () => delivered++,
    () => false,
  );
  return { read, delivered: () => delivered, released };
}

test("a superseded request stops before reading anything", async () => {
  const superseded = readSuperseded();
  await assert.rejects(superseded.read, /superseded/);
  assert.equal(superseded.delivered(), 0);
});

test("a superseded request has its reader released", async () => {
  const superseded = readSuperseded();
  await superseded.read.catch(() => {});
  assert.equal(superseded.released.count, 1);
});

/** A complete reply of `count` features, delivered in one chunk and read without waiting. */
function wholeReply(count: number): Response {
  const chunks = [
    new TextEncoder().encode(JSON.stringify({ type: "FeatureCollection", features: Array(count).fill(FEATURE) })),
  ];
  return {
    body: {
      getReader: () => ({
        async read() {
          const value = chunks.shift();
          return value ? { done: false, value } : { done: true, value: undefined };
        },
        async cancel() {},
      }),
    },
  } as unknown as Response;
}

test("a long parse gives way to the rest of the app between slices, and still reads the whole reply", async (t) => {
  // Each reading of the clock is a second after the last: every slice runs long.
  let now = 0;
  t.mock.method(Date, "now", () => (now += 1000));
  let otherWork = false;
  setTimeout(() => (otherWork = true), 0);
  const received: unknown[] = [];
  await projectCap(wholeReply(3), (feature) => received.push(feature));
  assert.equal(otherWork, true);
  assert.equal(received.length, 3);
});

test("a quick parse finishes without giving way", async (t) => {
  t.mock.method(Date, "now", () => 0);
  let otherWork = false;
  const timer = setTimeout(() => (otherWork = true), 0);
  await projectCap(wholeReply(3), () => {});
  clearTimeout(timer);
  assert.equal(otherWork, false);
});

test("a request superseded part-way through a reply stops there, before the rest is passed on", async () => {
  let checks = 0;
  const received: unknown[] = [];
  // Still wanted when reading starts and at the first checkpoint, and not after.
  const wanted = () => ++checks <= 2;
  await assert.rejects(
    projectCap(wholeReply(3), (feature) => received.push(feature), wanted),
    /superseded/,
  );
  assert.ok(received.length < 3, `${received.length} of 3 features were passed on`);
});
