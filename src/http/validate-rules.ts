// The house stack's data rules: `unique` (several fields together, with a condition, without case), `noOverlap`, `number`
// (record numbers), `archive`, `capacity`, `monotonic` on a resource, and `ignoreCase` and `user` on a field. One of
// HOUSE_VALIDATORS (src/http/spec.ts). Tolerates any shape (a message, never a crash); messages are written for the model
// to read and fix.
import { parsePattern } from "../model/rules";
import { whereErrors } from "./business";
import type { ApiSpec, Field, Resource } from "./spec";

const NAME = /^[a-z][a-z0-9_]*$/;
const MAX_RULES = 10;
export const UNIQUE_KEYS = ["fields", "where", "ignoreCase", "name", "message"];
export const OVERLAP_KEYS = ["start", "end", "per", "where", "message"];
export const NUMBER_KEYS = ["field", "pattern", "resetYearly"];
export const CAPACITY_KEYS = ["per", "sum", "each", "max", "where", "message"];
export const MONOTONIC_KEYS = ["field", "per", "by", "strict", "message"];

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isNumberType = (f: { type: string } | undefined): boolean => f?.type === "number" || f?.type === "integer";

/** Whether a value holds the string "today" anywhere: a condition on it is not the same on two days, so no index can hold it. */
const mentionsToday = (v: unknown): boolean => (typeof v === "string" ? v === "today" : isObject(v) ? Object.values(v).some(mentionsToday) : Array.isArray(v) ? v.some(mentionsToday) : false);

/** What kind of value a column holds, for comparing two of them: a number, a date (YYYY-MM-DD), a date and time, or text. */
export function orderKind(f: { type: string; format?: string; values?: unknown } | undefined): "number" | "date" | "datetime" | undefined {
  if (!f || f.values !== undefined) return undefined;
  if (f.type === "number" || f.type === "integer") return "number";
  if (f.type === "string" && f.format === "date") return "date";
  if (f.type === "string" && f.format === "datetime") return "datetime";
  if (f.type === "datetime") return "datetime";
  return undefined;
}

/** Money and percent have their own kinds, which the rules that order values do not read: a clearer message than "must be a number". */
const unreadKind = (f: { type: string }): boolean => f.type === "money" || f.type === "percent";

type Column = Field & { ref?: string; server?: boolean };

/** Every column a rule may name, by name: client and server-set fields, refs, the owner, computed fields. */
function columns(r: Resource): Map<string, Column> {
  const out = new Map<string, Column>();
  const stateField = isObject(r.stateMachine) ? r.stateMachine.field : undefined;
  for (const f of Array.isArray(r.fields) ? r.fields : []) if (isObject(f) && typeof f.name === "string") out.set(f.name, { ...f, server: f.readOnly === true || f.name === stateField || f.name === (r.number as { field?: unknown } | undefined)?.field });
  for (const ref of Array.isArray(r.refs) ? r.refs : []) if (isObject(ref) && typeof ref.field === "string") out.set(ref.field, { name: ref.field, type: "string", ref: String(ref.resource) });
  if (typeof r.owner === "string") out.set(r.owner, { name: r.owner, type: "string", server: true });
  for (const c of Array.isArray(r.computed) ? r.computed : []) if (isObject(c) && typeof c.name === "string") out.set(c.name, { name: c.name, type: c.type as Field["type"], server: true });
  return out;
}

/** `fields` of a rule: names of columns the client sends (or refs), up to `max`, each once; with the messages about them. */
function fieldList(at: string, value: unknown, cols: Map<string, Column>, r: Resource, max: number, what: string): { fields: Column[]; errors: string[] } {
  const errors: string[] = [];
  const fields: Column[] = [];
  if (!Array.isArray(value) || value.length === 0 || value.length > max) return { fields, errors: [`${at} must be an array of 1 to ${max} field names of ${r.name}.`] };
  const seen = new Set<unknown>();
  for (const name of value) {
    const f = typeof name === "string" ? cols.get(name) : undefined;
    if (!f) errors.push(`${at}: ${JSON.stringify(name)} is not a field of ${r.name}. Fields: ${[...cols.keys()].join(", ")}.`);
    else if (f.server) errors.push(`${at}: ${f.name} is set by the server, so ${what} cannot be about it; use fields a client sends.`);
    else if (seen.has(name)) errors.push(`${at}: "${f.name}" is listed twice.`);
    else fields.push(f);
    seen.add(name);
  }
  return { fields, errors };
}

