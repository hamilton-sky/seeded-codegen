// The number kind: a double (Postgres double precision, SQLite float). The integer kind shares its checks.
import { num } from "../../shared/literals";
import type { ModelField } from "../api-model";
import { bounds, type FieldKind, type PyStep, type SqlLimit, typedZod, zodError } from "../kind-support";
import { sampleRange } from "../sampling";

/** `.min` and `.max` on a zod number, from the field's bounds (an integer's are clamped to 32 bits). */
export function numberZod(f: ModelField): string {
  const n = f.name;
  let s = typedZod(f, "number", "must be a number");
  if (f.type === "integer") s += `.int(${zodError(`${n} must be an integer`)})`;
  const { min, max } = bounds(f);
  if (min !== undefined) s += `.min(${min}, ${zodError(`${n} must be at least ${min}`)})`;
  if (max !== undefined) s += `.max(${max}, ${zodError(`${n} must be at most ${max}`)})`;
  return s;
}

/** The same checks as Python steps. */
export function numberSteps(f: ModelField): PyStep[] {
  const n = f.name;
  const steps: PyStep[] = [{ when: "not rules.is_number(value)", message: `${n} must be a number` }];
  if (f.type === "integer") steps.push({ when: "not rules.is_safe_integer(value)", message: `${n} must be an integer` });
  const { min, max } = bounds(f);
  if (min !== undefined) steps.push({ when: `value < ${num(min)}`, message: `${n} must be at least ${min}` });
  if (max !== undefined) steps.push({ when: `value > ${num(max)}`, message: `${n} must be at most ${max}` });
  return steps;
}

/** The named CHECKs of a number: its own min and max (not the integer clamp, which the type holds). */
export function numberLimits(f: ModelField): SqlLimit[] {
  return [
    ...(f.min !== undefined ? [{ rule: "min", op: ">=" as const, value: f.min }] : []),
    ...(f.max !== undefined ? [{ rule: "max", op: "<=" as const, value: f.max }] : []),
  ];
}

/**
 * The expression of a number's sample value in a test (the same text in TypeScript and Python), where `n` counts the
 * calls for the resource: its min kept within its range (and its counters' bounds); a unique value differs per call.
 */
export function numberSample(f: ModelField, r: Parameters<typeof sampleRange>[1]): string {
  const { lo, hi } = sampleRange(f, r);
  const start = Math.min(Math.max(f.min ?? 1, lo), hi);
  if (!f.unique) return num(start);
  if (f.type === "integer") return `${num(lo)} + ((${num(start - lo)} + n) % ${num(hi - lo + 1)})`;
  if (Number.isFinite(lo) && Number.isFinite(hi)) return `${num(lo)} + ${num(hi - lo)} * (n / (n + 1))`;
  if (Number.isFinite(hi)) return `${num(hi)} - n`;
  return `${num(start)} + n`;
}

/** A number's sample as data: its min (1 when the min is 0 or unset) kept within max, whole for an integer. */
export function numberSampleValue(f: ModelField): number {
  const whole = f.type === "integer";
  // A min of 0 often stands for "more than nothing", which an app may enforce as > 0: take 1 instead.
  let v = f.min === undefined || f.min === 0 ? 1 : whole ? Math.ceil(f.min) : f.min;
  if (f.max !== undefined && v > f.max) v = whole ? Math.floor(f.max) : f.max;
  return v;
}

export const numberKind: FieldKind = {
  id: "number",
  zod: numberZod,
  types: { drizzle: "doublePrecision", sqlalchemy: "Float", python: "float" },
  limits: numberLimits,
  python: (f) => ({ returns: "int | float", doc: `${f.name}: the TypeScript app's rules, first failing first.`, steps: numberSteps(f), ret: f.type === "integer" ? "rules.whole(value)" : "value" }),
  control: (f) => f.type,
  sampleTs: numberSample,
  samplePy: numberSample,
  sampleValue: (f) => numberSampleValue(f),
  rejections: () => [],
};
