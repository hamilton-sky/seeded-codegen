// A normalized schema or a Draft to the spec and the adoption report. Shared by the database and OpenAPI sources:
// both end in a Draft, and `finish` turns a Draft into an AdoptResult.
//
// The Draft may carry keys today's house schema does not have (Resource.table, Resource.id, Field.column, exclusive
// bounds, string lengths, date-time formats). `finish` splits them: `spec` is what the generator accepts now,
// `extended` keeps them for after Phase 1 (docs/adopt.md lists the renderer work), and every key held back is a
// `pending` line in the report, so nothing is dropped silently.
import { type Formula, parseFormula } from "../http/business";
import type { ApiSpec, Field, Ref, Resource } from "../http/spec";
import { validateHouseSpec } from "../http/spec";
import { GENERATED_TABLES, SQL_NAME } from "../http/validate-storage";
import { camel, columnFollowsField, fieldName, FIELD_RE, kebabPath, PATH_RE, resourceName, tableFollowsPath } from "./names";
import { renderReport } from "./report";
import type { AdoptResult, Draft, DraftField, DraftRef, DraftResource, NormColumn, NormSchema, NormTable, ReportEntry } from "./types";

export const ALL_OPERATIONS: Resource["operations"] = ["create", "list", "get", "update", "delete"];
const RESERVED_FIELDS = new Set(["id", "createdAt"]);

// ---------- normalized database schema -> Draft ----------

