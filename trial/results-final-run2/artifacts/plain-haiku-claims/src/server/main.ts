import { openDatabase } from '../db/client.ts';
import { createApp } from './app.ts';
import { startNightlyLapse } from './lapse.ts';
import { createPayments } from './payments.ts';

const port = Number(process.env.PORT) || 3000;
const db = await openDatabase(process.env.PGLITE_DATA_DIR || undefined);
const app = createApp({ db, payments: createPayments(process.env) });
startNightlyLapse(db);

app.listen(port, () => {
  console.log(`Claims office listening on port ${port}; UI at /ui/`);
});
