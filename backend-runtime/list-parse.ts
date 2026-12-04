// What a list's query string says, read without a database: the bounds of a range filter, the words of a search, the
// pattern a word becomes, the order `?sort=` names, the ids of a link. Pure, so node --test can run it (src/backend/
// list-runtime.test.ts). Copied as is into every generated app (src/server/list-parse.ts); list.ts turns what it reads
// into SQL. Every value here comes from the caller's URL.
import { HttpError } from "./http.ts";

/** The query object Express hands a route (`req.query`): a value is a string, an array or a nested object. */
export type Query = Record<string, unknown>;

/** How a range filter's bounds are read: the kind of the field says (src/model/kind-support.ts RangeType). */
export type RangeType = "number" | "integer" | "date" | "datetime" | "instant" | "money";

/** The most words `?q=` reads; the rest are ignored. */
export const MAX_SEARCH_WORDS = 8;
/** The most ids a link field takes in one request. */
export const MAX_LINK_IDS = 200;

const INT_MIN = -2147483648;
const INT_MAX = 2147483647;
const NUMBER = /^-?\d+(\.\d+)?([eE][+-]?\d+)?$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const AMOUNT = /^-?(\d+)(\.(\d+))?$/;
const DATETIME = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/;

/** The value of `key` the caller sent, or undefined: only the query's own keys count (never `constructor`). */
export const own = (query: Query, key: string): unknown => (Object.hasOwn(query, key) ? query[key] : undefined);

/** Whether `text` is a calendar date written YYYY-MM-DD (2031-02-30 is not one). */
const isDate = (text: string): boolean => DATE.test(text) && new Date(Date.parse(text) || 0).toISOString().slice(0, 10) === text;

/**
 * The bound `?<param>=<text>` names: undefined when the parameter is absent or empty, else a number (for number and
 * integer) or the text itself (date and datetime, which compare as text), as the field's type reads it; any other value
 * is a 400 that names the parameter. A repeated key, or an object, is a 400 too.
 */
export function parseBound(query: Query, param: string, type: RangeType, scale = 2): string | number | undefined {
  const raw = own(query, param);
  if (raw === undefined || raw === "") return undefined;
  if (typeof raw !== "string") throw new HttpError(400, `${param} must be given once`, param);
  switch (type) {
    case "number":
    case "integer": {
      const n = Number(raw);
      if (!NUMBER.test(raw) || !Number.isFinite(n)) throw new HttpError(400, `${param} must be a number`, param);
      if (type === "integer" && (!Number.isInteger(n) || n < INT_MIN || n > INT_MAX)) throw new HttpError(400, `${param} must be a whole number`, param);
      return n;
    }
    case "date":
      if (!isDate(raw)) throw new HttpError(400, `${param} must be a date written YYYY-MM-DD`, param);
      return raw;
    case "instant": {
      // An instant is stored in UTC to the millisecond: the bound is written the same way, so text and time order agree.
      const time = INSTANT.test(raw) && isDate(raw.slice(0, 10)) ? Date.parse(raw.replace(" ", "T")) : Number.NaN;
      if (Number.isNaN(time)) throw new HttpError(400, `${param} must be a date and time with a zone, written like 2031-01-31T09:30:00Z`, param);
      return new Date(time).toISOString();
    }
    case "money": {
      // An amount is a decimal text at the currency's decimals, small enough to be whole minor units a bigint column holds.
      const m = AMOUNT.exec(raw);
      if (!m || m[1]!.length > 15 - scale) throw new HttpError(400, `${param} must be an amount`, param);
      if ((m[3]?.length ?? 0) > scale) throw new HttpError(400, `${param} must have at most ${scale} decimals`, param);
      return raw;
    }
    case "datetime":
      if (!DATETIME.test(raw) || !isDate(raw.slice(0, 10))) throw new HttpError(400, `${param} must be a date and time written like 2031-01-31T09:30:00Z`, param);
      return raw;
  }
}

/** `%word%` for LIKE and ILIKE, with `\`, `%` and `_` escaped, so a word is always a plain substring. */
export const likePattern = (word: string): string => `%${word.replace(/[\\%_]/g, "\\$&")}%`;

/**
 * The words of `?q=`: split on whitespace, at most MAX_SEARCH_WORDS; none when `q` is absent or blank. A word holding
 * NUL cannot be compared (Postgres text cannot hold it), so it makes the search match nothing: null.
 */
export function searchWords(query: Query): string[] | null {
  const raw = own(query, "q");
  const text = Array.isArray(raw) ? raw[0] : raw;
  if (typeof text !== "string") return [];
  if (text.includes("\0")) return null;
  return text.split(/\s+/).filter((w) => w !== "").slice(0, MAX_SEARCH_WORDS);
}

/** The `?<param>=` values the caller sent, as strings; null when one is not a string (an object, `a[b]=c`). */
export function textValues(query: Query, param: string): string[] | null {
  const raw = own(query, param);
  if (raw === undefined) return [];
  const all = Array.isArray(raw) ? raw : [raw];
  return all.every((v) => typeof v === "string") ? (all as string[]) : null;
}

/** What `?sort=` names: the field and whether it runs downward, or undefined when the caller sent none; a field not in `allowed` is a 400. */
export function parseSort(query: Query, allowed: readonly string[]): { field: string; desc: boolean } | undefined {
  const raw = own(query, "sort");
  if (raw === undefined || raw === "") return undefined;
  const text = Array.isArray(raw) ? raw[0] : raw;
  const field = typeof text === "string" && text.startsWith("-") ? text.slice(1) : text;
  if (typeof field !== "string" || !allowed.includes(field))
    throw new HttpError(400, `sort must be one of ${allowed.join(", ")}, with a - in front for the other way round`, "sort");
  return { field, desc: (text as string).startsWith("-") };
}

/**
 * The ids a link field of a body holds, deduplicated in order: undefined when the field is left out, else an array of
 * strings (at most MAX_LINK_IDS). Anything else is a 400 naming the field.
 */
export function linkIds(body: unknown, field: string): string[] | undefined {
  const value = typeof body === "object" && body !== null && Object.hasOwn(body, field) ? (body as Record<string, unknown>)[field] : undefined;
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || value.some((v) => typeof v !== "string")) throw new HttpError(400, `${field} must be an array of ids`, field);
  if (value.length > MAX_LINK_IDS) throw new HttpError(400, `${field} can hold at most ${MAX_LINK_IDS} ids`, field);
  return [...new Set(value as string[])];
}
