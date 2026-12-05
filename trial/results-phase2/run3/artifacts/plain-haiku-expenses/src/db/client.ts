import { PGlite } from '@electric-sql/pglite';
import { drizzle, type PgliteDatabase } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import { fileURLToPath } from 'node:url';
import * as schema from './schema.ts';

export type Db = PgliteDatabase<typeof schema>;

/** Opens PGlite (in memory, or in dataDir) and applies the migrations in drizzle/. */
export async function openDatabase(dataDir?: string): Promise<{ db: Db; client: PGlite }> {
  const client = dataDir ? new PGlite(dataDir) : new PGlite();
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: fileURLToPath(new URL('../../drizzle', import.meta.url)) });
  return { db, client };
}
