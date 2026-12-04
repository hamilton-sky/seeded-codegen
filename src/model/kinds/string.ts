// The string kind: plain text. The email, date and enum kinds are strings with one more check (stringZod and
// stringSteps give the checks every string has).
import { label } from "../../shared/naming";
import { str } from "../../shared/literals";
import { type FieldKind, type PyStep, type Rejection, UNIQUE_MAX, typedZod, zodError } from "../kind-support";
import type { ModelField } from "../api-model";

/** String fields with one of these names get a TextArea (spec.md § Decisions, "Long text"). */
export const LONG_TEXT_NAMES: readonly string[] = ["body", "content", "description", "notes", "summary", "text"];

/** The checks every string has, in order: NUL, a unique value's length, a required value's blankness. */
export function stringZod(f: ModelField): string {
  const n = f.name;
  // Postgres text cannot hold NUL: refuse it here with a 400 rather than fail in the database.
  let s = typedZod(f, "string", "must be a string") + `.refine((v) => !v.includes("\\u0000"), ${zodError(`${n} must not contain a NUL character`)})`;
  // A unique value goes into a btree index, which holds at most about 2,700 bytes: 800 UTF-16 units are at
  // most 2,400 bytes of UTF-8, so a longer value is a 400 here rather than a failed insert.
  if (f.unique) s += `.max(${UNIQUE_MAX}, ${zodError(`${n} must be at most ${UNIQUE_MAX} characters`)})`;
  if (f.required) s += `.refine((v) => v.trim() !== "", ${zodError(`${n} must not be blank`)})`;
  return s;
}

/** The same checks as Python steps. */
export function stringSteps(f: ModelField): PyStep[] {
  const n = f.name;
  const steps: PyStep[] = [
    { when: "not isinstance(value, str)", message: `${n} must be a string` },
    { when: `"\\0" in value`, message: `${n} must not contain a NUL character` },
  ];
  if (f.unique) steps.push({ when: `rules.js_length(value) > ${UNIQUE_MAX}`, message: `${n} must be at most ${UNIQUE_MAX} characters` });
  if (f.required) steps.push({ when: "rules.js_blank(value)", message: `${n} must not be blank` });
  return steps;
}

/** A required string refuses a blank one, whatever its format. */
export function blankRejection(f: ModelField): Rejection[] {
  return f.required ? [{ family: "blank", title: `a blank ${f.name} is 400`, values: ["   "] }] : [];
}

/** The doc of a string's Python check function. */
export const stringDoc = (f: ModelField): string => `${f.name}: the TypeScript app's rules, first failing first.`;

export const stringKind: FieldKind = {
  id: "string",
  zod: stringZod,
  types: { drizzle: "text", sqlalchemy: "Text", python: "str" },
  limits: () => [],
  python: (f) => ({ returns: "str", doc: stringDoc(f), steps: stringSteps(f), ret: "value" }),
  control: (f) => (LONG_TEXT_NAMES.includes(f.name) ? "textarea" : "text"),
  sampleTs: (f) => `\`${f.name}-\${n}\``,
  samplePy: (f) => `${str(`${f.name}-`)} + str(n)`,
  sampleValue: (f, n) => {
    // A default is a value the spec itself accepts; an app stricter than the reference may refuse `<Label> <n>`.
    if (typeof f.default === "string" && !f.unique) return f.default;
    return `${label(f.name)} ${n}`;
  },
  rejections: blankRejection,
};
