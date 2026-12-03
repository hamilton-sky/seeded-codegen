import { openDb } from "../db/client.ts";
import { createApp } from "./app.ts";
import { scheduleNightlyClose } from "./nightly.ts";

const port = Number(process.env.PORT ?? 3000);
const { db } = await openDb(process.env.PGLITE_DATA_DIR || undefined);
scheduleNightlyClose(db);

createApp(db).listen(port, () => {
  console.log(`Hiring pipeline listening on http://localhost:${port}/ui/`);
});
