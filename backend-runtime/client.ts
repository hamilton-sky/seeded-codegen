// Opens the app's database and brings it up to date. Copied as is into every generated app (src/db/client.ts).
// The one place to switch to a real Postgres later.
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";

/** The app's drizzle/ folder (written by drizzle-kit), found relative to this file: src/db/ -> ../../drizzle. */
const migrationsFolder = join(import.meta.dirname, "..", "..", "drizzle");

/**
 * PGlite in memory when `dataDir` is unset or empty, otherwise in that folder; then applies every migration
 * in drizzle/ before returning. Throws, naming the folder, when the migrations cannot be applied.
 */
export async function openDb(dataDir: string | undefined = process.env.PGLITE_DATA_DIR) {
  const client = dataDir ? new PGlite(dataDir) : new PGlite();
  const db = drizzle({ client });
  try {
    await migrate(db, { migrationsFolder });
  } catch (e) {
    await client.close();
    throw new Error(`could not apply the migrations in ${migrationsFolder} to ${dataDir ? dataDir : "the in-memory database"}: ${(e as Error).message}`, { cause: e });
  }
  return db;
}

export type Db = Awaited<ReturnType<typeof openDb>>;
