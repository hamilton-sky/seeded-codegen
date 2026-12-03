import { openDatabase } from "../db/client.ts";
import { createApp } from "./app.ts";
import { scheduleNightlyLapse } from "./lapse.ts";

const port = Number(process.env.PORT ?? 3000) || 3000;
const db = await openDatabase(process.env.PGLITE_DATA_DIR || undefined);
const app = createApp(db);
scheduleNightlyLapse(db);

const server = app.listen(port, () => {
  console.log(`Claims office listening on http://localhost:${port} (UI at /ui/)`);
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close();
    process.exit(0);
  });
}
