// Query-string helpers for list routes: paging and exact-match filters. Copied as is into every generated app
// (src/server/list.ts). Every value here comes from the caller's URL.
import { and, eq, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { HttpError } from "./http.ts";

/** The query object Express hands a route (`req.query`): a value is a string, an array or a nested object. */
type Query = Record<string, unknown>;

const own = (query: Query, key: string): unknown => (Object.hasOwn(query, key) ? query[key] : undefined);

/**
 * `?limit=&offset=` as v2 reads them: left out -> `defaultLimit` and 0; otherwise digits only (`^\d+$`), and
 * `limit` at most `maxLimit`. Anything else is a 400.
 */
export function pageParams(query: Query, defaultLimit: number, maxLimit: number): { limit: number; offset: number } {
  const read = (key: string, fallback: number): number => {
    const raw = own(query, key);
    if (raw === undefined) return fallback;
    if (typeof raw !== "string" || !/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw))) throw new HttpError(400, `${key} must be a non-negative integer`);
    return Number(raw);
  };
  const limit = read("limit", defaultLimit);
  if (limit > maxLimit) throw new HttpError(400, `limit must be at most ${maxLimit}`);
  return { limit, offset: read("offset", 0) };
}

export type FilterType = "string" | "number" | "integer" | "boolean";

const INT_MIN = -2147483648;
const INT_MAX = 2147483647;

/**
 * The value `?<field>=<text>` matches, or undefined when the text is not a value of the field's type (then no
 * row matches, as in v2; text holding NUL, which Postgres cannot compare, matches nothing too). Booleans are
 * `true`/`false`; numbers are decimals written the way JSON writes them back (`7.25`, not `7.250`); integers must also fit the column. A repeated key uses its first value.
 */
export function parseFilter(raw: unknown, type: FilterType): string | number | boolean | undefined {
  const text = Array.isArray(raw) ? raw[0] : raw;
  if (typeof text !== "string") return undefined;
  switch (type) {
    case "string":
      return text.includes("\0") ? undefined : text;
    case "boolean":
      return text === "true" ? true : text === "false" ? false : undefined;
    case "number":
    case "integer": {
      const n = Number(text);
      if (text === "" || !Number.isFinite(n) || String(n) !== text) return undefined;
      if (type === "integer" && (!Number.isInteger(n) || n < INT_MIN || n > INT_MAX)) return undefined;
      return n;
    }
  }
}

/**
 * The WHERE condition for a list's filters: one exact match per filter present in the query, `false` when a
 * value does not parse, undefined when no filter is given.
 */
export function filterWhere(query: Query, filters: Record<string, [AnyColumn, FilterType]>): SQL | undefined {
  const conditions: SQL[] = [];
  for (const [name, [column, type]] of Object.entries(filters)) {
    const raw = own(query, name);
    if (raw === undefined) continue;
    const value = parseFilter(raw, type);
    if (value === undefined) return sql`false`;
    conditions.push(eq(column, value));
  }
  return and(...conditions);
}
