// Renders src/shared/<kebab>.ts: the zod create, replace and update schemas of one resource and their types.
// The rules and messages follow v2's checks in src/http/generate.ts, field by field.
import type { ApiModel, ModelResource, ModelField } from "../model/api-model";
import { INT_MAX, INT_MIN } from "../shared/constants";
import { TS_BACKEND_HEADER } from "../shared/headers";

/** v2's email rule, written as a regex literal. */
const EMAIL = String.raw`/^[^\s@]+@[^\s@]+\.[^\s@]+$/`;

/**
 * format "date": the YYYY-MM-DD pattern and a calendar check in one predicate. A date that is not on the calendar
 * (2031-02-30) parses to another day or to NaN (`|| 0` reads 1970-01-01, itself a valid date), so it never reads back as
 * itself; toISOString() never sees NaN, so it cannot throw.
 */
const DATE_CHECK = String.raw`(v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(Date.parse(v) || 0).toISOString().slice(0, 10) === v`;

const q = (s: string): string => JSON.stringify(s);
const err = (message: string): string => `{ error: ${q(message)} }`;

/** The longest unique string a caller may send (see fieldSchema). */
const UNIQUE_MAX = 800;

/** The base schema of one field: type, then the checks v2 runs, in v2's order. */
function fieldSchema(f: ModelField): string {
  const n = f.name;
  const typed = (zodType: string, wrong: string) =>
    `z.${zodType}({ error: (iss) => (iss.input === undefined ? ${q(`${n} is required`)} : ${q(`${n} ${wrong}`)}) })`;
  switch (f.type) {
    case "string": {
      // Postgres text cannot hold NUL: refuse it here with a 400 rather than fail in the database.
      let s = typed("string", "must be a string") + `.refine((v) => !v.includes("\\u0000"), ${err(`${n} must not contain a NUL character`)})`;
      // A unique value goes into a btree index, which holds at most about 2,700 bytes: 800 UTF-16 units are at
      // most 2,400 bytes of UTF-8, so a longer value is a 400 here rather than a failed insert.
      if (f.unique) s += `.max(${UNIQUE_MAX}, ${err(`${n} must be at most ${UNIQUE_MAX} characters`)})`;
      if (f.required) s += `.refine((v) => v.trim() !== "", ${err(`${n} must not be blank`)})`;
      if (f.format === "email") s += `.regex(${EMAIL}, ${err(`${n} must be an email`)})`;
      if (f.format === "date") s += `.refine(${DATE_CHECK}, ${err(`${n} must be a date written YYYY-MM-DD`)})`;
      if (f.values) s += `.refine((v) => [${f.values.map(q).join(", ")}].includes(v), ${err(`${n} must be one of ${f.values.join(", ")}`)})`;
      return s;
    }
    case "number":
    case "integer": {
      let s = typed("number", "must be a number");
      let min = f.min;
      let max = f.max;
      if (f.type === "integer") {
        s += `.int(${err(`${n} must be an integer`)})`;
        min = Math.max(min ?? INT_MIN, INT_MIN);
        max = Math.min(max ?? INT_MAX, INT_MAX);
      }
      if (min !== undefined) s += `.min(${min}, ${err(`${n} must be at least ${min}`)})`;
      if (max !== undefined) s += `.max(${max}, ${err(`${n} must be at most ${max}`)})`;
      return s;
    }
    case "boolean":
      return typed("boolean", "must be true or false");
  }
}

type Mode = "create" | "replace" | "update";

/** One key of a schema object for the given mode. */
function entry(f: ModelField, mode: Mode): string {
  const base = `fields.${f.name}`;
  if (f.immutable && mode !== "create") return `z.never(${err(`${f.name} cannot be changed`)}).optional()`;
  if (mode === "update") return `${base}.optional()`;
  if (mode === "create") return f.required ? base : `${base}.optional()`;
  // replace: required and default fields must be sent, optional fields may be left out.
  return f.optional ? `${base}.optional()` : base;
}

export function renderZod(r: ModelResource, _model: ApiModel): string {
  const T = r.name;
  const out: string[] = [];
  out.push(TS_BACKEND_HEADER);
  out.push(`import { z } from "zod";`, ``);
  // Server-set fields (a state machine's field, readOnly fields) are checked when a client sends them, then dropped:
  // a value that is not valid is a 400, a valid one is ignored. An editable state field (stateMachine.editable) is kept
  // in replace and update, where the router checks the move. Owner and computed fields are in no schema at all, so a
  // value sent for them is dropped unchecked.
  const state = r.serverFields.find((f) => f.server === "state");
  const checked = r.serverFields.filter((f) => f.server === "state" || f.server === "readOnly");
  out.push(`const fields = {`, ...[...r.allFields, ...checked].map((f) => `  ${f.name}: ${fieldSchema(f)},`), `};`);
  for (const mode of ["create", "replace", "update"] as const) {
    const kept = (f: ModelField): boolean => f === state && r.sm?.editable === true && mode !== "create";
    const dropped = checked.filter((f) => !kept(f));
    const drop = dropped.length ? `.transform(({ ${dropped.map((f) => `${f.name}: _${f.name}`).join(", ")}, ...rest }) => rest)` : "";
    if (!checked.length) {
      out.push(``, `export const ${mode}${T}Schema = z.object({`, ...r.allFields.map((f) => `  ${f.name}: ${entry(f, mode)},`), `});`);
      continue;
    }
    out.push(
      ``,
      `export const ${mode}${T}Schema = z`,
      `  .object({`,
      ...r.allFields.map((f) => `    ${f.name}: ${entry(f, mode)},`),
      ...checked.map((f) => `    ${f.name}: fields.${f.name}.optional(),`),
      `  })${drop};`,
    );
  }
  out.push(``);
  for (const mode of ["create", "replace", "update"] as const) {
    out.push(`export type ${mode[0]!.toUpperCase()}${mode.slice(1)}${T} = z.infer<typeof ${mode}${T}Schema>;`);
  }
  return `${out.join("\n")}\n`;
}
