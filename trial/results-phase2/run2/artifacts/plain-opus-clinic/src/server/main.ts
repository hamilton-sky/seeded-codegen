import { openDb } from "../db/client.ts";
import { createApp } from "./app.ts";

const port = Number(process.env.PORT ?? 3000) || 3000;
const { db } = await openDb(process.env.PGLITE_DATA_DIR || undefined);
const app = createApp(db);

app.listen(port, () => {
  console.log(`Clinic app listening on http://localhost:${port} (UI at /ui/)`);
});
