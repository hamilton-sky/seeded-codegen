import { openDb } from "../db/client.ts";
import { createApp } from "./app.ts";

const port = Number(process.env.PORT ?? 3000) || 3000;
const { db, client } = await openDb(process.env.PGLITE_DATA_DIR || undefined);
const app = createApp(db);

const server = app.listen(port, () => {
  console.log(`Work orders listening on http://localhost:${port}/ui/`);
});

async function shutdown() {
  server.close();
  await client.close();
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
