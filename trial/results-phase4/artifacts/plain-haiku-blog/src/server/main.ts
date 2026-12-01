import { openDb } from "../db/client.ts";
import { createApp } from "./app.ts";

const port = process.env.PORT ? Number(process.env.PORT) : 3000;
const dataDir = process.env.PGLITE_DATA_DIR || undefined;

const { db } = await openDb(dataDir);
const app = createApp(db);

app.listen(port, () => {
  console.log(`blog listening on port ${port}`);
});
