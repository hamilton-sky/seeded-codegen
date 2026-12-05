import { PGlite } from "@electric-sql/pglite";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { fileURLToPath } from "node:url";
import * as schema from "./schema.ts";

export type Db = PgliteDatabase<typeof schema>;

const migrationsFolder = fileURLToPath(new URL("../../drizzle", import.meta.url));

/** Opens PGlite (in memory, or in PGLITE_DATA_DIR) and applies the migrations in drizzle/. */
export async function openDatabase(dataDir: string | undefined = process.env.PGLITE_DATA_DIR): Promise<Db> {
  const client = new PGlite(dataDir || undefined);
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder });
  return db;
}
