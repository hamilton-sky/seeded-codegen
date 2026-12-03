import type { Db } from "../db/client.ts";
import { closeExpiredOpenings } from "./views.ts";

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Closes roles whose closing date has passed: once at start-up (in case the server was down
 * at midnight) and then every night just after midnight (UTC).
 */
export function scheduleNightlyClose(db: Db): () => void {
  let timer: NodeJS.Timeout | undefined;
  const run = async () => {
    try {
      const n = await closeExpiredOpenings(db, today());
      if (n > 0) console.log(`[nightly] closed ${n} role(s) past their closing date`);
    } catch (err) {
      console.error("[nightly] could not close expired roles:", err);
    }
  };
  const scheduleNext = () => {
    const now = new Date();
    const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 5);
    timer = setTimeout(async () => {
      await run();
      scheduleNext();
    }, next - now.getTime());
    timer.unref();
  };
  void run();
  scheduleNext();
  return () => clearTimeout(timer);
}
