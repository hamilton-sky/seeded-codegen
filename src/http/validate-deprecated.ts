// `deprecated: true` on a field (the first step of dropping it, see docs/migrations.md): the column stays in the database,
// nullable, and the field leaves the API, the forms and the tests. So nothing else in the spec may still use it, and a
// field that has to be filled in (unique, a state, an owner, a record number) cannot be one. One of HOUSE_VALIDATORS
// (src/http/spec.ts). Tolerates any shape; messages are written for the model to read and fix.
import type { ApiSpec, Resource } from "./spec";

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const names = (v: unknown): string[] => list(v).filter((x): x is string => typeof x === "string");

/** Where a resource names a field other than in `fields`: the places a deprecated field may not appear, as path -> names. */
function usesOf(r: Resource): [string, string[]][] {
  const raw = r as unknown as Record<string, unknown>;
  const uses: [string, string[]][] = [];
  const one = (path: string, v: unknown): void => void (typeof v === "string" ? uses.push([path, [v]]) : undefined);
  uses.push(["title", typeof raw.title === "string" ? [raw.title] : names(raw.title)]);
  uses.push(["filters", list(raw.filters).map((f) => (typeof f === "string" ? f : isObject(f) && typeof f.field === "string" ? f.field : ""))]);
  uses.push(["sortable", names(raw.sortable)]);
  if (isObject(raw.sort)) one("sort.field", raw.sort.field);
  if (isObject(raw.search)) uses.push(["search.fields", names(raw.search.fields)]);
  for (const [i, u] of list(raw.unique).entries()) if (isObject(u)) uses.push([`unique[${i}].fields`, names(u.fields)]);
  for (const [i, c] of list(raw.compare).entries()) if (isObject(c)) uses.push([`compare[${i}]`, [c.left, c.right].filter((x): x is string => typeof x === "string")]);
  if (isObject(raw.number)) one("number.field", raw.number.field);
  if (isObject(raw.stateMachine)) one("stateMachine.field", raw.stateMachine.field);
  if (isObject(raw.noOverlap)) uses.push(["noOverlap", [raw.noOverlap.start, raw.noOverlap.end, ...names(raw.noOverlap.per)].filter((x): x is string => typeof x === "string")]);
  for (const [i, m] of list(raw.monotonic).entries()) if (isObject(m)) uses.push([`monotonic[${i}]`, [m.field, m.by, ...names(m.per)].filter((x): x is string => typeof x === "string")]);
  for (const [i, c] of list(raw.capacity).entries()) if (isObject(c)) uses.push([`capacity[${i}]`, [c.sum, c.each].filter((x): x is string => typeof x === "string")]);
  for (const [i, c] of list(raw.counters).entries()) if (isObject(c)) one(`counters[${i}].field`, c.field);
  for (const [i, c] of list(raw.computed).entries())
    if (isObject(c) && typeof c.formula === "string") uses.push([`computed[${i}].formula`, [...c.formula.matchAll(/[A-Za-z_][A-Za-z0-9_]*/g)].map((m) => m[0])]);
  return uses;
}

export function deprecatedErrors(spec: ApiSpec): string[] {
  const errors: string[] = [];
  for (const r of Array.isArray(spec?.resources) ? spec.resources : []) {
    const fields = Array.isArray(r?.fields) ? r.fields : [];
    const gone = fields.filter((f) => isObject(f) && f.deprecated !== undefined);
    for (const f of gone) {
      const at = `${r.name}.${f.name}`;
      if (typeof f.deprecated !== "boolean") {
        errors.push(`${at}: deprecated is true or false.`);
        continue;
      }
      if (f.deprecated !== true) continue;
      if (f.unique) errors.push(`${at}: a deprecated field cannot be unique (new rows never fill it in); take unique off it in an earlier change.`);
      if (r.owner === f.name || r.stateMachine?.field === f.name || r.number?.field === f.name) errors.push(`${at}: a deprecated field cannot be the owner, the state or the record number of ${r.name}; move that to another field first.`);
      if (f.readOnly) errors.push(`${at}: a deprecated field cannot be readOnly (the server would keep writing it).`);
      for (const [where, used] of usesOf(r)) if (used.includes(f.name)) errors.push(`${at}: ${f.name} is deprecated but ${r.name}.${where} still uses it; take it out there first (a deprecated field is gone from the API).`);
    }
  }
  return errors;
}
