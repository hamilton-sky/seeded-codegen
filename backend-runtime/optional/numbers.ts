// Human record numbers: `CT-2027-0042`. The counter lives in a row of codegen_number_sequences, updated in the create's
// own transaction: two creates cannot take the same number (the second waits for the first's row lock), and a create that
// is refused gives its number back. Copied as is into a generated app (src/server/numbers.ts) only when a resource
// declares `number`.
import { sql } from "drizzle-orm";
import { codegenNumberSequences } from "../db/number-sequences-schema.ts";
import type { Db } from "../db/client.ts";

/** drizzle's transaction handle on the app's database. */
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** A pattern with its tokens filled in: `{YYYY}` and `{YY}` are the year, a run of `N` the counter, padded with zeros. */
export function formatNumber(pattern: string, n: number, year: number): string {
  return pattern.replace(/\{(YYYY|YY|N+)\}/g, (_, token: string) =>
    token === "YYYY" ? String(year).padStart(4, "0") : token === "YY" ? String(year % 100).padStart(2, "0") : String(n).padStart(token.length, "0"),
  );
}

/** The next record number for `key`: the counter starts at 1, and with `yearly` again in each (UTC) year. */
export async function recordNumber(tx: Tx, key: string, pattern: string, yearly: boolean): Promise<string> {
  const year = new Date().getUTCFullYear();
  const [row] = await tx
    .insert(codegenNumberSequences)
    .values({ key: yearly ? `${key}:${year}` : key, value: 1 })
    .onConflictDoUpdate({ target: codegenNumberSequences.key, set: { value: sql`${codegenNumberSequences.value} + 1` } })
    .returning({ value: codegenNumberSequences.value });
  return formatNumber(pattern, row!.value, year);
}
