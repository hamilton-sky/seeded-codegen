// The string kind: plain text. The email, date and enum kinds are strings with one more check (stringZod and
// stringSteps give the checks every string has).
import { label } from "../../shared/naming";
import { str } from "../../shared/literals";
import { type FieldKind, msg, type PyStep, type Rejection, type SqlLimit, UNIQUE_MAX, typedZod, zodError } from "../kind-support";
import type { ModelField } from "../api-model";

/** String fields with one of these names get a TextArea (spec.md § Decisions, "Long text"). */
export const LONG_TEXT_NAMES: readonly string[] = ["body", "content", "description", "notes", "summary", "text"];

/** The checks every string has, in order: NUL, a unique value's length, a required value's blankness, the length limits. */
export function stringZod(f: ModelField): string {
  // Postgres text cannot hold NUL: refuse it here with a 400 rather than fail in the database.
  let s = typedZod(f, "string") + `.refine((v) => !v.includes("\\u0000"), ${zodError(msg.nul(f))})`;
  // A unique value goes into a btree index, which holds at most about 2,700 bytes: 800 UTF-16 units are at
  // most 2,400 bytes of UTF-8, so a longer value is a 400 here rather than a failed insert. (A spec's maxLength of a
  // unique field is at most that, and says it better.)
  if (f.unique && f.maxLength === undefined) s += `.max(${UNIQUE_MAX}, ${zodError(msg.maxLength(f, UNIQUE_MAX))})`;
  if (f.required) s += `.refine((v) => v.trim() !== "", ${zodError(msg.required(f))})`;
  if (f.minLength !== undefined) s += `.min(${f.minLength}, ${zodError(msg.minLength(f, f.minLength))})`;
  if (f.maxLength !== undefined) s += `.max(${f.maxLength}, ${zodError(msg.maxLength(f, f.maxLength))})`;
  return s;
}

/** The same checks as Python steps. */
export function stringSteps(f: ModelField): PyStep[] {
  const steps: PyStep[] = [
    { when: "not isinstance(value, str)", message: msg.wrongType(f) },
    { when: `"\\0" in value`, message: msg.nul(f) },
  ];
  if (f.unique && f.maxLength === undefined) steps.push({ when: `rules.js_length(value) > ${UNIQUE_MAX}`, message: msg.maxLength(f, UNIQUE_MAX) });
  if (f.required) steps.push({ when: "rules.js_blank(value)", message: msg.required(f) });
  if (f.minLength !== undefined) steps.push({ when: `rules.js_length(value) < ${f.minLength}`, message: msg.minLength(f, f.minLength) });
  if (f.maxLength !== undefined) steps.push({ when: `rules.js_length(value) > ${f.maxLength}`, message: msg.maxLength(f, f.maxLength) });
  return steps;
}

/** A required string refuses a blank one, whatever its format. */
export function blankRejection(f: ModelField): Rejection[] {
  return f.required ? [{ family: "blank", title: `a blank ${f.name} is 400`, values: ["   "] }] : [];
}

/** Texts one character outside each length limit. */
export function lengthRejections(f: ModelField): Rejection[] {
  return [
    ...(f.minLength !== undefined && f.minLength > 0 ? [{ family: "limits" as const, title: `${f.name} rejects ${f.minLength - 1} characters for minLength ${f.minLength}`, values: [{ repeat: f.minLength - 1 }] }] : []),
    ...(f.maxLength !== undefined ? [{ family: "limits" as const, title: `${f.name} rejects ${f.maxLength + 1} characters for maxLength ${f.maxLength}`, values: [{ repeat: f.maxLength + 1 }] }] : []),
  ];
}

/** The named CHECKs of a string: its length limits. */
export function lengthLimits(f: ModelField): SqlLimit[] {
  return [
    ...(f.minLength !== undefined && f.minLength > 0 ? [{ rule: "minlen", op: ">=" as const, value: f.minLength, of: "length" as const, message: msg.minLength(f, f.minLength) }] : []),
    ...(f.maxLength !== undefined ? [{ rule: "maxlen", op: "<=" as const, value: f.maxLength, of: "length" as const, message: msg.maxLength(f, f.maxLength) }] : []),
  ];
}

/** The doc of a string's Python check function. */
export const stringDoc = (f: ModelField): string => `${f.name}: the TypeScript app's rules, first failing first.`;

/**
 * The text a sample is made of, fitted to the field's length limits: its name (cut to leave room for `-<n>` under a
 * maxLength, padded with `x` to reach a minLength), then `-<n>` where `n` counts the rows. Without limits it is just the name.
 */
function sampleStem(f: ModelField, name: string, join: string): string {
  let stem = name;
  if (f.maxLength !== undefined) stem = stem.slice(0, Math.max(f.maxLength - join.length - 3, 0));
  if (f.minLength !== undefined && stem.length + join.length + 1 < f.minLength) stem += "x".repeat(f.minLength - stem.length - join.length - 1);
  return stem;
}

export const stringKind: FieldKind = {
  id: "string",
  zod: stringZod,
  types: { drizzle: "text", sqlalchemy: "Text", python: "str" },
  limits: lengthLimits,
  python: (f) => ({ returns: "str", doc: stringDoc(f), steps: stringSteps(f), ret: "value" }),
  control: (f) => (LONG_TEXT_NAMES.includes(f.name) ? "textarea" : "text"),
  sampleTs: (f) => `\`${sampleStem(f, f.name, "-")}-\${n}\``,
  samplePy: (f) => `${str(`${sampleStem(f, f.name, "-")}-`)} + str(n)`,
  sampleValue: (f, n) => {
    // A default is a value the spec itself accepts; an app stricter than the reference may refuse `<Label> <n>`.
    if (typeof f.default === "string" && !f.unique) return f.default;
    return `${sampleStem(f, label(f.name), " ")} ${n}`;
  },
  rejections: (f) => [...blankRejection(f), ...lengthRejections(f)],
};
