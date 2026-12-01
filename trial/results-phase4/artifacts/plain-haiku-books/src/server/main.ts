import { openDatabase } from "../db/client.ts";
import { createApp } from "./app.ts";

const port = Number(process.env.PORT || 3000);
const db = await openDatabase(process.env.PGLITE_DATA_DIR || undefined);

createApp(db).listen(port, () => {
  console.log(`books app listening on port ${port}`);
});
