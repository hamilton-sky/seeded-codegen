// What a test or a screenshot may use as a number field's value: the field's range, narrowed to its counters', and
// whether a unique field can hold two rows. Pure, shared by both backends' test renderers and the UI samples.
import { INT_MAX, INT_MIN } from "../shared/constants";
import type { ModelField, ModelResource } from "./api-model";

type Counter = ModelResource["counters"][number];

/** The bounds a counter's route uses: its floor and ceiling, else the field's own, never outside 32 bits. */
export function counterBounds(c: Counter, f: ModelField): { floor: number; ceiling: number } {
  return { floor: Math.max(c.floor ?? f.min ?? INT_MIN, INT_MIN), ceiling: Math.min(c.ceiling ?? f.max ?? INT_MAX, INT_MAX) };
}

/** The values a number field accepts: its min/max, for integers whole numbers within int32. */
export function fieldRange(f: ModelField): { lo: number; hi: number } {
  if (f.type === "integer") return { lo: Math.ceil(Math.max(f.min ?? INT_MIN, INT_MIN)), hi: Math.floor(Math.min(f.max ?? INT_MAX, INT_MAX)) };
  return { lo: f.min ?? -Infinity, hi: f.max ?? Infinity };
}

/** The values a counter step may land on: inside the counter's bounds and the field's own. */
export function stepRange(c: Counter, f: ModelField): { lo: number; hi: number } {
  const { floor, ceiling } = counterBounds(c, f);
  const { lo, hi } = fieldRange(f);
  return { lo: Math.max(Math.ceil(floor), lo), hi: Math.min(Math.floor(ceiling), hi) };
}

/** The sample value range of a number field: the field's range, narrowed to its counters' ranges when they overlap. */
export function sampleRange(f: ModelField, r: ModelResource): { lo: number; hi: number } {
  let { lo, hi } = fieldRange(f);
  for (const c of r.counters.filter((x) => x.field === f.name)) {
    const s = stepRange(c, f);
    const next = { lo: Math.max(lo, s.lo), hi: Math.min(hi, s.hi) };
    if (next.lo <= next.hi) ({ lo, hi } = next);
  }
  return { lo, hi };
}

/** Whether a unique field can hold two distinct values, so a test may create two rows of its resource. */
export function holdsTwo(f: ModelField, r: ModelResource): boolean {
  if (f.values) return f.values.length >= 2;
  if (f.type !== "integer" && f.type !== "number") return true;
  const { lo, hi } = sampleRange(f, r);
  return f.type === "integer" ? hi - lo >= 1 : lo < hi;
}

/** The resource's `format: "date"` fields, in declaration order. */
export const dateFields = (r: ModelResource): ModelField[] => r.allFields.filter((f) => f.type === "string" && f.format === "date");
