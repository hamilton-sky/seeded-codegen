import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "./schema.ts";

const migrationsFolder = fileURLToPath(new URL("../../drizzle", import.meta.url));

function connect(client: PGlite) {
  return drizzle(client, { schema });
}

export type Db = ReturnType<typeof connect>;

/** Opens PGlite (in memory, or in `dataDir`) and applies the migrations in drizzle/. */
export async function openDb(dataDir?: string): Promise<{ db: Db; client: PGlite }> {
  const client = dataDir ? new PGlite(dataDir) : new PGlite();
  const db = connect(client);
  await migrate(db, { migrationsFolder });
  return { db, client };
}
