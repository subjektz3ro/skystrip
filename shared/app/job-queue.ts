// SPDX-License-Identifier: GPL-2.0-or-later
// Runs one network job at a time. A newer request replaces a waiting one, and
// cancelling makes any reply still in flight irrelevant to its caller.
//
// There is deliberately no deadline here. The firmware cannot abort a
// request, so giving up on one and starting another would leave two in
// flight; the firmware's own request timeout is what ends a stalled job.

/** Returns false once the job has been cancelled or superseded. */
export type StillValid = () => boolean;

export interface JobQueue<Job> {
  readonly busy: boolean;
  enqueue(job: Job): void;
  /** Drops the waiting job and invalidates the running one. */
  cancel(): void;
}

interface JobQueueOptions<Job> {
  run(job: Job, valid: StillValid): Promise<void>;
  /** Called when a job threw instead of handling its own failure. */
  abandoned(job: Job): void;
  logError(error: unknown): void;
}

export function createJobQueue<Job>(options: JobQueueOptions<Job>): JobQueue<Job> {
  let waiting: Job | null = null;
  let busy = false;
  let epoch = 0;

  async function drain(): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      while (waiting !== null) {
        const job = waiting;
        const started = epoch;
        waiting = null;
        try {
          await options.run(job, () => epoch === started);
        } catch (error) {
          options.logError(error);
          // Unless it was cancelled meanwhile, let the caller tidy up what the
          // job left behind, so the next one is not stranded behind it.
          if (epoch === started) {
            epoch++;
            options.abandoned(job);
          }
        }
      }
    } finally {
      busy = false;
    }
  }

  return {
    get busy() {
      return busy;
    },
    enqueue(job) {
      waiting = job;
      void drain().catch(options.logError);
    },
    cancel() {
      epoch++;
      waiting = null;
    },
  };
}
