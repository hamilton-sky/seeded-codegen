// What a list route offers, one of RESOURCE_VALIDATORS (src/http/spec.ts): the match of each filter, `sortable`,
// `search` and many-to-many `links`. Tolerates any shape (a message, never a crash); messages are written for the model
// to read and fix.
import { isFreeText, isSearchable, RESERVED_PARAMS, rangeTypeOf } from "../model/lists";
import { FILTER_MATCHES } from "./filters";
import type { ApiSpec, Field, Resource } from "./spec";

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const FIELD_NAME = /^[a-z][A-Za-z0-9]*$/;
/** The most fields `search` names, fields `sortable` lists, and links a resource has. */
const MAX_SEARCH = 6;
const MAX_SORTABLE = 10;
const MAX_LINKS = 5;

/** Every name a client may send on this resource: fields, refs, the owner and computed columns, aggregates and links. */
function taken(r: Resource): Set<string> {
  return new Set([
    "id",
    "createdAt",
    ...r.fields.map((f) => f.name),
    ...r.refs.map((x) => x.field),
    ...(typeof r.owner === "string" ? [r.owner] : []),
    ...(r.computed ?? []).map((c) => c.name),
    ...(r.aggregates ?? []).map((a) => a.name),
  ]);
}

function filterErrors(r: Resource, columns: Map<string, Field>, links: Set<string>): string[] {
  const errors: string[] = [];
  const used = taken(r);
  const seen = new Set<string>();
  r.filters.forEach((entry: unknown, i) => {
    const at = `${r.name}.filters[${i}]`;
    if (typeof entry === "string") return void (seen.has(entry) ? errors.push(`${at}: "${entry}" is listed twice.`) : seen.add(entry));
    if (!isObject(entry)) return void errors.push(`${at} must be a field name or { "field": "<name>", "match": "exact" | "any" | "range" | "contains" }.`);
    const extra = Object.keys(entry).filter((k) => k !== "field" && k !== "match");
    if (extra.length) errors.push(`${at}: unknown key ${extra.map((k) => `"${k}"`).join(", ")}; a filter has "field" and "match".`);
    const { field, match = "exact" } = entry;
    if (typeof field !== "string") return void errors.push(`${at}.field must be a field name.`);
    if (typeof match !== "string" || !(FILTER_MATCHES as readonly string[]).includes(match)) return void errors.push(`${at}.match must be one of ${FILTER_MATCHES.join(", ")}; got ${JSON.stringify(match)}.`);
    const key = `${field}:${match}`;
    if (seen.has(key)) errors.push(`${at}: ${field} is filtered with ${match} twice.`);
    seen.add(key);
    if (links.has(field)) {
      if (match !== "exact" && match !== "any") errors.push(`${r.name}: filter "${field}" is a link; it matches rows linked to an id, so use exact or any.`);
      return;
    }
    const f = columns.get(field);
    if (!f) return; // validateApiSpec says the field is unknown
    if (match === "any" && f.type === "boolean") errors.push(`${r.name}: filter "${field}" with match "any" cannot be a boolean; a boolean has two values, use the exact filter.`);
    if (match === "range" && rangeTypeOf(f) === undefined) errors.push(`${r.name}: filter "${field}" with match "range" needs a number, integer, percent, money, date or date-and-time field; ${field} is ${f.format ?? f.type}.`);
    if (match === "contains" && !isFreeText(f)) errors.push(`${r.name}: filter "${field}" with match "contains" needs a text field (not a ref, a date or a field with values); use exact or any for ${field}.`);
    const params = match === "range" ? [`${field}Min`, `${field}Max`] : match === "contains" ? [`${field}Contains`] : [];
    for (const p of params) if (used.has(p) || RESERVED_PARAMS.includes(p)) errors.push(`${r.name}: filter "${field}" would read ?${p}=, which is also a field or a reserved parameter; rename the field ${p}.`);
  });
  for (const name of r.filters.map((e: unknown) => (typeof e === "string" ? e : isObject(e) ? e.field : undefined)))
    if (typeof name === "string" && RESERVED_PARAMS.includes(name)) errors.push(`${r.name}: a filter on "${name}" would read ?${name}=, which list uses for ${name === "q" ? "search" : name === "sort" ? "sorting" : "paging"}; rename the field.`);
  return errors;
}

