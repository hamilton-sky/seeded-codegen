// The number kind: a double (Postgres double precision, SQLite float). The integer kind shares its checks.
import { num } from "../../shared/literals";
import type { ModelField, ModelResource } from "../api-model";
import { type FieldKind, msg, numberBounds, type PyStep, type Rejection, type SqlLimit, typedZod, zodError } from "../kind-support";
import { compareSamples, fieldRange, sampleRange } from "../sampling";

/** The zod bounds and Python tests of a number: `.min`/`.gt` and `.max`/`.lt`, in that order, each with its message. */
export function boundChecks(f: ModelField): { zod: string; value: string; message: string; side: "lower" | "upper"; inclusive: boolean; bound: number }[] {
  const bounds = numberBounds(f);
  const out: ReturnType<typeof boundChecks> = [];
  for (const side of ["lower", "upper"] as const) {
    const b = bounds[side];
    if (!b) continue;
    const message = msg.boundMessage(f, side, bounds);
    const method = side === "lower" ? (b.inclusive ? "min" : "gt") : b.inclusive ? "max" : "lt";
    const test = side === "lower" ? (b.inclusive ? "<" : "<=") : b.inclusive ? ">" : ">=";
    out.push({ zod: `.${method}(${b.value}, ${zodError(message)})`, value: `value ${test} ${num(b.value)}`, message, side, inclusive: b.inclusive, bound: b.value });
  }
  return out;
}

export function numberZod(f: ModelField): string {
  let s = typedZod(f, "number");
  if (f.type === "integer") s += `.int(${zodError(msg.wrongType(f))})`;
  for (const c of boundChecks(f)) s += c.zod;
  return s;
}

/** The same checks as Python steps. */
export function numberSteps(f: ModelField): PyStep[] {
  const steps: PyStep[] = [{ when: "not rules.is_number(value)", message: msg.wrongType(f) }];
  if (f.type === "integer") steps.push({ when: "not rules.is_safe_integer(value)", message: msg.wrongType(f) });
  for (const c of boundChecks(f)) steps.push({ when: c.value, message: c.message });
  return steps;
}

/** The named CHECKs of a number: the spec's bounds (an integer's 32-bit clamp is the column type's job). */
export function numberLimits(f: ModelField): SqlLimit[] {
  const bounds = numberBounds(f);
  const out: SqlLimit[] = [];
  for (const side of ["lower", "upper"] as const) {
    const b = bounds[side];
    if (!b || b.implicit) continue;
    const message = msg.boundMessage(f, side, bounds);
    out.push(
      side === "lower"
        ? { rule: b.inclusive ? "min" : "xmin", op: b.inclusive ? ">=" : ">", value: b.value, message }
        : { rule: b.inclusive ? "max" : "xmax", op: b.inclusive ? "<=" : "<", value: b.value, message },
    );
  }
  return out;
}

/**
 * The expression of a number's sample value in a test (the same text in TypeScript and Python), where `n` counts the
 * calls for the resource: its min kept within its range (and its counters' bounds); a unique value differs per call.
 */
export function numberSample(f: ModelField, r: ModelResource): string {
  const fixed = compareSamples(r).get(f.name);
  if (fixed !== undefined) return num(fixed);
  const { lo, hi } = sampleRange(f, r);
  const start = Math.min(Math.max(f.min ?? 1, lo), hi);
  if (!f.unique) return num(start);
  if (f.type === "integer") return `${num(lo)} + ((${num(start - lo)} + n) % ${num(hi - lo + 1)})`;
  if (Number.isFinite(lo) && Number.isFinite(hi)) return `${num(lo)} + ${num(hi - lo)} * (n / (n + 1))`;
  if (Number.isFinite(hi)) return `${num(hi)} - n`;
  return `${num(start)} + n`;
}

/** A number's sample as data: its min (1 when the min is 0 or unset) kept within its range, whole for an integer. */
export function numberSampleValue(f: ModelField, r?: ModelResource): number {
  const fixed = r ? compareSamples(r).get(f.name) : undefined;
  if (fixed !== undefined) return fixed;
  const { lo, hi } = fieldRange(f);
  // A min of 0 often stands for "more than nothing", which an app may enforce as > 0: take 1 instead.
  const preferred = f.min === undefined || f.min === 0 ? 1 : f.type === "integer" ? Math.ceil(f.min) : f.min;
  return Math.min(Math.max(preferred, lo), hi);
}

/** A value just outside each of the spec's bounds, and what the test says it is rejecting. */
export function numberRejections(f: ModelField): Rejection[] {
  const out: Rejection[] = [];
  const own: [string, number | undefined, number][] = [
    ["min", f.min, (f.min ?? 0) - 1],
    ["exclusiveMin", f.exclusiveMin, f.exclusiveMin ?? 0],
    ["max", f.max, (f.max ?? 0) + 1],
    ["exclusiveMax", f.exclusiveMax, f.exclusiveMax ?? 0],
  ];
  for (const [rule, bound, value] of own) {
    if (bound === undefined) continue;
    out.push({ family: "limits", title: `${f.name} rejects ${value} for ${rule} ${bound}`, values: [value] });
  }
  return out;
}

export const numberKind: FieldKind = {
  id: "number",
  range: "number",
  zod: numberZod,
  types: { drizzle: "doublePrecision", sqlalchemy: "Float", python: "float" },
  limits: numberLimits,
  python: (f) => ({ returns: "int | float", doc: `${f.name}: the TypeScript app's rules, first failing first.`, steps: numberSteps(f), ret: f.type === "integer" ? "rules.whole(value)" : "value" }),
  control: (f) => f.type,
  sampleTs: numberSample,
  samplePy: numberSample,
  sampleValue: (f, _n, r) => numberSampleValue(f, r),
  rejections: numberRejections,
};
