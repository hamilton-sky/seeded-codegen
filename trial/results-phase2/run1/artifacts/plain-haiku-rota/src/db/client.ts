import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "./schema.ts";

export type Db = ReturnType<typeof drizzle<typeof schema>>;

export type Database = {
  pg: PGlite;
  db: Db;
};

const migrationsFolder = fileURLToPath(new URL("../../drizzle", import.meta.url));

/** Opens PGlite (in memory, or in `dataDir`) and applies the migrations in drizzle/. */
export async function openDatabase(dataDir?: string): Promise<Database> {
  const pg = dataDir ? new PGlite(dataDir) : new PGlite();
  const db = drizzle(pg, { schema });
  await migrate(db, { migrationsFolder });
  return { pg, db };
}
