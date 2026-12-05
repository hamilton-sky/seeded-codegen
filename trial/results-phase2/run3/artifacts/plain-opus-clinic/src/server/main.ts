import { openDb } from "../db/client.ts";
import { createApp } from "./app.ts";

const port = Number(process.env.PORT) || 3000;
const { db, close } = await openDb(process.env.PGLITE_DATA_DIR || undefined);
const app = createApp(db);

const server = app.listen(port, () => {
  console.log(`Clinic app listening on http://localhost:${port}/ui/`);
});

function shutdown() {
  server.close(() => {
    void close().finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(0), 2000).unref();
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
