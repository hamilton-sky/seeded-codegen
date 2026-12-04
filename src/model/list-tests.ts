// The generated contract tests of a list's query string and of many-to-many links, decided once for both backends: which
// tests a resource gets and what each is called. src/backend/render-tests-lists.ts and python/render-pytest-lists.ts only
// write them in their language, so the TypeScript and the Python app have the same titles.
import type { ApiModel, ModelResource } from "./api-model";
import type { Join } from "./lists";
import type { RangeType } from "./kind-support";

export type ListCase = {
  kind:
    | "search-find"
    | "search-words"
    | "search-escape"
    | "range"
    | "range-bad"
    | "contains"
    | "any"
    | "sort"
    | "sort-bad"
    | "link-create"
    | "link-unknown"
    | "link-patch"
    | "link-put"
    | "link-filter"
    | "link-delete";
  title: string;
  /** The field the case is about; for a search, its first field. */
  field?: string;
  /** For a search, every field it looks in. */
  fields?: string[];
  range?: RangeType;
  values?: string[];
  /** For a sort: whether the field is text (compared without regard to case). */
  text?: boolean;
  join?: Join;
  /** For a link-patch: a field to send unchanged to show the set is left alone. */
  keep?: string;
};

/** Whether a search field's samples are plain text a test may take words from. */
const SEARCH_OK = (r: ModelResource, name: string): boolean => r.allFields.some((f) => f.name === name && f.type === "string");

export function listCases(r: ModelResource, model: ApiModel): ListCase[] {
  const T = r.name;
  const ops = new Set(r.operations);
  const out: ListCase[] = [];
  // A resource whose rows are capped per parent (a capacity rule) cannot have the second row these tests make under the test's
  // one parent: its search, filter and sort tests would be refused with a 409 that is the rule working, so they are left out.
  const capped = (r.capacity?.length ?? 0) > 0;
  if (ops.has("list")) {
    const search = capped ? [] : r.searchFields.filter((n) => SEARCH_OK(r, n));
    if (search.length) {
      out.push(
        { kind: "search-find", title: `${T}: ?q= finds a row by a word of a search field, ignoring case`, field: search[0], fields: search },
        { kind: "search-words", title: `${T}: ?q= with several words needs every one of them`, field: search[0], fields: search },
        { kind: "search-escape", title: `${T}: ?q= takes %, _ and \\ as plain text`, field: search[0], fields: search },
      );
    }
    for (const spec of capped ? [] : r.filterSpecs) {
      const f = r.allFields.find((x) => x.name === spec.field);
      if (!f || spec.link) continue;
      if (spec.match === "range" && spec.range)
        out.push(
          { kind: "range", title: `${T}: ${spec.field}Min and ${spec.field}Max are inclusive, and either may be left out`, field: spec.field, range: spec.range },
          { kind: "range-bad", title: `${T}: a ${spec.field}Min or ${spec.field}Max that is not a ${spec.range === "integer" ? "whole number" : spec.range} is 400 naming it`, field: spec.field, range: spec.range },
        );
      if (spec.match === "contains" && f.type === "string")
        out.push({ kind: "contains", title: `${T}: ${spec.field}Contains finds part of the value, ignoring case, and takes %, _ and \\ as text`, field: spec.field });
      if (spec.match === "any" && f.values && f.values.length >= 2 && !f.unique)
        out.push({ kind: "any", title: `${T}: a repeated ?${spec.field}= matches any of the values`, field: spec.field, values: f.values.slice(0, 2) });
    }
    for (const name of capped ? [] : r.sortFields) {
      const f = r.allFields.find((x) => x.name === name);
      if (!f || f.type === "boolean") continue;
      out.push({ kind: "sort", title: `${T}: ?sort=${name} and ?sort=-${name} order the list`, field: name, text: f.type === "string" && f.format !== "date" && !f.values });
    }
    if (r.sortFields.length) out.push({ kind: "sort-bad", title: `${T}: ?sort= with a field that is not sortable is 400 naming sort` });
  }
  for (const j of r.joins) {
    const target = model.resources.find((x) => x.name === j.target)!;
    const F = j.field;
    out.push(
      { kind: "link-create", title: `${T}: ${F} on create is answered sorted, without duplicates, on every read`, join: j },
      { kind: "link-unknown", title: `${T}: an id in ${F} that is no ${target.name} is 400 naming ${F}, and nothing is stored`, join: j },
    );
    if (ops.has("update")) {
      const keep = r.allFields.find((f) => !f.immutable && !f.isRef && !f.unique && f.type !== "boolean")?.name;
      out.push({ kind: "link-patch", title: `${T}: ${F} on PATCH replaces the whole set, and left out it stays`, join: j, keep });
    }
    if (ops.has("replace")) out.push({ kind: "link-put", title: `${T}: ${F} on PUT replaces the whole set, and left out it empties it`, join: j });
    if (ops.has("list")) out.push({ kind: "link-filter", title: `${T}: ?${F}= lists the rows linked to an id, and /:id/${target.path} the ${target.name} rows of one ${T}`, join: j });
    if (ops.has("get") && (ops.has("delete") || target.operations.includes("delete")))
      out.push({ kind: "link-delete", title: `${T}: deleting a ${target.name} unlinks it, and deleting a ${T} leaves the ${target.name}`, join: j });
  }
  return out;
}
