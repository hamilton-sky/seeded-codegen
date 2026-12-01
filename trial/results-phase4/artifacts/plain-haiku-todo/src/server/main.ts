import { openDatabase } from "../db/client.ts";
import { createApp } from "./app.ts";

const port = Number(process.env.PORT ?? "3000");
// Unset or empty means an in-memory database.
const dataDir = process.env.PGLITE_DATA_DIR || undefined;

const db = await openDatabase(dataDir);
const app = createApp(db);

app.listen(port, () => {
  console.log(`todo app listening on port ${port}`);
});
