import { openDb } from "../db/client.ts";
import { createApp } from "./app.ts";
import { closeExpiredOpenings } from "./store.ts";

const port = Number(process.env.PORT ?? 3000);
const db = await openDb(process.env.PGLITE_DATA_DIR || undefined);
const app = createApp(db);

/** Today's date as YYYY-MM-DD, local to the server. */
function today(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

async function nightly() {
  try {
    const n = await closeExpiredOpenings(db, today());
    if (n) console.log(`[nightly] closed ${n} role(s) past their closing date`);
  } catch (err) {
    console.error("[nightly] failed", err);
  }
}

/** Runs the sweep now, then every night just after midnight. */
function scheduleNightly() {
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5);
  setTimeout(() => {
    void nightly();
    scheduleNightly();
  }, next.getTime() - now.getTime()).unref();
}
await nightly();
scheduleNightly();

app.listen(port, () => {
  console.log(`Hiring pipeline listening on http://localhost:${port}`);
});
