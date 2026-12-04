// The percent kind: a percentage as written (15 is 15%), at most 2 decimals, between 0 and 100 unless the spec says
// otherwise. Postgres numeric(7,2); SQLite a float. In a formula it stays the number 15.
import type { ModelField, ModelResource } from "../api-model";
import { type FieldKind, msg, type PyStep, type Rejection, type SqlLimit, typedZod, zodError } from "../kind-support";
import { fieldRange, sampleRange } from "../sampling";
import { num } from "../../shared/literals";
import { boundChecks, numberLimits, numberRejections } from "./number";
import { blankRejection } from "./string";

/** The field with its default bounds written in: 0 to 100 on a side the spec leaves open. */
export const withBounds = (f: ModelField): ModelField => ({
  ...f,
  min: f.min ?? (f.exclusiveMin === undefined ? 0 : undefined),
  max: f.max ?? (f.exclusiveMax === undefined ? 100 : undefined),
});

function sample(f: ModelField, r?: ModelResource): number {
  const g = withBounds(f);
  const { lo, hi } = r ? sampleRange(g, r) : fieldRange(g);
  return Math.min(Math.max(10, lo), hi);
}

const sampleExpr = (f: ModelField, r: ModelResource): string => {
  if (!f.unique) return num(sample(f, r));
  const g = withBounds(f);
  const { lo, hi } = sampleRange(g, r);
  const span = Math.max(1, Math.min(Math.floor(hi - lo), 90));
  return `${num(Math.ceil(lo))} + (n % ${span})`;
};

export const percentKind: FieldKind = {
  id: "percent",
  runtime: true,
  zodImports: ["hasTwoDecimals"],
  zod: (f) => {
    let s = typedZod(f, "number");
    s += `.refine(hasTwoDecimals, ${zodError(msg.percentDecimals(f))})`;
    for (const c of boundChecks(withBounds(f))) s += c.zod;
    return s;
  },
  range: "number",
  types: { drizzle: "numeric", sqlalchemy: "Numeric", python: "float" },
  drizzleColumn: { from: "pg-core", builder: (_f, column) => `numeric(${JSON.stringify(column)}, { precision: 7, scale: 2, mode: "number" })` },
  sqlalchemyType: () => "_sa.Numeric(7, 2, asdecimal=False)",
  limits: (f): SqlLimit[] => numberLimits(withBounds(f)),
  python: (f) => ({
    returns: "int | float",
    doc: `${f.name}: the TypeScript app's rules, first failing first.`,
    steps: [
      { when: "not rules.is_number(value)", message: msg.wrongType(f) },
      { when: "not kinds.has_two_decimals(value)", message: msg.percentDecimals(f) },
      ...boundChecks(withBounds(f)).map((c): PyStep => ({ when: c.value, message: c.message })),
    ],
    ret: "value",
  }),
  control: () => "percent",
  sampleTs: sampleExpr,
  samplePy: sampleExpr,
  sampleValue: (f, _n, r) => sample(f, r),
  rejections: (f): Rejection[] => [
    ...blankRejection(f),
    ...numberRejections(withBounds(f)),
    { family: "format", title: `a ${f.name} with more than 2 decimals is 400`, values: [12.345] },
    { family: "format", title: `a ${f.name} that is not a number is 400`, values: ["abc"] },
  ],
};
