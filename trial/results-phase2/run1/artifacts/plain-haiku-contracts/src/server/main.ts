import { openDb } from "../db/client.ts";
import { createApp } from "./app.ts";

const port = process.env.PORT ? Number(process.env.PORT) : 3000;
const db = await openDb(process.env.PGLITE_DATA_DIR || undefined);
const app = createApp(db);

app.listen(port, () => {
  console.log(`Contracts app listening on http://127.0.0.1:${port} (UI at /ui/)`);
});
