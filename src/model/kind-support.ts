// What the field kinds (src/model/kinds/) share: the kind interface, the shapes it answers with, and the helpers its
// modules use. Kept apart from the registry (field-kinds.ts) so a kind module never imports the module that imports it.
import { INT_MAX, INT_MIN } from "../shared/constants";
import { num, str } from "../shared/literals";
import type { ModelField, ModelResource } from "./api-model";

export type KindId = "string" | "number" | "integer" | "boolean" | "date" | "email" | "enum";

/** One step of a Python check function: the condition that refuses the value, and the message it is refused with. */
export type PyStep = { when: string; message: string };

/**
 * A named database CHECK on one column, in the neutral form both SQL dialects write: `rule` is the name's suffix
 * (`min`), `op` the comparison and `value` the bound. The renderers add the table and the column.
 */
export type SqlLimit = { rule: string; op: ">=" | "<=" | ">" | "<"; value: number };

/** A value a test sends for a field, and what the test is called; the renderers write the same title in both backends. */
export type Rejection = { family: RejectionFamily; title: string; values: string[] };
/** The families of rejection tests, in the order the test files list them. */
export const REJECTION_FAMILIES = ["blank", "date", "values"] as const;
export type RejectionFamily = (typeof REJECTION_FAMILIES)[number];

export interface FieldKind {
  readonly id: KindId;
  /** The field's base zod schema: its type and every check on one value, in the order they run. */
  zod(f: ModelField): string;
  /** The column types: drizzle's builder, SQLAlchemy's type, Pydantic's annotation. */
  readonly types: { drizzle: string; sqlalchemy: string; python: string };
  /** The named CHECKs the column carries. */
  limits(f: ModelField): SqlLimit[];
  /** The Python check function: its return annotation, docstring, refusing steps, and the expression it returns. */
  python(f: ModelField): { returns: string; doc: string; steps: PyStep[]; ret: string };
  /** How the UI edits the field (a ref is `ref`, whatever its kind: see uiControl). */
  control(f: ModelField): string;
  /** A sample value as a TypeScript expression in a test (`n` counts the calls); `r` is the field's resource. */
  sampleTs(f: ModelField, r: ModelResource): string;
  /** The same as a Python expression. */
  samplePy(f: ModelField, r: ModelResource): string;
  /** A sample value as data, for the UI's samples and screenshots (`n` is the row's number). */
  sampleValue(f: ModelField, n: number, r: ModelResource): string | number | boolean;
  /** The values a test sends to be refused with a 400, by family. */
  rejections(f: ModelField): Rejection[];
}

// ---- helpers the kind modules share ----

/** A zod type with the messages for a missing value and a value of the wrong type. */
export const typedZod = (f: ModelField, zodType: string, wrong: string): string =>
  `z.${zodType}({ error: (iss) => (iss.input === undefined ? ${str(`${f.name} is required`)} : ${str(`${f.name} ${wrong}`)}) })`;

/** A zod error object: `{ error: "<message>" }`. */
export const zodError = (message: string): string => `{ error: ${str(message)} }`;

/** The longest unique string a caller may send: a unique value goes into a btree index (see the string kind). */
export const UNIQUE_MAX = 800;

/** "a" or "an" before a field name. */
export const article = (name: string): string => (/^[aeiou]/i.test(name) ? "an" : "a");

/** A string that is not one of `values`. */
export function outside(values: string[]): string {
  let v = "not-one-of-them";
  while (values.includes(v)) v += "-x";
  return v;
}

/** The bounds a number field's checks use: an integer's are clamped to 32 bits (Postgres integer). */
export function bounds(f: ModelField): { min?: number; max?: number } {
  if (f.type !== "integer") return { min: f.min, max: f.max };
  return { min: Math.max(f.min ?? INT_MIN, INT_MIN), max: Math.min(f.max ?? INT_MAX, INT_MAX) };
}

export { num, str };
