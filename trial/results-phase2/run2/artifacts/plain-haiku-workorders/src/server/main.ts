import { fileURLToPath } from "node:url";
import { openDatabase } from "../db/client.ts";
import { createApp } from "./app.ts";

const port = Number(process.env.PORT) || 3000;
const db = await openDatabase(process.env.PGLITE_DATA_DIR);
const app = createApp(db, fileURLToPath(new URL("../../dist/web", import.meta.url)));

app.listen(port, () => {
  console.log(`Facilities work orders listening on http://localhost:${port}/ui/`);
});