/** The `sortable`, `search` and `links` of every resource, and the filters' match against each field's kind. */
export function listErrors(r: Resource, spec: ApiSpec): string[] {
  const errors: string[] = [];
  const raw = r as unknown as { sortable?: unknown; search?: unknown; links?: unknown };
  const columns = new Map<string, Field>(r.fields.map((f) => [f.name, f]));
  for (const ref of r.refs) columns.set(ref.field, { name: ref.field, type: "string" });
  const linkFields = new Set(Array.isArray(raw.links) ? (raw.links as unknown[]).flatMap((l) => (isObject(l) && typeof l.field === "string" ? [l.field] : [])) : []);
  errors.push(...filterErrors(r, columns, linkFields));
  const listed = r.operations.includes("list");

  if (raw.sortable !== undefined) {
    const names = Array.isArray(raw.sortable) ? (raw.sortable as unknown[]) : undefined;
    if (!names || names.length === 0) errors.push(`${r.name}.sortable must be an array of 1 to ${MAX_SORTABLE} field names.`);
    else {
      if (!listed) errors.push(`${r.name}: sortable needs the "list" operation.`);
      if (names.length > MAX_SORTABLE) errors.push(`${r.name}.sortable names ${names.length} fields; at most ${MAX_SORTABLE}.`);
      const sortColumns = new Set([...columns.keys(), "createdAt", ...(r.computed ?? []).map((c) => c.name)]);
      const seen = new Set<unknown>();
      for (const n of names) {
        if (typeof n !== "string" || !sortColumns.has(n)) errors.push(`${r.name}.sortable names ${JSON.stringify(n)}, which is not a field of ${r.name}. Fields: ${[...sortColumns].join(", ")}.`);
        else if (seen.has(n)) errors.push(`${r.name}.sortable lists "${n}" twice.`);
        seen.add(n);
      }
    }
  }

  if (raw.search !== undefined) {
    const fields = isObject(raw.search) && Array.isArray(raw.search.fields) ? (raw.search.fields as unknown[]) : undefined;
    if (!fields || fields.length === 0) errors.push(`${r.name}.search must be { "fields": [1 to ${MAX_SEARCH} text field names] }.`);
    else {
      if (!listed) errors.push(`${r.name}: search needs the "list" operation.`);
      if (fields.length > MAX_SEARCH) errors.push(`${r.name}.search names ${fields.length} fields; at most ${MAX_SEARCH}.`);
      const seen = new Set<unknown>();
      for (const n of fields) {
        const f = typeof n === "string" ? r.fields.find((x) => x.name === n) : undefined;
        if (!f) errors.push(`${r.name}.search names ${JSON.stringify(n)}, which is not a field of ${r.name}. Search reads this resource's own text fields.`);
        else if (!isSearchable(f)) errors.push(`${r.name}.search: ${f.name} must be a text field (not a number, a boolean or a date).`);
        if (seen.has(n)) errors.push(`${r.name}.search lists "${String(n)}" twice.`);
        seen.add(n);
      }
    }
  }

  if (raw.links !== undefined) {
    if (!Array.isArray(raw.links)) return [...errors, `${r.name}.links must be an array of { "resource": "<name>", "field": "<ids field>" }.`];
    if (raw.links.length > MAX_LINKS) errors.push(`${r.name}.links has ${raw.links.length} entries; at most ${MAX_LINKS}.`);
    const used = taken(r);
    const targets = new Set<unknown>();
    const tables = new Set((spec.resources ?? []).map((x) => x.path.replace(/-/g, "_")));
    raw.links.forEach((link: unknown, i) => {
      const at = `${r.name}.links[${i}]`;
      if (!isObject(link)) return void errors.push(`${at} must be { "resource": "<name>", "field": "<ids field>", "label"?: "<words>" }.`);
      const extra = Object.keys(link).filter((k) => k !== "resource" && k !== "field" && k !== "label");
      if (extra.length) errors.push(`${at}: unknown key ${extra.map((k) => `"${k}"`).join(", ")}; a link has "resource", "field" and "label".`);
      const { resource, field, label } = link;
      const other = typeof resource === "string" ? spec.resources.find((x) => x.name === resource) : undefined;
      if (!other) errors.push(`${at}.resource ${JSON.stringify(resource)} is not a resource. Known: ${spec.resources.map((x) => x.name).join(", ")}.`);
      else {
        if (other.name === r.name) errors.push(`${at}: ${r.name} cannot link to itself; use a child resource with two refs.`);
        if (targets.has(other.name)) errors.push(`${at}: ${r.name} already links to ${other.name}; a second link to the same resource is not supported.`);
        targets.add(other.name);
        if (other.permissions?.read !== undefined) errors.push(`${at}: ${other.name} has a read rule; a link to it would list its rows around the rule. Link to a resource that anyone may read.`);
        const table = `${r.path.replace(/-/g, "_")}_${other.path.replace(/-/g, "_")}`;
        if (tables.has(table)) errors.push(`${at}: the join table ${table} would take the name of a resource's table; rename a resource's path.`);
      }
      if (typeof field !== "string" || !FIELD_NAME.test(field)) errors.push(`${at}.field must be a name like "tagIds" (^[a-z][A-Za-z0-9]*$).`);
      else {
        if (used.has(field)) errors.push(`${at}.field "${field}" is already a field, ref, owner, computed or aggregate name of ${r.name}.`);
        used.add(field);
      }
      if (label !== undefined && (typeof label !== "string" || label.trim() === "" || label.length > 60)) errors.push(`${at}.label must be a non-blank text of at most 60 characters.`);
    });
  }
  return errors;
}
