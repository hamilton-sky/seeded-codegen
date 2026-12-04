// What a list route offers, worked out from the spec in one place: its filters and how each matches, its search
// fields, the fields it sorts by, and the join tables of its many-to-many links. The validators (src/http/validate-lists.ts)
// and every renderer read it, so the two backends, the UI and the book agree. Range filters are kind-driven: a field can
// be one when its kind declares `range` (src/model/kind-support.ts), so a new kind needs no edit here.
import { type FilterMatch, filterMatch, filterName } from "../http/filters";
import type { Field, Resource } from "../http/spec";
import { type IdKind, idKindOf, snake, tableNameOf } from "../shared/naming";
import { kindOf } from "./field-kinds";
import type { ModelField } from "./api-model";
import type { RangeType } from "./kind-support";

/** The query parameters list reserves: a field may not make a filter whose parameter is one of these. */
export const RESERVED_PARAMS: readonly string[] = ["q", "sort", "limit", "offset"];
/** The most words `?q=` reads: the rest are ignored. */
export const MAX_SEARCH_WORDS = 8;
/** The most ids a link field takes in one request. */
export const MAX_LINK_IDS = 200;

/** The range parser of a field's kind, or undefined when its kind has no order to filter by. */
export const rangeTypeOf = (f: Field): RangeType | undefined => kindOf(f as ModelField).range;

/** Whether a field holds free text: a string that is not a date and has no fixed values (what contains and search read). */
export const isFreeText = (f: Field): boolean => f.type === "string" && f.format !== "date" && f.values === undefined;

/** Whether a string field may be searched: free text, an email or a field with values (not a date). */
export const isSearchable = (f: Field): boolean => f.type === "string" && f.format !== "date";

export type ListFilter = {
  field: string;
  match: FilterMatch;
  /** For a range filter, how its bounds are read (the field's kind says). */
  range?: RangeType;
  /** The query parameters the filter reads, in order: [field], [fieldMin, fieldMax] or [fieldContains]. */
  params: string[];
  /** The field is a many-to-many link (`tagIds`): the filter keeps rows linked to the id. */
  link?: boolean;
};

/** Every filter of a resource with its match and parameters (entries naming no field are dropped; the validators report them). */
export function listFilters(r: Resource, columns: Field[]): ListFilter[] {
  const out: ListFilter[] = [];
  const links = new Set((r.links ?? []).map((l) => l.field));
  for (const entry of r.filters) {
    const field = filterName(entry);
    const match = filterMatch(entry);
    const f = columns.find((c) => c.name === field);
    if (!f) continue;
    out.push({
      field,
      match,
      ...(match === "range" ? { range: rangeTypeOf(f) } : {}),
      ...(links.has(field) ? { link: true } : {}),
      params: match === "range" ? [`${field}Min`, `${field}Max`] : match === "contains" ? [`${field}Contains`] : [field],
    });
  }
  return out;
}

/** The fields `?q=` searches: the spec's `search.fields`, else the title fields that are text. */
export function searchFieldsOf(r: Resource, titleFields: string[]): string[] {
  const named = r.search?.fields ?? titleFields;
  const byName = new Map(r.fields.map((f) => [f.name, f]));
  return named.filter((n) => {
    const f = byName.get(n);
    return f !== undefined && isSearchable(f);
  });
}

/** The fields `?sort=` accepts: `sortable`, in the spec's order. */
export const sortableOf = (r: Resource): string[] => [...(r.sortable ?? [])];

export type Join = {
  /** The array field, `tagIds`. */
  field: string;
  /** The other resource's name, `Tag`. */
  target: string;
  /** What people call the set: the link's label, else the other resource's path in words (`tags`). */
  label: string;
  /** The join table's SQL name, `posts_tags`. */
  table: string;
  /** Its column for this resource's id, `post_id`, and the other's, `tag_id`. */
  ownColumn: string;
  otherColumn: string;
  /** The same columns as the TypeScript table's properties, `postId` and `tagId`. */
  ownProp: string;
  otherProp: string;
  /** How the two ids are stored (`Resource.id`): the join table's columns have the same types. */
  ownIdKind: IdKind;
  otherIdKind: IdKind;
};

const camel = (column: string): string => column.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());

/** The join table of `a` linked to `b`: `<a path>_<b path>`, with `<snake name>_id` columns. */
export function joinOf(a: Pick<Resource, "name" | "path" | "table" | "id">, b: Pick<Resource, "name" | "path" | "table" | "id">, field: string, label?: string): Join {
  return {
    field,
    target: b.name,
    label: label ?? b.path.replace(/-/g, " "),
    table: `${tableNameOf(a)}_${tableNameOf(b)}`,
    ownColumn: `${snake(a.name)}_id`,
    otherColumn: `${snake(b.name)}_id`,
    ownProp: camel(`${snake(a.name)}_id`),
    otherProp: camel(`${snake(b.name)}_id`),
    ownIdKind: idKindOf(a),
    otherIdKind: idKindOf(b),
  };
}