function unknownKeys(at: string, o: Record<string, unknown>, keys: string[]): string[] {
  const extra = Object.keys(o).filter((k) => !keys.includes(k));
  return extra.length ? [`${at}: unknown ${extra.length > 1 ? "keys" : "key"} ${extra.join(", ")}; it has ${keys.join(", ")}.`] : [];
}

const messageError = (at: string, message: unknown): string[] =>
  message !== undefined && (typeof message !== "string" || !message.trim() || message.length > 200) ? [`${at}: message must be 1 to 200 characters of text.`] : [];

/** `unique`: groups of fields that are unique together. */
function uniqueErrors(r: Resource, cols: Map<string, Column>): string[] {
  const raw = (r as unknown as { unique?: unknown }).unique;
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return [`${r.name}.unique must be an array of field lists or { fields, where?, ignoreCase?, name?, message? } rules.`];
  const out: string[] = [];
  if (raw.length > MAX_RULES) out.push(`${r.name}.unique has ${raw.length} rules; at most ${MAX_RULES}.`);
  const names = new Set<string>();
  raw.forEach((entry: unknown, i: number) => {
    const at = `${r.name}.unique[${i}]`;
    const rule = Array.isArray(entry) ? { fields: entry } : entry;
    if (!isObject(rule)) return void out.push(`${at} must be an array of field names or an object { fields, where?, ignoreCase?, name?, message? }.`);
    out.push(...unknownKeys(at, rule, UNIQUE_KEYS), ...messageError(at, rule.message));
    const listed = fieldList(`${at}${Array.isArray(entry) ? "" : ".fields"}`, rule.fields, cols, r, 4, "a unique rule");
    const fields = listed.fields;
    out.push(...listed.errors);
    const plain = !Array.isArray(entry) && (rule.where !== undefined || rule.ignoreCase !== undefined);
    if (fields.length === 1 && !plain && Array.isArray(rule.fields) && rule.fields.length === 1) out.push(`${at}: one field is unique with "unique": true on the field; use this for two or more, or add where or ignoreCase.`);
    if (rule.ignoreCase !== undefined && typeof rule.ignoreCase !== "boolean") out.push(`${at}.ignoreCase must be true or false.`);
    if (rule.ignoreCase === true && fields.length && !fields.some((f) => f.type === "string" && f.values === undefined && f.format !== "date" && f.ref === undefined))
      out.push(`${at}.ignoreCase: none of ${fields.map((f) => f.name).join(", ")} is a text field, so there is no case to ignore.`);
    if (rule.where !== undefined) {
      out.push(...whereErrors(`${at}`, rule.where, r));
      if (mentionsToday(rule.where)) out.push(`${at}: where cannot use "today": a database index needs a condition that is the same on every day.`);
    }
    if (rule.name !== undefined) {
      if (typeof rule.name !== "string" || !NAME.test(rule.name) || rule.name.length > 60) out.push(`${at}.name must match ${NAME.source} (at most 60 characters); got ${JSON.stringify(rule.name)}.`);
      else if (names.has(rule.name)) out.push(`${at}.name: "${rule.name}" is used twice.`);
      else names.add(rule.name);
    }
  });
  return out;
}

