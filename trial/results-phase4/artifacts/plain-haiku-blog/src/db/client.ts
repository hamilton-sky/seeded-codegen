import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import type { PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { fileURLToPath } from "node:url";
import * as schema from "./schema.ts";

export type Db = PgliteDatabase<typeof schema>;

export type OpenedDb = {
  db: Db;
  close: () => Promise<void>;
};

const migrationsFolder = fileURLToPath(new URL("../../drizzle", import.meta.url));

// Opens PGlite (in memory when no data dir is given) and applies the migrations in drizzle/.
export async function openDb(dataDir?: string): Promise<OpenedDb> {
  const client = new PGlite(dataDir);
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder });
  return { db, close: () => client.close() };
}
