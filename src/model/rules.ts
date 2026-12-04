// The business rules of Phase 2 (unique together, no overlap, record numbers, archive, capacity, monotonic, user fields),
// resolved against a resource's fields: the one place both backends, the tests and the UI read them from, as compare.ts
// is for `compare`. Pure; the validators (src/http/validate-rules.ts) have already refused what cannot be resolved.
import type { Capacity, Monotonic, NoOverlap, NumberRule, UniqueRule, Where } from "../http/spec";
import { columnOf, label, snake } from "../shared/naming";
import type { ModelField, ModelResource } from "./api-model";
import { article, fieldLabel, lower, singular } from "./messages";

/** The columns of a resource a rule may name: client fields, refs and the ones the server sets. */
const find = (r: ModelResource, name: string): ModelField | undefined => [...r.allFields, ...r.serverFields].find((f) => f.name === name);

/** The longest name Postgres keeps for an index. */
const MAX_NAME = 63;

/** `a, b and c`. */
const and = (xs: string[]): string => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

// ---------------------------------------------------------------- record numbers

export type PatternPart = { lit: string } | { year: 4 | 2 } | { seq: number };

/** The characters a pattern may hold besides its tokens. */
const PATTERN_LITERAL = /^[A-Za-z0-9 _./#-]*$/;

/** A pattern's parts, or a message saying what is wrong with it. */
export function parsePattern(pattern: string): PatternPart[] | string {
  const parts: PatternPart[] = [];
  let seqs = 0;
  let years = 0;
  for (const piece of pattern.split(/(\{[^{}]*\})/)) {
    if (piece === "") continue;
    const token = /^\{(YYYY|YY|N+)\}$/.exec(piece);
    if (token) {
      const t = token[1]!;
      if (t === "YYYY" || t === "YY") {
        years++;
        parts.push({ year: t === "YYYY" ? 4 : 2 });
      } else {
        seqs++;
        if (t.length > 9) return `the counter {${t}} is ${t.length} digits wide; at most 9`;
        parts.push({ seq: t.length });
      }
    } else if (piece.includes("{") || piece.includes("}")) {
      return `${JSON.stringify(piece)} is not a token; the tokens are {YYYY}, {YY} and {NNNN} (one N per digit of the counter)`;
    } else if (!PATTERN_LITERAL.test(piece)) {
      return `${JSON.stringify(piece)} holds a character a record number may not have; use letters, digits, space and _ . / # -`;
    } else parts.push({ lit: piece });
  }
  if (seqs !== 1) return `it needs exactly one counter such as {NNNN}; found ${seqs}`;
  if (years > 1) return `it has a year twice`;
  return parts;
}

/** The text a pattern makes for counter `n` in `year` (UTC). */
export function formatNumber(parts: PatternPart[], n: number, year: number): string {
  return parts
    .map((p) => ("lit" in p ? p.lit : "year" in p ? (p.year === 4 ? String(year).padStart(4, "0") : String(year % 100).padStart(2, "0")) : String(n).padStart(p.seq, "0")))
    .join("");
}

/** The regular expression (source) every number the pattern makes matches; the counter may outgrow its width. */
export function numberRegex(parts: PatternPart[]): string {
  const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  return `^${parts.map((p) => ("lit" in p ? esc(p.lit) : "year" in p ? `[0-9]{${p.year}}` : `[0-9]{${p.seq},}`)).join("")}$`;
}

export type NumberModel = {
  field: ModelField;
  pattern: string;
  parts: PatternPart[];
  /** Whether the counter starts again each year. */
  yearly: boolean;
  /** The counter's key: `<path>.<column>`; with `resetYearly` the year is added to it when a number is taken. */
  key: string;
};

/** The record number rule of a resource, resolved; undefined when it has none. */
export function numberRule(r: ModelResource): NumberModel | undefined {
  const rule = r.number as NumberRule | undefined;
  if (!rule) return undefined;
  const field = find(r, rule.field);
  const parts = parsePattern(rule.pattern);
  if (!field || typeof parts === "string") return undefined;
  return { field, pattern: rule.pattern, parts, yearly: rule.resetYearly === true, key: `${r.path}.${snake(field.name)}` };
}

// ---------------------------------------------------------------- unique together

export type UniqueModel = {
  /** 1-based position among the resource's unique rules. */
  n: number;
  fields: ModelField[];
  /** Whether the key's text fields are compared without case. */
  ignoreCase: boolean;
  /** The key fields that are lower-cased: text (no values, no date, not a ref), when `ignoreCase`. */
  folded: ModelField[];
  where?: Where;
  /** The database index's name. */
  name: string;
  message: string;
  /** From `unique: true` with `ignoreCase` on one field, not from the resource's `unique`. */
  fromField: boolean;
};

/** Whether a key field is text that `ignoreCase` lower-cases. */
const isText = (f: ModelField): boolean => f.type === "string" && f.values === undefined && f.format !== "date" && f.isRef === undefined;

/** `A booking with this room and day already exists`. */
export function uniqueTogetherMessage(r: Pick<ModelResource, "name">, fields: Pick<ModelField, "name" | "label" | "isRef">[]): string {
  const noun = singular(r);
  const a = article(noun);
  return `${a.charAt(0).toUpperCase()}${a.slice(1)} ${noun} with this ${and(fields.map((f) => lower(fieldLabel(f))))} already exists`;
}

/**
 * Every unique-together rule of the resource: the entries of `unique`, then each field with `unique` and `ignoreCase`
 * (the rest of the single-field unique fields stay column constraints). `sqlName` is the table's SQL name, for the index names.
 */
export function uniqueRules(r: ModelResource, sqlName: string): UniqueModel[] {
  const out: UniqueModel[] = [];
  const taken = new Set<string>();
  const add = (fields: ModelField[], o: { where?: Where; ignoreCase: boolean; name?: string; message?: string; fromField: boolean }): void => {
    const n = out.length + 1;
    const cols = fields.map((f) => columnOf(f));
    let name = o.name ?? `${sqlName}_${cols.join("_")}_uq`;
    if (name.length > MAX_NAME) name = `${sqlName}_uq_${n}`.slice(0, MAX_NAME);
    while (taken.has(name)) name = `${name}_${n}`.slice(0, MAX_NAME);
    taken.add(name);
    out.push({
      n,
      fields,
      ignoreCase: o.ignoreCase,
      folded: o.ignoreCase ? fields.filter(isText) : [],
      where: o.where,
      name,
      message: o.message ?? uniqueTogetherMessage(r, fields),
      fromField: o.fromField,
    });
  };
  for (const entry of (r.unique ?? []) as UniqueRule[]) {
    const spec = Array.isArray(entry) ? { fields: entry } : entry;
    const fields = spec.fields.map((name) => find(r, name)).filter((f): f is ModelField => f !== undefined);
    if (fields.length !== spec.fields.length) continue;
    const o: Exclude<UniqueRule, string[]> = Array.isArray(entry) ? { fields: entry } : entry;
    add(fields, { where: o.where, ignoreCase: o.ignoreCase === true, name: o.name, message: o.message, fromField: false });
  }
  for (const f of r.allFields.filter((x) => x.unique && x.ignoreCase)) add([f], { ignoreCase: true, fromField: true });
  return out;
}

// ---------------------------------------------------------------- no overlap

export type OverlapModel = {
  n: number;
  start: ModelField;
  end: ModelField;
  per: ModelField[];
  where?: Where;
  message: string;
};

/** Every no-overlap rule of the resource, resolved. */
export function overlapRules(r: ModelResource): OverlapModel[] {
  const raw = r.noOverlap === undefined ? [] : Array.isArray(r.noOverlap) ? r.noOverlap : [r.noOverlap];
  const out: OverlapModel[] = [];
  (raw as NoOverlap[]).forEach((rule, i) => {
    const start = find(r, rule.start);
    const end = find(r, rule.end);
    const per = (rule.per ?? []).map((name) => find(r, name));
    if (!start || !end || per.some((f) => f === undefined)) return;
    const noun = singular(r);
    const who = per.length ? ` for the same ${and((per as ModelField[]).map((f) => lower(fieldLabel(f))))}` : "";
    out.push({ n: i + 1, start, end, per: per as ModelField[], where: rule.where, message: rule.message ?? `This ${noun} overlaps another ${noun}${who}` });
  });
  return out;
}

// ---------------------------------------------------------------- capacity

export type CapacityModel = {
  n: number;
  op: "count" | "sum" | "each";
  per: ModelField;
  /** The summed or checked field of this resource. */
  field?: ModelField;
  /** A fixed limit, or the parent resource and its field. */
  max: number | { resource: string; field: string };
  where?: Where;
  /** With `{max}` and `{total}` in it for the generated route to fill in. */
  message: string;
};

/** Every capacity rule of the resource, resolved. */
export function capacityRules(r: ModelResource): CapacityModel[] {
  const out: CapacityModel[] = [];
  ((r.capacity ?? []) as Capacity[]).forEach((rule, i) => {
    const per = find(r, rule.per);
    const field = rule.sum !== undefined ? find(r, rule.sum) : rule.each !== undefined ? find(r, rule.each) : undefined;
    if (!per || ((rule.sum !== undefined || rule.each !== undefined) && !field)) return;
    const op = rule.sum !== undefined ? "sum" : rule.each !== undefined ? "each" : "count";
    const max = typeof rule.max === "number" ? rule.max : { resource: per.isRef?.resource ?? "", field: rule.max.parent };
    const noun = lower(fieldLabel(per));
    const L = field ? fieldLabel(field) : "";
    const plural = lower(label(r.path));
    const message =
      rule.message ??
      (op === "count"
        ? `${fieldLabel(per)} can have at most {max} ${plural}`
        : op === "sum"
          ? `${L} would add up to {total}, more than the {max} this ${noun} allows`
          : `${L} can be at most {max} for this ${noun}`);
    out.push({ n: i + 1, op, per, field, max, where: rule.where, message });
  });
  return out;
}

// ---------------------------------------------------------------- monotonic

export type MonotonicModel = {
  n: number;
  field: ModelField;
  per: ModelField[];
  /** The ordering field; undefined: the rows' creation order. */
  by?: ModelField;
  strict: boolean;
  /** With `{previous}` for the lower side, `{next}` for the upper. */
  low: string;
  high: string;
};

/** Every monotonic rule of the resource, resolved. */
export function monotonicRules(r: ModelResource): MonotonicModel[] {
  const out: MonotonicModel[] = [];
  ((r.monotonic ?? []) as Monotonic[]).forEach((rule, i) => {
    const field = find(r, rule.field);
    const per = (rule.per ?? []).map((name) => find(r, name));
    const by = rule.by === undefined ? undefined : find(r, rule.by);
    if (!field || per.some((f) => f === undefined) || (rule.by !== undefined && !by)) return;
    const L = fieldLabel(field);
    const strict = rule.strict === true;
    out.push({
      n: i + 1,
      field,
      per: per as ModelField[],
      by,
      strict,
      low: rule.message ?? (strict ? `${L} must be higher than the one before it ({previous})` : `${L} can't be lower than the one before it ({previous})`),
      high: rule.message ?? (strict ? `${L} must be lower than the one after it ({next})` : `${L} can't be higher than the one after it ({next})`),
    });
  });
  return out;
}

// ---------------------------------------------------------------- archive and user fields

/** The words of the archive: refusals in the resource's own nouns. */
export function archiveMessages(r: Pick<ModelResource, "name" | "path">): { archived: string; already: string; not: string; filter: string } {
  const noun = singular(r);
  return {
    archived: `This ${noun} is archived, so it can't be changed. Restore it first`,
    already: `This ${noun} is already archived`,
    not: `This ${noun} is not archived`,
    filter: `archived must be true, false or all`,
  };
}

/** What is said when a child is added to an archived parent. */
export const archivedParentMessage = (parent: Pick<ModelResource, "name">, child: Pick<ModelResource, "path">): string =>
  `This ${singular(parent)} is archived; restore it before adding ${lower(label(child.path))}`;

/** The resource's fields that hold a signed-in user's id. */
export const userFields = (r: ModelResource): ModelField[] => r.allFields.filter((f) => f.user === true);

/** Whether the resource has a rule that is checked after a write, inside its transaction. */
export const hasWriteChecks = (r: ModelResource): boolean => overlapRules(r).length + capacityRules(r).length + monotonicRules(r).length > 0;

/**
 * Whether two rows of the resource can be made by one test: false when a unique-together rule only has fields that
 * every sample row repeats (refs, values, booleans), so a second row would be a duplicate.
 */
export function rulesHoldTwo(r: ModelResource): boolean {
  return uniqueRules(r, "t")
    .filter((u) => u.where === undefined)
    .every((u) => u.fields.some((f) => !f.isRef && !f.values && f.type !== "boolean"));
}
