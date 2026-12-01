import { PGlite } from "@electric-sql/pglite";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { fileURLToPath } from "node:url";
import * as schema from "./schema.ts";

export type Db = PgliteDatabase<typeof schema>;

// dataDir: a folder for the database files, or undefined for an in-memory database.
export async function openDatabase(dataDir?: string): Promise<{ client: PGlite; db: Db }> {
  const client = new PGlite(dataDir);
  const db = drizzle(client, { schema });
  await migrate(db, {
    migrationsFolder: fileURLToPath(new URL("../../drizzle", import.meta.url)),
  });
  return { client, db };
}
