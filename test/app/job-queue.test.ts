// SPDX-License-Identifier: GPL-2.0-or-later
// The job queue on its own: one network job at a time, the newest waiting
// request kept, and a job told whether it is still wanted.
import assert from "node:assert/strict";
import { setImmediate as settle } from "node:timers/promises";
import test from "node:test";
import { createJobQueue } from "../../shared/app/job-queue.ts";
import type { StillValid } from "../../shared/app/job-queue.ts";
import { deferred } from "../helpers/app.ts";

/** A queue whose jobs stay in flight until the test finishes or fails them by name. */
function harness() {
  const started: string[] = [];
  const abandoned: string[] = [];
  const reported: unknown[] = [];
  const running = new Map<string, { valid: StillValid; finish(): void; fail(error: Error): void }>();
  const queue = createJobQueue<string>({
    run(job, valid) {
      started.push(job);
      const outcome = deferred<void>();
      running.set(job, { valid, finish: () => outcome.resolve(), fail: outcome.reject });
      return outcome.promise;
    },
    abandoned: (job) => abandoned.push(job),
    logError: (error) => reported.push(error),
  });
  return { queue, started, abandoned, reported, job: (name: string) => running.get(name)! };
}

/** A queue running "weather", with "alerts" waiting behind it, after "weather" threw. */
async function afterAFailure() {
  const h = harness();
  const failure = Error("job broke");
  h.queue.enqueue("weather");
  h.queue.enqueue("alerts");
  h.job("weather").fail(failure);
  await settle();
  return { h, failure };
}

/** A queue whose one job, "search", was cancelled and then threw. */
async function cancelledThenFailed() {
  const h = harness();
  h.queue.enqueue("search");
  h.queue.cancel();
  h.job("search").fail(Error("too late to matter"));
  await settle();
  return h;
}

test("a job starts as soon as it is enqueued, wanted", () => {
  const h = harness();
  h.queue.enqueue("weather");
  assert.deepEqual(h.started, ["weather"]);
  assert.equal(h.job("weather").valid(), true);
});

test("the queue is busy until its job ends", async () => {
  const h = harness();
  assert.equal(h.queue.busy, false);
  h.queue.enqueue("weather");
  assert.equal(h.queue.busy, true);
  h.job("weather").finish();
  await settle();
  assert.equal(h.queue.busy, false);
});

test("a job that finishes is neither reported nor handed back", async () => {
  const h = harness();
  h.queue.enqueue("weather");
  h.job("weather").finish();
  await settle();
  assert.deepEqual([h.abandoned, h.reported], [[], []]);
});

test("one job runs at a time: the next starts when the one before it ends", async () => {
  const h = harness();
  h.queue.enqueue("weather");
  h.queue.enqueue("alerts");
  assert.deepEqual(h.started, ["weather"]);
  h.job("weather").finish();
  await settle();
  assert.deepEqual(h.started, ["weather", "alerts"]);
  assert.equal(h.queue.busy, true);
  h.job("alerts").finish();
  await settle();
  assert.equal(h.queue.busy, false);
});

test("a newer request replaces the one still waiting", async () => {
  const h = harness();
  h.queue.enqueue("weather");
  h.queue.enqueue("search");
  h.queue.enqueue("locate");
  h.job("weather").finish();
  await settle();
  assert.deepEqual(h.started, ["weather", "locate"], "the search never ran");
});

test("a running job is still wanted after another is enqueued behind it", () => {
  const h = harness();
  h.queue.enqueue("weather");
  h.queue.enqueue("search");
  assert.equal(h.job("weather").valid(), true);
});

test("cancelling drops the waiting job", async () => {
  const h = harness();
  h.queue.enqueue("weather");
  h.queue.enqueue("alerts");
  h.queue.cancel();
  h.job("weather").finish();
  await settle();
  assert.deepEqual(h.started, ["weather"]);
});

test("cancelling makes the running job unwanted", () => {
  const h = harness();
  h.queue.enqueue("weather");
  h.queue.cancel();
  assert.equal(h.job("weather").valid(), false);
});

test("a cancelled job holds the queue until its request ends, as a request cannot be aborted", async () => {
  const h = harness();
  h.queue.enqueue("weather");
  h.queue.cancel();
  assert.equal(h.queue.busy, true);
  h.job("weather").finish();
  await settle();
  assert.equal(h.queue.busy, false);
});

test("a job enqueued after a cancel waits for the cancelled one to end", async () => {
  const h = harness();
  h.queue.enqueue("search");
  h.queue.cancel();
  h.queue.enqueue("weather");
  assert.deepEqual(h.started, ["search"], "two requests are never in flight together");
  h.job("search").finish();
  await settle();
  assert.deepEqual(h.started, ["search", "weather"]);
});

test("a job enqueued after a cancel is wanted, though the one before it is not", async () => {
  const h = harness();
  h.queue.enqueue("search");
  h.queue.cancel();
  h.queue.enqueue("weather");
  h.job("search").finish();
  await settle();
  assert.equal(h.job("search").valid(), false);
  assert.equal(h.job("weather").valid(), true);
});

test("a job that throws is reported", async () => {
  const { h, failure } = await afterAFailure();
  assert.deepEqual(h.reported, [failure]);
});

test("a job that throws is handed back to be tidied up", async () => {
  const { h } = await afterAFailure();
  assert.deepEqual(h.abandoned, ["weather"]);
});

test("a job that throws is no longer wanted, whatever it still does", async () => {
  const { h } = await afterAFailure();
  assert.equal(h.job("weather").valid(), false);
});

test("the queue carries on after a job throws", async () => {
  const { h } = await afterAFailure();
  assert.deepEqual(h.started, ["weather", "alerts"], "the next job is not stranded behind it");
  assert.equal(h.job("alerts").valid(), true);
});

test("a cancelled job that throws is still reported", async () => {
  const h = await cancelledThenFailed();
  assert.equal(h.reported.length, 1);
});

test("a cancelled job that throws is not handed back, as its caller has already moved on", async () => {
  const h = await cancelledThenFailed();
  assert.deepEqual(h.abandoned, []);
  assert.equal(h.queue.busy, false);
});
