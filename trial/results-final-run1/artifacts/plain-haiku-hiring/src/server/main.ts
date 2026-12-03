import { openDatabase } from "../db/client.ts";
import { createApp } from "./app.ts";
import { createNotifier } from "./hr.ts";
import { closeExpiredOpenings } from "./sweep.ts";

const port = Number(process.env.PORT || 3000);
const { db } = await openDatabase(process.env.PGLITE_DATA_DIR || undefined);
const app = createApp({ db, notify: createNotifier(process.env.HR_WEBHOOK_URL) });

// Close expired roles at startup and then hourly, so a role closes within an hour of its date.
const sweep = () => {
  closeExpiredOpenings(db).catch((error: unknown) => console.error("[sweep] failed", error));
};
sweep();
setInterval(sweep, 60 * 60 * 1000).unref();

app.listen(port, () => {
  console.log(`Hiring app listening on http://localhost:${port}/ui/`);
});