/** `noOverlap`: intervals per scope that may not overlap. */
function overlapErrors(r: Resource, cols: Map<string, Column>): string[] {
  const raw = (r as unknown as { noOverlap?: unknown }).noOverlap;
  if (raw === undefined) return [];
  const list = Array.isArray(raw) ? raw : [raw];
  const out: string[] = [];
  if (list.length > 4) out.push(`${r.name}.noOverlap has ${list.length} rules; at most 4.`);
  list.forEach((rule: unknown, i: number) => {
    const at = Array.isArray(raw) ? `${r.name}.noOverlap[${i}]` : `${r.name}.noOverlap`;
    if (!isObject(rule)) return void out.push(`${at} must be an object { start, end, per?, where?, message? }.`);
    out.push(...unknownKeys(at, rule, OVERLAP_KEYS), ...messageError(at, rule.message));
    const side: (Column | undefined)[] = [];
    for (const key of ["start", "end"] as const) {
      const f = typeof rule[key] === "string" ? cols.get(rule[key] as string) : undefined;
      if (!f) out.push(`${at}.${key} must name a field of ${r.name}; got ${JSON.stringify(rule[key])}. Fields: ${[...cols.keys()].join(", ")}.`);
      else if (f.server) out.push(`${at}.${key}: ${f.name} is set by the server, so a client cannot choose the interval; use fields a client sends.`);
      else if (f.optional) out.push(`${at}.${key}: ${f.name} is optional, so a row may have no interval; make it required.`);
      else if (unreadKind(f)) out.push(`${at}.${key}: ${f.name} is a ${f.type} field, which these rules do not read; an interval is between two numbers, dates or datetimes.`);
      else if (!orderKind(f)) out.push(`${at}.${key}: ${f.name} must be a number, an integer, a date or a datetime field; an interval is between two of them.`);
      side.push(f && !f.server && !f.optional && orderKind(f) ? f : undefined);
    }
    const [s, e] = side;
    if (s && e && rule.start === rule.end) out.push(`${at}: start and end are both "${String(rule.start)}"; they are two fields.`);
    else if (s && e && orderKind(s) !== orderKind(e)) out.push(`${at}: ${s.name} (${orderKind(s)}) and ${e.name} (${orderKind(e)}) must be the same kind of value.`);
    if (rule.per !== undefined) {
      const listed = fieldList(`${at}.per`, rule.per, cols, r, 3, "an overlap scope");
      const per = listed.fields;
      out.push(...listed.errors);
      for (const f of per) if (f.name === rule.start || f.name === rule.end) out.push(`${at}.per: "${f.name}" is the interval itself.`);
      for (const f of per) if (f.type === "number" || f.type === "boolean") out.push(`${at}.per: ${f.name} is a ${f.type}; a scope is a ref, a text or a value from a list.`);
    }
    if (rule.where !== undefined) out.push(...whereErrors(at, rule.where, r));
  });
  return out;
}

/** `number`: the server writes a record number into a text field. */
function numberErrors(r: Resource, cols: Map<string, Column>): string[] {
  const raw = (r as unknown as { number?: unknown }).number;
  if (raw === undefined) return [];
  const at = `${r.name}.number`;
  if (!isObject(raw)) return [`${at} must be an object { field, pattern, resetYearly? }.`];
  const out = unknownKeys(at, raw, NUMBER_KEYS);
  const f = typeof raw.field === "string" ? cols.get(raw.field) : undefined;
  if (!f || f.ref !== undefined) out.push(`${at}.field must name a text field of ${r.name}; got ${JSON.stringify(raw.field)}. Fields: ${[...cols.keys()].join(", ")}.`);
  else {
    const f0 = f as Column & { unique?: boolean; default?: unknown };
    if (f.type !== "string" || f.values !== undefined || f.format !== undefined) out.push(`${at}.field: ${f.name} must be a plain text field (no format, no values).`);
    for (const key of ["unique", "optional", "default", "readOnly", "immutable", "minLength", "maxLength"] as const)
      if ((f0 as Record<string, unknown>)[key] !== undefined) out.push(`${at}.field: ${f.name} has ${key}; remove it: the server sets the number and keeps it unique.`);
  }
  if (typeof raw.pattern !== "string") out.push(`${at}.pattern must be text like "CT-{YYYY}-{NNNN}".`);
  else {
    const parts = parsePattern(raw.pattern);
    if (typeof parts === "string") out.push(`${at}.pattern: ${parts}.`);
    else if (raw.pattern.length > 40) out.push(`${at}.pattern is ${raw.pattern.length} characters; at most 40.`);
    else if (raw.resetYearly === true && !parts.some((p) => "year" in p)) out.push(`${at}.resetYearly: the pattern has no year ({YYYY} or {YY}), so the numbers of two years would be the same text; add the year.`);
  }
  if (raw.resetYearly !== undefined && typeof raw.resetYearly !== "boolean") out.push(`${at}.resetYearly must be true or false.`);
  return out;
}

