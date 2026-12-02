// Runs the app's background jobs (src/server/jobs.ts, generated from the spec) on their intervals. Copied as is into a
// generated app (src/server/scheduler.ts) only when the spec declares jobs or webhooks. main.ts starts it; the app's
// tests call a job's run function directly instead.
import type { Db } from "../db/client.ts";

/** What a custom job (src/server/jobs.custom.ts) is called with. */
export type JobContext = { db: Db };

export type Job = { name: string; everyMs: number; run: (db: Db) => Promise<unknown> };

/**
 * Starts every job: each runs every `everyMs`, never twice at once (a run still going when the next is due skips that
 * turn). A run that throws is logged, and the job keeps its schedule. JOBS=off starts none. Answers a stop function.
 */
export function startJobs(db: Db, jobs: readonly Job[], env: Record<string, string | undefined> = process.env): () => void {
  if (env.JOBS === "off") return () => undefined;
  const timers = jobs.map((job) => {
    let running = false;
    const timer = setInterval(() => {
      if (running) return;
      running = true;
      job.run(db).then(
        () => {
          running = false;
        },
        (e: unknown) => {
          running = false;
          console.error(`job ${job.name} failed:`, e);
        },
      );
    }, job.everyMs);
    timer.unref();
    return timer;
  });
  return () => timers.forEach((t) => clearInterval(t));
}
