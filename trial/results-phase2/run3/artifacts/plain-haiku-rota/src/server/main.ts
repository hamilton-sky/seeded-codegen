import { openDatabase } from "../db/client.ts";
import { createApp } from "./app.ts";

const port = Number(process.env.PORT || 3000);
const db = await openDatabase();
const app = createApp(db);

app.listen(port, () => {
  console.log(`rota listening on http://127.0.0.1:${port}/ui/`);
});
