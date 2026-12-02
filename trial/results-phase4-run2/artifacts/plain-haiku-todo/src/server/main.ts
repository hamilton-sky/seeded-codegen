import { openDatabase } from "../db/client.ts";
import { createApp } from "./app.ts";

const port = process.env.PORT ? Number(process.env.PORT) : 3000;

const db = await openDatabase(process.env.PGLITE_DATA_DIR);
const app = createApp(db);

app.listen(port, () => {
  console.log(`todo app listening on http://localhost:${port} (UI at /ui/)`);
});
