import { openDatabase } from "../db/client.ts";
import { createApp } from "./app.ts";

const port = process.env.PORT ? Number(process.env.PORT) : 3000;

// PGLITE_DATA_DIR names a folder to keep the data in; unset means in memory.
const db = await openDatabase(process.env.PGLITE_DATA_DIR || undefined);
const app = createApp(db);

app.listen(port, () => {
  console.log(`listening on http://localhost:${port} (UI at /ui/)`);
});