/** `capacity`: counts, sums and values bounded by a number or the parent's field. */
function capacityErrors(r: Resource, cols: Map<string, Column>, spec: ApiSpec): string[] {
  const raw = (r as unknown as { capacity?: unknown }).capacity;
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return [`${r.name}.capacity must be an array of { per, max, sum? or each?, where?, message? } rules.`];
  const out: string[] = [];
  if (raw.length > 6) out.push(`${r.name}.capacity has ${raw.length} rules; at most 6.`);
  raw.forEach((rule: unknown, i: number) => {
    const at = `${r.name}.capacity[${i}]`;
    if (!isObject(rule)) return void out.push(`${at} must be an object { per, max, sum? or each?, where?, message? }.`);
    out.push(...unknownKeys(at, rule, CAPACITY_KEYS), ...messageError(at, rule.message));
    const per = typeof rule.per === "string" ? cols.get(rule.per) : undefined;
    if (!per) out.push(`${at}.per must name a field of ${r.name} (the parent's ref, or any field the rows are grouped by); got ${JSON.stringify(rule.per)}. Fields: ${[...cols.keys()].join(", ")}.`);
    else if (per.type === "number" || per.type === "boolean" || per.format === "date") out.push(`${at}.per: ${per.name} is a ${per.format ?? per.type}; group by a ref, a text or a value from a list.`);
    if (rule.sum !== undefined && rule.each !== undefined) out.push(`${at}: use sum or each, not both. Leave both out to count rows.`);
    for (const key of ["sum", "each"] as const) {
      if (rule[key] === undefined) continue;
      const f = typeof rule[key] === "string" ? cols.get(rule[key] as string) : undefined;
      if (!f) out.push(`${at}.${key} must name a number field of ${r.name}; got ${JSON.stringify(rule[key])}.`);
      else if (!isNumberType(f)) out.push(`${at}.${key}: ${f.name} is a ${f.type}; ${key} needs a number or integer field.`);
      else if (key === "each" && f.server) out.push(`${at}.each: ${f.name} is set by the server; use a field a client sends.`);
    }
    const max = rule.max;
    if (typeof max === "number") {
      if (!Number.isFinite(max) || max < 0) out.push(`${at}.max must be 0 or more; got ${JSON.stringify(max)}.`);
      else if (rule.sum === undefined && rule.each === undefined && !Number.isInteger(max)) out.push(`${at}.max counts rows, so it must be a whole number; got ${max}.`);
    } else if (isObject(max)) {
      out.push(...unknownKeys(`${at}.max`, max, ["parent"]));
      if (per && per.ref === undefined) out.push(`${at}.max.parent: ${per.name} is not a ref, so there is no parent row to read a limit from; use a number for max.`);
      else if (per) {
        const parent = spec.resources.find((p) => p.name === per.ref);
        const pf = parent && typeof max.parent === "string" ? columns(parent).get(max.parent) : undefined;
        if (!parent) out.push(`${at}.max.parent: the parent of ${per.name} is not a resource of this spec.`);
        else if (!pf) out.push(`${at}.max.parent: "${String(max.parent)}" is not a field of ${parent.name}. Fields: ${[...columns(parent).keys()].join(", ")}.`);
        else if (!isNumberType(pf)) out.push(`${at}.max.parent: ${parent.name}.${pf.name} is a ${pf.type}; a limit must be a number or integer field.`);
      }
    } else out.push(`${at}.max must be a number, or { "parent": "<field of the parent>" }; got ${JSON.stringify(max)}.`);
    if (rule.where !== undefined) out.push(...whereErrors(at, rule.where, r));
  });
  return out;
}

