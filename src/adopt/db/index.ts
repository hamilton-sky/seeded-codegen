// adoptDb(target): a Postgres URL or a SQLite file to an AdoptResult.
import { existsSync } from "node:fs";
import { adoptNorm } from "../emit";
import type { AdoptResult, NormSchema } from "../types";
import { introspectPostgresUrl } from "./postgres";
import { introspectSqliteFile } from "./sqlite";

export const isPostgresUrl = (target: string): boolean => /^postgres(ql)?:\/\//i.test(target);

/** Reads the schema of a live Postgres URL or a SQLite file. Throws a message a person can act on. */
export async function introspectDb(target: string, opts: { schema?: string } = {}): Promise<NormSchema> {
  if (isPostgresUrl(target)) return introspectPostgresUrl(target, opts.schema);
  if (!existsSync(target)) throw new Error(`"${target}" is neither a postgres:// URL nor an existing SQLite file.`);
  return introspectSqliteFile(target);
}

export async function adoptDb(target: string, opts: { schema?: string } = {}): Promise<AdoptResult> {
  return adoptNorm(await introspectDb(target, opts));
}

export { introspectPostgres, type PgQuery } from "./postgres";
export { introspectSqliteDb } from "./sqlite";
