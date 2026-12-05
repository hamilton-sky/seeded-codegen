import { PGlite } from "@electric-sql/pglite";
import { drizzle, type PgliteDatabase } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { fileURLToPath } from "node:url";
import * as schema from "./schema.ts";

export type Db = PgliteDatabase<typeof schema>;

const migrationsFolder = fileURLToPath(new URL("../../drizzle", import.meta.url));

// Opens PGlite (in memory, or in dataDir when given) and applies drizzle/.
export async function openDatabase(dataDir?: string): Promise<{ client: PGlite; db: Db }> {
  const client = new PGlite(dataDir || undefined);
  await client.waitReady;
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder });
  return { client, db };
}
