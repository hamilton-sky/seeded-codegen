import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle, type PgliteDatabase } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import * as schema from './schema.ts';

export type Db = PgliteDatabase<typeof schema>;

const MIGRATIONS = fileURLToPath(new URL('../../drizzle', import.meta.url));

// Opens PGlite in memory, or in the folder given, and applies the migrations in drizzle/.
export async function openDatabase(dataDir?: string): Promise<{ db: Db; client: PGlite }> {
  const client = new PGlite(dataDir || undefined);
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: MIGRATIONS });
  return { db, client };
}
