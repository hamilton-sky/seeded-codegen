import { openDb } from "../db/client.ts";
import { createApp } from "./app.ts";

const port = Number(process.env.PORT) || 3000;
const db = await openDb(process.env.PGLITE_DATA_DIR || undefined);
const app = createApp(db);

const server = app.listen(port, () => {
  console.log(`Expenses app listening on http://localhost:${port}/ui/`);
});

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    server.close();
    process.exit(0);
  });
}
