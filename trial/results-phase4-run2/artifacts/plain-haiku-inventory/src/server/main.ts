import { openDb } from "../db/client.ts";
import { createApp } from "./app.ts";

const port = Number(process.env.PORT || 3000);
const dataDir = process.env.PGLITE_DATA_DIR || undefined;

const { db } = await openDb(dataDir);
const app = createApp(db);

app.listen(port, () => {
  console.log(`inventory listening on http://127.0.0.1:${port} (UI at /ui/)`);
});