export function emitFromNorm(schema: NormSchema): Draft {
  const report: ReportEntry[] = [...schema.notes];
  const add = (level: ReportEntry["level"], where: string, message: string): void => void report.push({ level, where, message });

  // 1. Which tables become resources.
  const adoptable = new Map<string, { table: NormTable; name: string; path: string; pk: NormColumn }>();
  const usedNames = new Map<string, string>();
  for (const t of schema.tables) {
    if (t.primaryKey.length === 0) {
      add("refused", t.name, "No primary key: a resource needs one id column, so no resource is made.");
      continue;
    }
    if (t.primaryKey.length > 1) {
      add("refused", t.name, `Composite primary key (${t.primaryKey.join(", ")}): the spec has one id per resource, so no resource is made.`);
      continue;
    }
    const pk = t.columns.find((c) => c.name === t.primaryKey[0])!;
    if (!SQL_NAME.test(t.name)) {
      add("refused", t.name, `The table name is not one the generator can write into SQL (letters, digits and _, starting with a letter or _, at most 63): no resource is made.`);
      continue;
    }
    if (GENERATED_TABLES.has(t.name.toLowerCase())) {
      add("refused", t.name, `The table name is one the generated app uses itself (the webhook outbox, the sign-in, workspace and audit tables): no resource is made.`);
      continue;
    }
    if (!SQL_NAME.test(pk.name)) {
      add("refused", t.name, `The primary key column "${pk.name}" is not a name the generator can write into SQL: no resource is made.`);
      continue;
    }
    const name = resourceName(t.name);
    const taken = usedNames.get(name);
    if (taken) {
      add("refused", t.name, `Its resource name ${name} is already taken by table ${taken}; rename one of them first.`);
      continue;
    }
    usedNames.set(name, t.name);
    let path = kebabPath(t.name);
    if (!PATH_RE.test(path)) path = `t-${path.replace(/[^a-z0-9-]/g, "")}`;
    adoptable.set(t.name, { table: t, name, path, pk });
  }

  // 2. Each table.
  const resources: DraftResource[] = [];
  for (const { table: t, name, path, pk } of adoptable.values()) {
    for (const n of t.notes) report.push(n);
    const res: DraftResource = { name, path, fields: [], refs: [], operations: [...ALL_OPERATIONS], filters: [], counters: [] };
    add("mapped", t.name, `Table ${t.name} is resource ${name} at /${path}.`);
    if (!tableFollowsPath(path, t.name)) res.table = t.name;

    // The id column.
    const idType = pk.type === "integer" ? "integer" : pk.type === "uuid" ? "uuid" : "text";
    if (idType !== "text" || pk.name !== "id") {
      res.id = { type: idType, ...(pk.name !== "id" ? { column: pk.name } : {}) };
      add("mapped", `${t.name}.${pk.name}`, `The primary key is ${pk.dbType}${pk.name !== "id" ? ` named ${pk.name}` : ""}: Resource.id ${JSON.stringify(res.id)}. The API still calls it id, and it is a string there${idType === "integer" ? ` ("42")` : ""}.`);
    }
    if (/^(int8|bigint|bigserial)/i.test(pk.dbType)) add("guess", `${t.name}.${pk.name}`, `A ${pk.dbType} primary key is read as an integer id; the generated column is a 32-bit integer, so a key past 2147483647 cannot be read.`);
    if (pk.type !== "integer" && pk.type !== "uuid" && pk.type !== "string") add("guess", `${t.name}.${pk.name}`, `A ${pk.dbType} primary key is read as a text id.`);

    // Foreign keys: single-column ones to an adopted table's primary key become refs.
    const fkOf = new Map<string, DraftRef>();
    for (const fk of t.foreignKeys) {
      const at = `${t.name}.${fk.columns.join("+")}`;
      const target = adoptable.get(fk.refTable);
      const col = t.columns.find((c) => c.name === fk.columns[0]);
      if (fk.columns.length !== 1 || !col) {
        add("unmapped", at, `Composite foreign key to ${fk.refTable}(${fk.refColumns.join(", ")}): the columns stay plain fields.`);
        continue;
      }
      if (fk.refTable === t.name) {
        add("unmapped", at, "A foreign key to its own table: a spec resource cannot refer to itself, so the column stays a plain field.");
        continue;
      }
      if (!target) {
        add("unmapped", at, `Foreign key to ${fk.refTable}, which is not adopted (see above): the column stays a plain field.`);
        continue;
      }
      const refCol = fk.refColumns[0];
      if (refCol !== "(primary key)" && refCol !== target.pk.name) {
        add("unmapped", at, `Foreign key to ${fk.refTable}.${refCol}, which is not its primary key: the column stays a plain field.`);
        continue;
      }
      const field = fieldName(col.name);
      const ref: DraftRef = { resource: target.name, field: FIELD_RE.test(field) ? field : camel(col.name), onDelete: fk.onDelete === "cascade" ? "cascade" : "restrict" };
      if (!columnFollowsField(ref.field, col.name)) ref.column = col.name;
      if (fk.onDelete === "other") add("guess", at, `ON DELETE ${fk.onDeleteRaw} has no spec equivalent; read as restrict. The database keeps its own rule.`);
      else if (fk.onDeleteRaw === "NO ACTION") add("info", at, "ON DELETE NO ACTION is read as restrict.");
      if (col.nullable) add("guess", at, "A nullable foreign key: a spec ref is always required, so creates through the generated API must name a parent.");
      if (col.type !== "string" && col.type !== "uuid" && col.type !== "integer") add("guess", at, `The key column is ${col.dbType}; the generated ref field is a string id.`);
      fkOf.set(col.name, ref);
      add("mapped", at, `Ref to ${target.name} (${ref.field}), onDelete ${ref.onDelete}.`);
    }

    // Unique constraints.
    const single = new Set<string>();
    for (const u of t.uniques) {
      if (u.length === 1) single.add(u[0]!);
      else add("unmapped", `${t.name}.${u.join("+")}`, `Unique over (${u.join(", ")}): the spec has no unique-together yet; the database keeps enforcing it.`);
    }

    const taken = new Set<string>();
    const sawCreatedAt = t.columns.some((c) => c.name === "created_at" && c.type === "datetime" && !c.nullable);
    for (const c of t.columns) {
      const at = `${t.name}.${c.name}`;
      const note = (c.notes ?? []);
      for (const n of note) add(n.level, at, n.message);
      if (c === pk) continue;
      if (c.name === "created_at" && sawCreatedAt) {
        add("mapped", at, "Becomes the generated createdAt column.");
        continue;
      }
      if (!SQL_NAME.test(c.name)) {
        add("unmapped", at, `The column name is not one the generator can write into SQL (letters, digits and _, starting with a letter or _, at most 63); the column is not adopted.${!c.nullable && c.default === undefined && c.serverDefault === undefined && !c.autoIncrement ? " It is NOT NULL with no default, so a row created through the generated API will be refused by the database." : ""}`);
        continue;
      }
      const ref = fkOf.get(c.name);
      if (ref) {
        if (taken.has(ref.field) || RESERVED_FIELDS.has(ref.field)) {
          add("unmapped", at, `Its field name ${ref.field} clashes with another; the column is not adopted.`);
          continue;
        }
        taken.add(ref.field);
        res.refs.push(ref);
        continue;
      }
      if (c.generated !== undefined) {
        const comp = computedOf(c, t);
        if (comp) {
          (res.computed ??= []).push(comp);
          taken.add(comp.name);
          add("mapped", at, `Generated column read as computed field ${comp.name} = ${comp.formula}.`);
        } else add("unmapped", at, `Generated column (${c.generated}) is not a formula the spec can state; the column is not adopted and the database keeps computing it.`);
        continue;
      }
      if (c.type === "other") {
        add("unmapped", at, `Type ${c.dbType} has no spec type; the column is not adopted.${!c.nullable && c.default === undefined && c.serverDefault === undefined && !c.autoIncrement ? " It is NOT NULL with no default, so a row created through the generated API will be refused by the database." : ""}`);
        continue;
      }
      let fname = fieldName(c.name);
      if (!FIELD_RE.test(fname)) fname = camel(c.name);
      if (!FIELD_RE.test(fname) || RESERVED_FIELDS.has(fname) || taken.has(fname)) {
        add("unmapped", at, `Its field name ${JSON.stringify(fname)} is reserved or clashes with another field; the column is not adopted.`);
        continue;
      }
      taken.add(fname);
      const f = fieldOf(c, fname, single.has(c.name), report, at);
      res.fields.push(f);
    }
    if (!sawCreatedAt) add("guess", t.name, "No created_at timestamp column: the generator adds one to every table, so building from this spec would add the column (a baseline will not be clean).");

    // A spec resource needs at least one field to be useful; an id-only table is allowed.
    resources.push(res);
  }
  // Refs to a resource that exists only after: order is the generator's business; nothing to do.
  const spec: Draft = { resources, report };
  return spec;
}