/** `monotonic`: a value that never goes down among rows of one parent. */
function monotonicErrors(r: Resource, cols: Map<string, Column>): string[] {
  const raw = (r as unknown as { monotonic?: unknown }).monotonic;
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return [`${r.name}.monotonic must be an array of { field, per?, by?, strict?, message? } rules.`];
  const out: string[] = [];
  if (raw.length > 4) out.push(`${r.name}.monotonic has ${raw.length} rules; at most 4.`);
  raw.forEach((rule: unknown, i: number) => {
    const at = `${r.name}.monotonic[${i}]`;
    if (!isObject(rule)) return void out.push(`${at} must be an object { field, per?, by?, strict?, message? }.`);
    out.push(...unknownKeys(at, rule, MONOTONIC_KEYS), ...messageError(at, rule.message));
    const f = typeof rule.field === "string" ? cols.get(rule.field) : undefined;
    if (!f) out.push(`${at}.field must name a field of ${r.name}; got ${JSON.stringify(rule.field)}. Fields: ${[...cols.keys()].join(", ")}.`);
    else if (f.server) out.push(`${at}.field: ${f.name} is set by the server, so a client cannot break the rule; use a field a client sends.`);
    else if (unreadKind(f)) out.push(`${at}.field: ${f.name} is a ${f.type} field, which these rules do not read; use a number, an integer, a date or a datetime field.`);
    else if (!orderKind(f)) out.push(`${at}.field: ${f.name} must be a number, an integer, a date or a datetime field.`);
    if (rule.by !== undefined) {
      const by = typeof rule.by === "string" ? cols.get(rule.by) : undefined;
      if (!by) out.push(`${at}.by must name a field of ${r.name}; got ${JSON.stringify(rule.by)}.`);
      else if (by.server) out.push(`${at}.by: ${by.name} is set by the server; use a field a client sends, or leave by out for the order the rows were created in.`);
      else if (unreadKind(by)) out.push(`${at}.by: ${by.name} is a ${by.type} field, which these rules do not read; use a number, an integer, a date or a datetime field.`);
      else if (!orderKind(by)) out.push(`${at}.by: ${by.name} must be a number, an integer, a date or a datetime field.`);
      else if (rule.by === rule.field) out.push(`${at}.by is the field itself; name the field the rows are ordered by (a date or a counter), or leave it out.`);
    }
    if (rule.per !== undefined) {
      out.push(...fieldList(`${at}.per`, rule.per, cols, r, 3, "a scope").errors);
    }
    if (rule.strict !== undefined && typeof rule.strict !== "boolean") out.push(`${at}.strict must be true or false.`);
  });
  return out;
}

/** `archive`, and the names it takes. */
function archiveErrors(r: Resource, cols: Map<string, Column>): string[] {
  const raw = (r as unknown as { archive?: unknown }).archive;
  if (raw === undefined) return [];
  if (typeof raw !== "boolean") return [`${r.name}.archive must be true or false.`];
  if (!raw) return [];
  const out: string[] = [];
  if (cols.has("archivedAt")) out.push(`${r.name}: "archivedAt" is the archive's own column; rename the field that uses it.`);
  const names = [
    ...(isObject(r.stateMachine) && Array.isArray(r.stateMachine.transitions) ? r.stateMachine.transitions.map((t: unknown) => (isObject(t) ? t.name : undefined)) : []),
    ...(Array.isArray(r.actions) ? r.actions.map((a) => (isObject(a) ? a.name : undefined)) : []),
    ...(Array.isArray(r.counters) ? r.counters.map((c) => (isObject(c) ? c.action : undefined)) : []),
  ];
  for (const reserved of ["archive", "restore"]) if (names.includes(reserved)) out.push(`${r.name}: archive: true gives the resource POST /:id/${reserved}; rename the transition, action or counter called "${reserved}".`);
  return out;
}

