// What a test or a screenshot may use as a number field's value: the field's range, narrowed to its counters', and
// whether a unique field can hold two rows. Pure, shared by both backends' test renderers and the UI samples.
import { INT_MAX, INT_MIN } from "../shared/constants";
import type { ModelField, ModelResource } from "./api-model";
import { compareRules, holds } from "./compare";

type Counter = ModelResource["counters"][number];

/** The bounds a counter's route uses: its floor and ceiling, else the field's own, never outside 32 bits. */
export function counterBounds(c: Counter, f: ModelField): { floor: number; ceiling: number } {
  return { floor: Math.max(c.floor ?? f.min ?? INT_MIN, INT_MIN), ceiling: Math.min(c.ceiling ?? f.max ?? INT_MAX, INT_MAX) };
}

/**
 * The values a number field accepts, for sampling: its bounds, an exclusive one moved inside by up to 1 (half the
 * distance when the other side is near), for integers whole numbers within int32.
 */
export function fieldRange(f: ModelField): { lo: number; hi: number } {
  if (f.type === "integer") {
    const lo = f.exclusiveMin !== undefined ? Math.floor(f.exclusiveMin) + 1 : Math.ceil(f.min ?? INT_MIN);
    const hi = f.exclusiveMax !== undefined ? Math.ceil(f.exclusiveMax) - 1 : Math.floor(f.max ?? INT_MAX);
    return { lo: Math.max(lo, INT_MIN), hi: Math.min(hi, INT_MAX) };
  }
  const upper = f.max ?? f.exclusiveMax ?? Infinity;
  const lower = f.min ?? f.exclusiveMin ?? -Infinity;
  const lo = f.exclusiveMin !== undefined ? f.exclusiveMin + Math.min(1, (upper - f.exclusiveMin) / 2) : (f.min ?? -Infinity);
  const hi = f.exclusiveMax !== undefined ? f.exclusiveMax - Math.min(1, (f.exclusiveMax - Math.max(lo, lower)) / 2) : (f.max ?? Infinity);
  return { lo, hi };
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


/** Candidate values for a number field, in the order a sample would like them: its sample start, then its edges. */
function candidates(f: ModelField, r: ModelResource): number[] {
  const { lo, hi } = sampleRange(f, r);
  const start = Math.min(Math.max(f.min ?? 1, lo), hi);
  const raw = [start, start + 1, start + 2, lo, lo + 1, lo + 2, hi, hi - 1, hi - 2, (lo + hi) / 2];
  const whole = f.type === "integer";
  return [...new Set(raw)].filter((v) => Number.isFinite(v) && v >= lo && v <= hi && (!whole || Number.isInteger(v)));
}

/**
 * Fixed sample values for the number fields a `compare` rule ties together, so a sample row satisfies every rule
 * (`quantity > minimum`): the first candidates, in sample order, that hold for each rule in turn. A field that is
 * unique, or that no candidate fits, is left to its ordinary sample. Date fields need none (see dateIndex).
 */
export function compareSamples(r: ModelResource): Map<string, number> {
  const fixed = new Map<string, number>();
  for (const rule of compareRules(r).filter((x) => x.kind === "number")) {
    const { left, right } = rule;
    if (left.unique || right.unique) continue;
    const ls = fixed.has(left.name) ? [fixed.get(left.name)!] : candidates(left, r);
    const rs = fixed.has(right.name) ? [fixed.get(right.name)!] : candidates(right, r);
    const pick = ls.flatMap((a) => rs.map((b) => [a, b] as const)).find(([a, b]) => holds(rule.op, a, b));
    if (pick) {
      fixed.set(left.name, pick[0]);
      fixed.set(right.name, pick[1]);
    }
  }
  return fixed;
}

/**
 * A date field's index among the resource's dates: where its sample sits in 2030-01-01 + n × K + i days. In
 * declaration order, unless `compare` rules say one date comes after another: then the dates are ordered by them, so
 * every sample row satisfies the rules.
 */
export const dateIndex = (f: ModelField, r: ModelResource): number => orderedIndex(f, dateFields(r), "date", r);

/** The resource's `type: "datetime"` fields, in declaration order. */
export const datetimeFields = (r: ModelResource): ModelField[] => r.allFields.filter((f) => f.type === "datetime");

/** A datetime field's index among the resource's datetimes, ordered as dateIndex orders dates. */
export const datetimeIndex = (f: ModelField, r: ModelResource): number => orderedIndex(f, datetimeFields(r), "datetime", r);

function orderedIndex(f: ModelField, dates: ModelField[], kind: "date" | "datetime", r: ModelResource): number {
  const rules = compareRules(r).filter((x) => x.kind === kind && x.op !== "ne");
  if (!rules.length) return dates.indexOf(f);
  // before.get(a) = the dates that must come earlier than a.
  const before = new Map<string, Set<string>>(dates.map((d) => [d.name, new Set<string>()]));
  for (const x of rules) {
    const [early, late] = x.op === "lt" || x.op === "lte" ? [x.left, x.right] : [x.right, x.left];
    before.get(late.name)!.add(early.name);
  }
  const order: string[] = [];
  const left = new Set(dates.map((d) => d.name));
  while (left.size) {
    const next = dates.find((d) => left.has(d.name) && [...before.get(d.name)!].every((e) => !left.has(e))) ?? dates.find((d) => left.has(d.name))!;
    order.push(next.name);
    left.delete(next.name);
  }
  return order.indexOf(f.name);
}

/** A value a test writes into a field: text, a number, or a copy of another field of the row the test made. */
export type Literal = string | number | { copy: string };

/** What a test sends to break one `compare` rule: a whole body's two fields, and one field patched against the stored row. */
export type Violation = { create: [Literal, Literal]; patch?: { field: string; value: Literal } };

const EARLY = "1999-01-01";
const LATE = "2999-12-31";
/** The same two days as instants, for the datetime rules. */
const EARLY_AT = "1999-01-01T00:00:00.000Z";
const LATE_AT = "2999-12-31T00:00:00.000Z";

/** The number a field's sample rows hold, when every row holds the same (not unique): see numberSample. */
function storedNumber(f: ModelField, r: ModelResource): number | undefined {
  if (f.unique) return undefined;
  const fixed = compareSamples(r).get(f.name);
  if (fixed !== undefined) return fixed;
  const { lo, hi } = sampleRange(f, r);
  return Math.min(Math.max(f.min ?? 1, lo), hi);
}

/**
 * Values that break `rule`, each one valid for its own field: for dates, extremes either side of every sample date (and
 * a copy of the other side for `ne`); for numbers, candidates that fail the rule (undefined when there are none). The
 * PATCH variant changes one side against the other as the sample rows hold it, and prefers the left side (an immutable
 * field cannot be patched).
 */
export function violation(rule: ReturnType<typeof compareRules>[number], r: ModelResource): Violation | undefined {
  const { left, right, op } = rule;
  const patchable = !left.immutable ? left : !right.immutable ? right : undefined;
  if (rule.kind === "number") {
    const ls = candidates(left, r);
    const rs = candidates(right, r);
    const create = ls.flatMap((a) => rs.map((b) => [a, b] as [number, number])).find(([a, b]) => !holds(op, a, b));
    if (!create) return undefined;
    const storedL = storedNumber(left, r);
    const storedR = storedNumber(right, r);
    let patch: Violation["patch"];
    if (patchable === left && storedR !== undefined) {
      const a = ls.find((v) => !holds(op, v, storedR));
      if (a !== undefined) patch = { field: left.name, value: a };
    } else if (patchable === right && storedL !== undefined) {
      const b = rs.find((v) => !holds(op, storedL, v));
      if (b !== undefined) patch = { field: right.name, value: b };
    }
    return { create, patch };
  }
  const at = rule.kind === "datetime";
  const same = at ? "2030-06-01T00:00:00.000Z" : rule.kind === "date" ? "2030-06-01" : left.format === "email" ? "same@example.com" : "same";
  if (op === "ne") return { create: [same, same], patch: patchable ? { field: patchable.name, value: { copy: (patchable === left ? right : left).name } } : undefined };
  // lt and lte want the left side earlier (smaller); gt and gte, later.
  const wantsSmaller = op === "lt" || op === "lte";
  const small = at ? "2030-06-01T00:00:00.000Z" : rule.kind === "date" ? "2030-06-01" : "a";
  const large = at ? "2030-06-02T00:00:00.000Z" : rule.kind === "date" ? "2030-06-02" : "b";
  if (rule.kind === "text") return undefined;
  const create: [Literal, Literal] = wantsSmaller ? [large, small] : [small, large];
  const [early, late] = at ? [EARLY_AT, LATE_AT] : [EARLY, LATE];
  const toBreak = patchable === left ? (wantsSmaller ? late : early) : wantsSmaller ? early : late;
  return { create, patch: patchable ? { field: patchable.name, value: toBreak } : undefined };
}
