// What the generated routers share for the rules that look at other rows: unique-together is the database's, but no
// overlap, capacity and monotonic rules are checked after a write, inside its transaction, after taking a lock for the
// scope, so two requests at once cannot both pass; and the archive filter and the `me` filter of a list. Copied as is into
// a generated app (src/server/rules.ts) only when a resource uses one of them.
import { and, asc, desc, eq, gt, gte, isNotNull, isNull, lt, lte, ne, sql, type SQL } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";

/** A column of any table. */
type AnyColumn = PgColumn;
import type { Db } from "../db/client.ts";
import { HttpError } from "./http.ts";

/** drizzle's transaction handle on the app's database. */
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** A table to look at: the table and its id column. */
type Table = { table: PgTable; id: AnyColumn };

/** Waits for the lock on `key` and `scope` (the values that name the group of rows) until the transaction ends. */
export async function lock(tx: Tx, key: string, scope: unknown[] = []): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`${key}:${JSON.stringify(scope)}`}))`);
}

/** Whether row `id` matches `where`: a rule with a condition applies only to the rows that match it. */
async function matches(tx: Tx, t: Table, id: string, where: SQL | undefined): Promise<boolean> {
  if (where === undefined) return true;
  return (await tx.select({ id: t.id }).from(t.table).where(and(eq(t.id, id), where)).limit(1)).length > 0;
}

/** `{max}`, `{total}`, `{previous}` and `{next}` in a message, filled in. */
export function fill(message: string, values: { max?: unknown; total?: unknown; previous?: unknown; next?: unknown }): string {
  return message.replace(/\{(max|total|previous|next)\}/g, (_, key: keyof typeof values) => String(values[key] ?? ""));
}

// ---- no overlap ----

export type OverlapSpec = {
  table: PgTable;
  id: AnyColumn;
  start: AnyColumn;
  end: AnyColumn;
  /** The scope: each column with the value the row has. */
  per: [AnyColumn, unknown][];
  where?: SQL;
  /** The lock's name. */
  key: string;
};

/**
 * Whether another row in the same scope has an interval that overlaps this row's `[start, end)`. Takes the scope's lock
 * first; a row that does not match `where`, or has no interval, overlaps nothing.
 */
export async function overlapFound(tx: Tx, o: OverlapSpec, row: { id: string; start: unknown; end: unknown }): Promise<boolean> {
  if (row.start === null || row.start === undefined || row.end === null || row.end === undefined) return false;
  if (!(await matches(tx, o, row.id, o.where))) return false;
  await lock(tx, o.key, o.per.map(([, v]) => v));
  const clash = await tx
    .select({ id: o.id })
    .from(o.table)
    .where(and(ne(o.id, row.id), ...o.per.map(([c, v]) => eq(c, v)), o.where, lt(o.start, row.end), gt(o.end, row.start)))
    .limit(1);
  return clash.length > 0;
}

// ---- capacity ----

export type CapacitySpec = {
  table: PgTable;
  id: AnyColumn;
  per: AnyColumn;
  perValue: unknown;
  mode: "count" | "sum" | "each";
  /** The summed column (sum). */
  value?: AnyColumn;
  /** This row's own value (each). */
  own?: unknown;
  where?: SQL;
  /** A number, or the parent's table, id column and the column that holds the limit. */
  max: number | { table: PgTable; id: AnyColumn; column: AnyColumn };
  key: string;
};

/** The limit and the total when the rows with this row's `per` value are over it, else null. A parent without a limit allows any. */
export async function capacityBreak(tx: Tx, c: CapacitySpec, row: { id: string }): Promise<{ max: number; total: number } | null> {
  if (!(await matches(tx, c, row.id, c.where))) return null;
  let max: number | null;
  if (typeof c.max === "number") max = c.max;
  else {
    const [parent] = await tx.select({ limit: c.max.column }).from(c.max.table).where(eq(c.max.id, c.perValue));
    max = parent?.limit === null || parent?.limit === undefined ? null : Number(parent.limit);
  }
  if (max === null) return null;
  if (c.mode === "each") {
    const own = Number(c.own);
    return own > max ? { max, total: own } : null;
  }
  await lock(tx, c.key, [c.perValue]);
  const total = c.mode === "sum" ? sql<number>`coalesce(sum(${c.value}), 0)` : sql<number>`count(*)`;
  const [found] = await tx.select({ total }).from(c.table).where(and(eq(c.per, c.perValue), c.where));
  const sum = Number(found?.total ?? 0);
  return sum > max ? { max, total: sum } : null;
}

// ---- monotonic ----

export type MonotonicSpec = {
  table: PgTable;
  id: AnyColumn;
  /** The column that may not go down. */
  value: AnyColumn;
  /** The column the rows are ordered by (the creation time when the spec names none). */
  by: AnyColumn;
  per: [AnyColumn, unknown][];
  strict: boolean;
  key: string;
};

/**
 * The other row this row's value does not fit beside, with the side it is on: `low` (an earlier row has a higher value)
 * or `high` (a later row has a lower one). Rows are ordered by `by`; an equal `by` counts as earlier.
 */
export async function monotonicBreak(
  tx: Tx,
  m: MonotonicSpec,
  row: { id: string; value: unknown; by: unknown },
): Promise<{ side: "low" | "high"; other: unknown } | null> {
  if (row.value === null || row.value === undefined || row.by === null || row.by === undefined) return null;
  await lock(tx, m.key, m.per.map(([, v]) => v));
  const scope = [ne(m.id, row.id), isNotNull(m.value), ...m.per.map(([c, v]) => eq(c, v))];
  const before = await tx
    .select({ other: m.value })
    .from(m.table)
    .where(and(...scope, lte(m.by, row.by), (m.strict ? gte : gt)(m.value, row.value)))
    .orderBy(desc(m.value))
    .limit(1);
  if (before[0]) return { side: "low", other: before[0].other };
  const after = await tx
    .select({ other: m.value })
    .from(m.table)
    .where(and(...scope, gt(m.by, row.by), (m.strict ? lte : lt)(m.value, row.value)))
    .orderBy(asc(m.value))
    .limit(1);
  return after[0] ? { side: "high", other: after[0].other } : null;
}

// ---- lists ----

/** `?archived=` on a list: `false` (the default) hides archived rows, `true` lists only them, `all` lists both. */
export function archivedWhere(query: Record<string, unknown>, column: AnyColumn, message: string): SQL | undefined {
  const raw = Object.hasOwn(query, "archived") ? query.archived : undefined;
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (value === undefined || value === "false") return isNull(column);
  if (value === "true") return isNotNull(column);
  if (value === "all") return undefined;
  throw new HttpError(400, message, "archived");
}

/** The query with `me` replaced by the signed-in user's id in each of `fields`: `?assigneeId=me`. */
export function meQuery(query: Record<string, unknown>, user: { id: string } | null, fields: readonly string[]): Record<string, unknown> {
  const out = { ...query };
  for (const name of fields) {
    const raw = Object.hasOwn(query, name) ? query[name] : undefined;
    if ((Array.isArray(raw) ? raw[0] : raw) !== "me") continue;
    if (!user) throw new HttpError(401, "Sign in to list your own rows", name);
    out[name] = user.id;
  }
  return out;
}