/** The `ignoreCase` and `user` of the resource's fields. */
function fieldErrors(r: Resource, spec: ApiSpec): string[] {
  const out: string[] = [];
  const hasAuth = (spec as unknown as { auth?: unknown }).auth !== undefined;
  const filters = Array.isArray(r.filters) ? r.filters : [];
  for (const f of Array.isArray(r.fields) ? r.fields : []) {
    if (!isObject(f)) continue;
    const at = `${r.name}.${String(f.name)}`;
    if (f.ignoreCase !== undefined) {
      if (typeof f.ignoreCase !== "boolean") out.push(`${at}: ignoreCase must be true or false.`);
      else if (f.ignoreCase && f.unique !== true) out.push(`${at}: ignoreCase belongs with "unique": true (two values that differ only in case count as the same).`);
      else if (f.ignoreCase && (f.type !== "string" || f.values !== undefined || f.format === "date")) out.push(`${at}: ignoreCase only applies to a text field (an email counts), not to a number, a date or a field with values.`);
    }
    if (f.user !== undefined) {
      if (typeof f.user !== "boolean") out.push(`${at}: user must be true or false.`);
      else if (f.user) {
        if (!hasAuth) out.push(`${at}: user: true needs "auth" at the top of the spec: the field holds a signed-in user's id.`);
        if (f.type !== "string" || f.values !== undefined || f.format !== undefined) out.push(`${at}: user: true needs a plain text field (the user's id).`);
        if (!filters.includes(f.name as string)) out.push(`${at}: add "${String(f.name)}" to the resource's filters, so ?${String(f.name)}=me lists the rows of the signed-in user.`);
      }
    }
  }
  return out;
}

/** The data rules of every resource. */
export function ruleErrors(spec: ApiSpec): string[] {
  const out: string[] = [];
  for (const r of spec.resources) {
    if (!isObject(r)) continue;
    const cols = columns(r);
    out.push(...fieldErrors(r, spec), ...uniqueErrors(r, cols), ...overlapErrors(r, cols), ...numberErrors(r, cols), ...archiveErrors(r, cols), ...capacityErrors(r, cols, spec), ...monotonicErrors(r, cols));
  }
  return out;
}

const WHERE = { type: "object", additionalProperties: true } as const;
const FIELD_NAMES = (max: number) => ({ type: "array", minItems: 1, maxItems: max, items: { type: "string" } }) as const;

/** The JSON Schema of these rules: what each adds to the field and resource objects (see house-schema.ts). */
export const RULES_JSON_SCHEMA = {
  field: { ignoreCase: { type: "boolean" }, user: { type: "boolean" } },
  resource: {
    unique: {
      type: "array",
      maxItems: MAX_RULES,
      items: {
        oneOf: [
          FIELD_NAMES(4),
          {
            type: "object",
            additionalProperties: false,
            required: ["fields"],
            properties: { fields: FIELD_NAMES(4), where: WHERE, ignoreCase: { type: "boolean" }, name: { type: "string", pattern: NAME.source }, message: { type: "string", minLength: 1, maxLength: 200 } },
          },
        ],
      },
    },
    noOverlap: {
      oneOf: [
        {
          type: "object",
          additionalProperties: false,
          required: ["start", "end"],
          properties: { start: { type: "string" }, end: { type: "string" }, per: FIELD_NAMES(3), where: WHERE, message: { type: "string", minLength: 1, maxLength: 200 } },
        },
        {
          type: "array",
          maxItems: 4,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["start", "end"],
            properties: { start: { type: "string" }, end: { type: "string" }, per: FIELD_NAMES(3), where: WHERE, message: { type: "string", minLength: 1, maxLength: 200 } },
          },
        },
      ],
    },
    number: {
      type: "object",
      additionalProperties: false,
      required: ["field", "pattern"],
      properties: { field: { type: "string" }, pattern: { type: "string", maxLength: 40 }, resetYearly: { type: "boolean" } },
    },
    archive: { type: "boolean" },
    capacity: {
      type: "array",
      maxItems: 6,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["per", "max"],
        properties: {
          per: { type: "string" },
          sum: { type: "string" },
          each: { type: "string" },
          max: { oneOf: [{ type: "number", minimum: 0 }, { type: "object", additionalProperties: false, required: ["parent"], properties: { parent: { type: "string" } } }] },
          where: WHERE,
          message: { type: "string", minLength: 1, maxLength: 200 },
        },
      },
    },
    monotonic: {
      type: "array",
      maxItems: 4,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["field"],
        properties: { field: { type: "string" }, per: FIELD_NAMES(3), by: { type: "string" }, strict: { type: "boolean" }, message: { type: "string", minLength: 1, maxLength: 200 } },
      },
    },
  },
} as const;
