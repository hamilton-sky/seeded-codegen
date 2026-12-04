// The match of a list filter and the two readers of a `filters` entry. Kept apart from spec.ts so the validators and the
// model can import them at run time without a cycle (spec.ts imports the validators).

/** How a filter matches: one value (exact), one of several (any), between two bounds (range) or a substring (contains). */
export type FilterMatch = "exact" | "any" | "range" | "contains";
export const FILTER_MATCHES: readonly FilterMatch[] = ["exact", "any", "range", "contains"];

/**
 * House stack only. A list filter and how it matches (`match`, default "exact"). exact: `?f=v`. any: `?f=a&f=b`, a row
 * whose value is one of them (not for booleans). range: `?fMin=` and `?fMax=`, both inclusive, for number, integer, date
 * (and any kind that declares a range). contains: `?fContains=text`, a case-insensitive substring (text fields).
 */
export type Filter = { field: string; match?: FilterMatch };

/** The field a `filters` entry names. */
export const filterName = (entry: string | Filter): string => (typeof entry === "string" ? entry : entry.field);

/** The way a `filters` entry matches. */
export const filterMatch = (entry: string | Filter): FilterMatch => (typeof entry === "string" ? "exact" : (entry.match ?? "exact"));
