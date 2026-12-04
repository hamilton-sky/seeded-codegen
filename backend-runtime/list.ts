// Query-string helpers for list routes: paging and exact-match filters. Copied as is into every generated app
// (src/server/list.ts). Every value here comes from the caller's URL.
import { and, eq, gte, ilike, inArray, lte, or, sql, type AnyColumn, type SQL, type Table } from "drizzle-orm";
import { HttpError } from "./http.ts";
import { likePattern, own, parseBound, parseSort, searchWords, textValues, type Query, type RangeType } from "./list-parse.ts";

// What a router reads from a body: the ids of a link field (list-parse.ts).
export { linkIds } from "./list-parse.ts";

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

/**
 * The WHERE condition of a list's range filters: for each `<field>Min=` present, the column is at least it, and for each
 * `<field>Max=` at most it (both inclusive; a field left alone adds nothing). A bound that is not a value of the field's
 * type is a 400 naming the parameter.
 */
export function rangeWhere(query: Query, ranges: Record<string, [AnyColumn, RangeType, number?]>): SQL | undefined {
  const conditions: SQL[] = [];
  for (const [name, [column, type, scale]] of Object.entries(ranges)) {
    const min = parseBound(query, `${name}Min`, type, scale);
    const max = parseBound(query, `${name}Max`, type, scale);
    if (min !== undefined) conditions.push(gte(column, min));
    if (max !== undefined) conditions.push(lte(column, max));
  }
  return and(...conditions);
}

/**
 * The WHERE condition of a list's any-of filters: `?<field>=a&<field>=b` matches a row whose value is one of them. A
 * value that does not parse as the field's type is left out; when none is left, no row matches.
 */
export function anyWhere(query: Query, filters: Record<string, [AnyColumn, FilterType]>): SQL | undefined {
  const conditions: SQL[] = [];
  for (const [name, [column, type]] of Object.entries(filters)) {
    const given = textValues(query, name);
    if (given === null) return sql`false`;
    if (given.length === 0) continue;
    const values = given.map((v) => parseFilter(v, type)).filter((v): v is string | number | boolean => v !== undefined);
    conditions.push(values.length ? inArray(column, values) : sql`false`);
  }
  return and(...conditions);
}

/** The WHERE condition of a list's contains filters: `?<field>Contains=text` is a case-insensitive substring of the column. */
export function containsWhere(query: Query, filters: Record<string, AnyColumn>): SQL | undefined {
  const conditions: SQL[] = [];
  for (const [name, column] of Object.entries(filters)) {
    const given = textValues(query, `${name}Contains`);
    if (given === null) return sql`false`;
    const text = given[0];
    if (text === undefined || text === "") continue;
    conditions.push(text.includes("\0") ? sql`false` : ilike(column, likePattern(text)));
  }
  return and(...conditions);
}

/**
 * The WHERE condition of `?q=`: every word is a case-insensitive substring of at least one of `columns` (ILIKE, with %,
 * _ and \ in the word escaped). No `q`, or a blank one, adds nothing.
 */
export function searchWhere(query: Query, columns: AnyColumn[]): SQL | undefined {
  const words = searchWords(query);
  if (words === null) return sql`false`;
  if (words.length === 0 || columns.length === 0) return undefined;
  return and(...words.map((w) => or(...columns.map((c) => ilike(c, likePattern(w))))));
}

/**
 * The order `?sort=<field>` or `?sort=-<field>` asks for, as ORDER BY terms to put before the default ones (empty when
 * none is asked for): nulls last either way; text sorts case-insensitively. A field not in `sortable` is a 400.
 */
export function sortOrder(query: Query, sortable: Record<string, [AnyColumn, boolean]>): SQL[] {
  const asked = parseSort(query, Object.keys(sortable));
  if (!asked) return [];
  const [column, text] = sortable[asked.field]!;
  const key = text ? sql`lower(${column})` : sql`${column}`;
  return [asked.desc ? sql`${key} desc nulls last` : sql`${key} asc nulls last`];
}

/** One link: the join table, its two columns and the id column of the table being listed. */
export type LinkColumns = { table: Table; own: AnyColumn; other: AnyColumn; id: AnyColumn };

/**
 * The WHERE condition of a list's link filters: `?tagIds=<id>` (repeat it for any of several) keeps the rows linked to
 * that row, by an EXISTS over the join table.
 */
export function linkWhere(query: Query, links: Record<string, LinkColumns>): SQL | undefined {
  const conditions: SQL[] = [];
  for (const [name, { table, own: ownColumn, other, id }] of Object.entries(links)) {
    const given = textValues(query, name);
    if (given === null) return sql`false`;
    if (given.length === 0) continue;
    if (given.some((v) => v.includes("\0"))) return sql`false`;
    conditions.push(sql`exists (select 1 from ${table} where ${ownColumn} = ${id} and ${inArray(other, given)})`);
  }
  return and(...conditions);
}
