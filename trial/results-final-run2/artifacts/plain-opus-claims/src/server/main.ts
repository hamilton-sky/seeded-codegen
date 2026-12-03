import { openDatabase } from "../db/client.ts";
import { createApp } from "./app.ts";
import { lapseOverdueDrafts, scheduleNightlyLapse } from "./lapse.ts";

const port = Number(process.env.PORT ?? 3000) || 3000;
const { db } = await openDatabase(process.env.PGLITE_DATA_DIR || undefined);

// Catch up on a sweep missed while the server was down, then run it every night.
await lapseOverdueDrafts(db);
scheduleNightlyLapse(db);

const app = createApp(db);
app.listen(port, () => {
  console.log(`Claims office listening on http://localhost:${port} (UI at /ui/)`);
});
