import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import type { PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";

export type Db = PgliteDatabase;

export async function openDb(dataDir?: string): Promise<{ db: Db; client: PGlite }> {
  const client = dataDir ? new PGlite(dataDir) : new PGlite();
  const db = drizzle({ client });
  await migrate(db, { migrationsFolder: path.resolve(import.meta.dirname, "../../drizzle") });
  return { db, client };
}
