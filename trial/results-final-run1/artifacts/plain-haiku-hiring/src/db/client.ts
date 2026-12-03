import { PGlite } from "@electric-sql/pglite";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { fileURLToPath } from "node:url";
import * as schema from "./schema.ts";

export type Db = PgliteDatabase<typeof schema>;

export interface Database {
  client: PGlite;
  db: Db;
}

// Opens PGlite (in memory when dataDir is undefined) and applies the migrations in drizzle/.
export async function openDatabase(dataDir?: string): Promise<Database> {
  const client = new PGlite(dataDir);
  await client.waitReady;
  const db = drizzle({ client, schema });
  await migrate(db, {
    migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url)),
  });
  return { client, db };
}
