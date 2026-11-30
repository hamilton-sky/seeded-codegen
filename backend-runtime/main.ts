// Starts the app: opens the database, then listens on PORT (3000 when unset). Copied as is into every
// generated app (src/server/main.ts).
import { openDb } from "../db/client.ts";
import { createApp } from "./app.ts";

const rawPort = process.env.PORT ?? "3000";
const port = Number(rawPort);
if (!/^\d+$/.test(rawPort) || port > 65535) {
  console.error(`PORT must be a whole number from 0 to 65535; got "${rawPort}"`);
  process.exit(1);
}

const db = await openDb();
const server = createApp(db).listen(port, () => console.log(`listening on port ${port}`));
server.on("error", (e) => {
  console.error(`could not listen on port ${port}: ${e.message}`);
  process.exit(1);
});
