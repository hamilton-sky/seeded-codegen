import { openDatabase } from "../db/client.ts";
import { createApp } from "./app.ts";

const port = Number(process.env.PORT ?? 3000);
const { db } = await openDatabase(process.env.PGLITE_DATA_DIR || undefined);
const app = createApp(db);

app.listen(port, () => {
  console.log(`Vendor contracts listening on http://localhost:${port}/ui/`);
});