function fieldOf(c: NormColumn, name: string, unique: boolean, report: ReportEntry[], at: string): DraftField {
  const add = (level: ReportEntry["level"], message: string): void => void report.push({ level, where: at, message });
  const f: DraftField = { name, type: c.type === "integer" ? "integer" : c.type === "number" ? "number" : c.type === "boolean" ? "boolean" : "string" };
  if (!columnFollowsField(name, c.name)) f.column = c.name;
  if (c.type === "date") f.format = "date";
  if (c.type === "datetime") {
    f.format = "date-time";
    add("guess", "A timestamp is read as a string; the spec's date-time format is held back until it exists.");
  }
  if (c.type === "uuid") {
    f.format = "uuid";
    add("guess", "A uuid is read as a string; the spec's uuid format is held back until it exists.");
  }
  if (c.type === "number" && /^(numeric|decimal|money)/i.test(c.dbType) && /(^|_)(price|amount|cost|total|fee|balance|salary|revenue)(_|$)|(^|_)(cents|usd|eur)$/i.test(c.name))
    add("guess", `${c.dbType}${c.scale === 2 ? "" : " (no fixed scale)"} named like an amount: money may be a better type (it needs a currency, which only a person can say).`);
  if (c.values && c.type === "string") {
    if (c.values.length === 0) add("unmapped", "The value list is empty after combining the constraints; not adopted.");
    else f.values = [...c.values];
  }
  if (c.min !== undefined) f.min = c.min;
  if (c.max !== undefined) f.max = c.max;
  if (c.exclusiveMin !== undefined) {
    if (c.type === "integer" && Number.isInteger(c.exclusiveMin)) f.min = Math.max(f.min ?? -Infinity, c.exclusiveMin + 1);
    else f.exclusiveMin = c.exclusiveMin;
  }
  if (c.exclusiveMax !== undefined) {
    if (c.type === "integer" && Number.isInteger(c.exclusiveMax)) f.max = Math.min(f.max ?? Infinity, c.exclusiveMax - 1);
    else f.exclusiveMax = c.exclusiveMax;
  }
  if (c.maxLength !== undefined) f.maxLength = c.maxLength;
  if (c.minLength !== undefined) f.minLength = c.minLength;

  if (c.default !== undefined) {
    const d = c.default;
    const ok = f.type === "string" ? typeof d === "string" : f.type === "boolean" ? typeof d === "boolean" : typeof d === "number" && (f.type !== "integer" || Number.isInteger(d));
    if (ok && !(f.values && typeof d === "string" && !f.values.includes(d))) f.default = d;
    else add("unmapped", `Default ${JSON.stringify(d)} does not fit the ${f.type} field${f.values ? " and its values" : ""}; it is not adopted.`);
  }
  const serverFills = c.serverDefault !== undefined || c.autoIncrement === true;
  if (f.default === undefined && (c.nullable || serverFills)) {
    f.optional = true;
    if (serverFills) add("guess", `${c.serverDefault !== undefined ? `Default ${c.serverDefault} is the database's` : "An auto-increment column is the database's"}; the field is optional on create so the database still fills it.`);
  }
  if (c.nullable && f.default !== undefined) add("info", "Nullable with a default: the spec field is required-with-default, so a client cannot store null.");
  if (unique) {
    if (f.optional) add("unmapped", "UNIQUE on a nullable column: a spec unique field cannot be optional, so the uniqueness is not adopted (the database keeps it).");
    else f.unique = true;
  }
  if (f.values && f.unique && f.values.length < 2) delete f.unique;
  report.push({ level: "mapped", where: at, message: `Field ${name}: ${f.type}${f.format ? ` (${f.format})` : ""}${f.values ? ` one of ${f.values.join(", ")}` : ""}${f.optional ? ", optional" : f.default !== undefined ? `, default ${JSON.stringify(f.default)}` : ", required"}${f.unique ? ", unique" : ""}.` });
  return f;
}

/** A Postgres generated column's expression as a spec formula over camelCase field names, or null. */
function computedOf(c: NormColumn, t: NormTable): { name: string; type: "number" | "integer"; formula: string } | null {
  if (c.type !== "number" && c.type !== "integer") return null;
  const text = (c.generated ?? "").replace(/::[a-z_ ]+(\([^)]*\))?/gi, "").replace(/"/g, "");
  if (!/^[\w\s+\-*/().]+$/.test(text)) return null;
  const cols = new Set(t.columns.map((x) => x.name));
  let formula = text.replace(/[A-Za-z_][A-Za-z0-9_]*/g, (w) => (cols.has(w) ? camel(w) : w));
  for (let prev = ""; prev !== formula; ) {
    prev = formula;
    formula = formula.replace(/\(\s*([A-Za-z0-9_.]+)\s*\)/g, "$1"); // (quantity) -> quantity
    if (/^\(.*\)$/s.test(formula) && depthOk(formula.slice(1, -1))) formula = formula.slice(1, -1);
  }
  formula = formula.replace(/\s*([*/+-])\s*/g, " $1 ").replace(/\s+/g, " ").trim();
  const parsed = parseFormula(formula);
  if (typeof parsed === "string") return null;
  formula = printFormula(parsed);
  const name = fieldName(c.name);
  if (!FIELD_RE.test(name) || !columnFollowsField(name, c.name)) return null;
  return { name, type: c.type, formula };
}

/** A formula with the parentheses it needs and no others: `((a * b) * c) / 2` -> `a * b * c / 2`. */
export function printFormula(f: Formula, parent: "+" | "-" | "*" | "/" | "neg" | null = null, side: "l" | "r" = "l"): string {
  const prec = { "+": 1, "-": 1, "*": 2, "/": 2 } as const;
  switch (f.kind) {
    case "num":
      return String(f.value);
    case "field":
      return f.name;
    case "neg": {
      const t = `-${printFormula(f.arg, "neg")}`;
      return parent === null || parent === "+" || parent === "-" ? t : `(${t})`;
    }
    case "op": {
      const t = `${printFormula(f.left, f.op, "l")} ${f.op} ${printFormula(f.right, f.op, "r")}`;
      if (parent === null) return t;
      if (parent === "neg") return `(${t})`;
      const needs = prec[f.op] < prec[parent] || (prec[f.op] === prec[parent] && side === "r" && (parent === "-" || parent === "/"));
      return needs ? `(${t})` : t;
    }
  }
}

/** True when the parentheses in `s` close in order (so the pair around it can be dropped). */
function depthOk(s: string): boolean {
  let d = 0;
  for (const c of s) {
    if (c === "(") d++;
    else if (c === ")" && --d < 0) return false;
  }
  return d === 0;
}

// ---------- Draft -> AdoptResult ----------

const FORMATS_HELD = new Set(["date-time", "uuid"]);

/** Splits a Draft into the strict spec and the extended one; every held-back key becomes a `pending` entry. */
export function finish(draft: Draft, opts: { source: string }): AdoptResult {
  const pending: ReportEntry[] = [];
  const hold = (where: string, key: string, value: unknown): void => void pending.push({ level: "pending", where, message: `${key}: ${JSON.stringify(value)} is held back from spec.json until the generator reads that key.` });

  const strictResources: Resource[] = draft.resources.map((r) => {
    const { fields, refs, ...rest } = r;
    return {
      ...rest,
      fields: fields.map((f) => {
        const { format, ...keep } = f;
        const at = `${r.name}.${f.name}`;
        if (format !== undefined && FORMATS_HELD.has(format)) hold(at, "Field.format", format);
        return (format !== undefined && !FORMATS_HELD.has(format) ? { ...keep, format } : keep) as Field;
      }),
      refs,
    };
  });
  const spec: ApiSpec = { resources: strictResources, ...(draft.auth ? { auth: draft.auth } : {}) };
  const anyHeld = pending.length > 0;
  const extended: unknown = anyHeld ? { resources: draft.resources, ...(draft.auth ? { auth: draft.auth } : {}) } : spec;
  const errors = spec.resources.length === 0 ? ["Nothing could be adopted: no table or resource survived (see the report)."] : validateHouseSpec(spec);
  const report = [...draft.report, ...pending];
  return { spec, extended, report, reportMd: renderReport(report, opts.source, spec, errors), errors };
}

/** Everything from a normalized database schema. */
export function adoptNorm(schema: NormSchema): AdoptResult {
  return finish(emitFromNorm(schema), { source: schema.source });
}

