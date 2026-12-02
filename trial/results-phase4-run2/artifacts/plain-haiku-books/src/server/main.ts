import { openDb } from "../db/client.ts";
import { createApp } from "./app.ts";

const port = Number(process.env.PORT || "3000");
const db = await openDb(process.env.PGLITE_DATA_DIR);

createApp(db).listen(port, () => {
  console.log(`listening on http://127.0.0.1:${port}`);
});
