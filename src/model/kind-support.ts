// What the field kinds (src/model/kinds/) share: the kind interface, the shapes it answers with, and the helpers its
// modules use. Kept apart from the registry (field-kinds.ts) so a kind module never imports the module that imports it.
import { INT_MAX, INT_MIN } from "../shared/constants";
import { str } from "../shared/literals";
import type { ModelField, ModelResource } from "./api-model";
import * as msg from "./messages";
import type { Bound } from "./messages";

export type KindId = "string" | "number" | "integer" | "boolean" | "date" | "email" | "enum";

/** One step of a Python check function: the condition that refuses the value, and the message it is refused with. */
export type PyStep = { when: string; message: string };

/**
 * A named database CHECK on one column, in the neutral form both SQL dialects write: `rule` is the name's suffix
 * (`min`), `op` the comparison and `value` the bound. The renderers add the table and the column.
 */
export type SqlLimit = { rule: string; op: ">=" | "<=" | ">" | "<"; value: number; of?: "length"; message: string };

/** A value a test sends for a field, and what the test is called; the renderers write the same title in both backends. */
export type Rejection = { family: RejectionFamily; title: string; values: RejectionValue[] };
/** A value a test sends: text, a number, or `n` copies of "x" (a text too long to write out). */
export type RejectionValue = string | number | { repeat: number };
/** A rejection's value as a TypeScript expression. */
export const rejectionTs = (v: RejectionValue): string => (typeof v === "object" ? `"x".repeat(${v.repeat})` : JSON.stringify(v));
/** A rejection's value as a Python expression. */
export const rejectionPy = (v: RejectionValue): string => (typeof v === "object" ? `"x" * ${v.repeat}` : JSON.stringify(v));
/** The families of rejection tests, in the order the test files list them. */
export const REJECTION_FAMILIES = ["blank", "date", "values", "limits"] as const;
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
export const typedZod = (f: ModelField, zodType: string): string =>
  `z.${zodType}({ error: (iss) => (iss.input === undefined ? ${str(msg.required(f))} : ${str(msg.wrongType(f))}) })`;

/** A zod error object: `{ error: "<message>" }`. */
export const zodError = (message: string): string => `{ error: ${str(message)} }`;

/** The longest unique string a caller may send: a unique value goes into a btree index (see the string kind). */
export const UNIQUE_MAX = 800;

/** A string that is not one of `values`. */
export function outside(values: string[]): string {
  let v = "not-one-of-them";
  while (values.includes(v)) v += "-x";
  return v;
}

/**
 * The lower and upper bound of a number field: the spec's `min` / `exclusiveMin` and `max` / `exclusiveMax`, and for an
 * integer the 32 bits Postgres holds where the spec says nothing (or something wider). An implicit bound is checked but
 * never written as a database CHECK, and never named in the "between 1 and 99" message.
 */
export function numberBounds(f: ModelField): { lower?: Bound; upper?: Bound } {
  let lower: Bound | undefined = f.min !== undefined ? { value: f.min, inclusive: true, implicit: false } : f.exclusiveMin !== undefined ? { value: f.exclusiveMin, inclusive: false, implicit: false } : undefined;
  let upper: Bound | undefined = f.max !== undefined ? { value: f.max, inclusive: true, implicit: false } : f.exclusiveMax !== undefined ? { value: f.exclusiveMax, inclusive: false, implicit: false } : undefined;
  if (f.type === "integer") {
    if (!lower || lower.value < INT_MIN) lower = { value: INT_MIN, inclusive: true, implicit: true };
    if (!upper || upper.value > INT_MAX) upper = { value: INT_MAX, inclusive: true, implicit: true };
  }
  return { lower, upper };
}

export { msg };
export { article } from "./messages";
export type { Bound } from "./messages";
