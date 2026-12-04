// The house stack's limits and labels: `exclusiveMin`, `exclusiveMax`, `minLength`, `maxLength`, `label` on a field, and
// `compare` on a resource (rules between two fields). One of HOUSE_VALIDATORS (src/http/spec.ts). Tolerates any shape
// (a message, never a crash); messages are written for the model to read and fix.
import type { ApiSpec, Field, Resource } from "./spec";

/** The most characters any text may be limited to (a longer value belongs in a long-text field, which Phase 2 adds). */
export const MAX_LENGTH_LIMIT = 10000;
/** The longest a unique string may be: its value goes into a btree index (see the zod string schema). */
const UNIQUE_MAX = 800;
const OPS = ["lt", "lte", "gt", "gte", "ne"];

const isNumber = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The strictest value a number field's default must satisfy, as messages: empty when it does. */
function defaultErrors(at: string, f: Field): string[] {
  const d = f.default;
  if (typeof d === "number") {
    const bad: string[] = [];
    if (isNumber(f.exclusiveMin) && !(d > f.exclusiveMin)) bad.push(`exclusiveMin ${f.exclusiveMin}`);
    if (isNumber(f.exclusiveMax) && !(d < f.exclusiveMax)) bad.push(`exclusiveMax ${f.exclusiveMax}`);
    if (bad.length) return [`${at}: default ${d} breaks ${bad.join(" and ")}; give a default inside the limits.`];
  }
  if (typeof d === "string") {
    const bad: string[] = [];
    if (Number.isInteger(f.minLength) && d.length < f.minLength!) bad.push(`minLength ${f.minLength}`);
    if (Number.isInteger(f.maxLength) && d.length > f.maxLength!) bad.push(`maxLength ${f.maxLength}`);
    if (bad.length) return [`${at}: default ${JSON.stringify(d)} breaks ${bad.join(" and ")}; give a default inside the limits.`];
  }
  return [];
}

/** The limits of one field. */
function fieldLimitErrors(r: Resource, f: Field): string[] {
  const at = `${r.name}.${f.name}`;
  const raw = f as unknown as Record<string, unknown>;
  const errors: string[] = [];
  const numeric = f.type === "number" || f.type === "integer" || f.type === "percent" || f.type === "money";
  // Phase 2's kinds check their own bounds (validate-kinds.ts).
  const ownBounds = f.type === "percent" || f.type === "money";
  const text = f.type === "string" || f.type === "text" || f.type === "url";

  if (raw.label !== undefined) {
    if (typeof raw.label !== "string" || !raw.label.trim() || raw.label.length > 60 || raw.label.includes("\n"))
      errors.push(`${at}: label must be 1 to 60 characters of text on one line; got ${JSON.stringify(raw.label)}.`);
  }

  for (const key of ["exclusiveMin", "exclusiveMax"]) {
    if (raw[key] === undefined) continue;
    if (!numeric) errors.push(`${at}: ${key} only applies to number or integer fields.`);
    else if (!isNumber(raw[key])) errors.push(`${at}: ${key} must be a number; got ${JSON.stringify(raw[key])}.`);
  }
  if (numeric && !ownBounds && raw.min !== undefined && raw.exclusiveMin !== undefined) errors.push(`${at}: use either min or exclusiveMin, not both.`);
  if (numeric && !ownBounds && raw.max !== undefined && raw.exclusiveMax !== undefined) errors.push(`${at}: use either max or exclusiveMax, not both.`);
  if (numeric && !ownBounds && !errors.length) {
    // The lowest and highest value that is allowed: is there one?
    const lo = isNumber(f.min) ? { v: f.min, inc: true } : isNumber(f.exclusiveMin) ? { v: f.exclusiveMin, inc: false } : undefined;
    const hi = isNumber(f.max) ? { v: f.max, inc: true } : isNumber(f.exclusiveMax) ? { v: f.exclusiveMax, inc: false } : undefined;
    if (lo && hi && (f.exclusiveMin !== undefined || f.exclusiveMax !== undefined)) {
      const first = f.type === "integer" ? (lo.inc ? Math.ceil(lo.v) : Math.floor(lo.v) + 1) : lo.v;
      const last = f.type === "integer" ? (hi.inc ? Math.floor(hi.v) : Math.ceil(hi.v) - 1) : hi.v;
      const empty = f.type === "integer" ? first > last : lo.v > hi.v || (lo.v === hi.v && !(lo.inc && hi.inc));
      if (empty) errors.push(`${at}: no ${f.type} is ${lo.inc ? "at least" : "more than"} ${lo.v} and ${hi.inc ? "at most" : "less than"} ${hi.v}; widen the limits.`);
    }
    errors.push(...defaultErrors(at, f));
  }

  for (const key of ["minLength", "maxLength"]) {
    const value = raw[key];
    if (value === undefined) continue;
    if (!text) {
      if (f.type !== "phone" && f.type !== "datetime") errors.push(`${at}: ${key} only applies to string fields (and to text and url fields).`);
      continue;
    }
    if (raw.values !== undefined) errors.push(`${at}: ${key} does not apply to a field with values; the values fix the length.`);
    else if (raw.format === "date") errors.push(`${at}: ${key} does not apply to a date.`);
    if (!Number.isInteger(value) || (value as number) < (key === "minLength" ? 0 : 1) || (value as number) > MAX_LENGTH_LIMIT)
      errors.push(`${at}: ${key} must be a whole number from ${key === "minLength" ? 0 : 1} to ${MAX_LENGTH_LIMIT}; got ${JSON.stringify(value)}.`);
  }
  if (Number.isInteger(f.minLength) && Number.isInteger(f.maxLength) && f.minLength! > f.maxLength!)
    errors.push(`${at}: minLength ${f.minLength} is greater than maxLength ${f.maxLength}.`);
  if (f.unique && Number.isInteger(f.maxLength) && f.maxLength! > UNIQUE_MAX)
    errors.push(`${at}: a unique field is indexed, so maxLength can be at most ${UNIQUE_MAX}; got ${f.maxLength}.`);
  if (f.unique && Number.isInteger(f.minLength) && f.minLength! > UNIQUE_MAX) errors.push(`${at}: a unique field holds at most ${UNIQUE_MAX} characters; minLength ${f.minLength} cannot be met.`);
  if (!errors.length && text) errors.push(...defaultErrors(at, f));
  return errors;
}

/** The kind of value a compare side holds: `number`, `date` or `text`; undefined when it cannot be compared. */
function sideKind(f: Field | undefined): "number" | "date" | "datetime" | "text" | undefined {
  if (!f || (f as unknown as { values?: unknown }).values !== undefined) return undefined;
  if (f.type === "number" || f.type === "integer" || f.type === "percent") return "number";
  if (f.type === "datetime") return "datetime";
  if (f.type === "string") return f.format === "date" ? "date" : f.format === "email" || f.format === undefined ? "text" : undefined;
  return undefined;
}

/** `compare`: each rule names two fields of the resource that can be compared. */
function compareErrors(r: Resource, serverSet: Set<string>): string[] {
  const raw = (r as unknown as { compare?: unknown }).compare;
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return [`${r.name}.compare must be an array of { left, op, right } rules.`];
  const errors: string[] = [];
  const fields = new Map((Array.isArray(r.fields) ? r.fields : []).map((f) => [f.name, f]));
  if (raw.length > 10) errors.push(`${r.name}.compare has ${raw.length} rules; at most 10.`);
  raw.forEach((rule: unknown, i: number) => {
    const at = `${r.name}.compare[${i}]`;
    if (!isObject(rule)) return void errors.push(`${at} must be an object { left, op, right }.`);
    const unknown = Object.keys(rule).filter((k) => !["left", "op", "right", "message"].includes(k));
    if (unknown.length) errors.push(`${at}: unknown ${unknown.length > 1 ? "keys" : "key"} ${unknown.join(", ")}; a rule has left, op, right and message.`);
    if (typeof rule.op !== "string" || !OPS.includes(rule.op)) errors.push(`${at}: op must be one of ${OPS.join(", ")}; got ${JSON.stringify(rule.op)}.`);
    if (rule.message !== undefined && (typeof rule.message !== "string" || !rule.message.trim())) errors.push(`${at}: message must be a non-empty string.`);
    const sides: (Field | undefined)[] = [];
    for (const key of ["left", "right"] as const) {
      const name = rule[key];
      if (typeof name !== "string") {
        errors.push(`${at}: ${key} must be a field name.`);
        sides.push(undefined);
        continue;
      }
      const f = fields.get(name);
      if (!f) errors.push(`${at}: ${key} "${name}" is not a field of ${r.name}. Fields: ${[...fields.keys()].join(", ")}.`);
      else if (serverSet.has(name)) errors.push(`${at}: ${key} "${name}" is set by the server, so a client cannot break the rule; compare fields a client sends.`);
      sides.push(f && !serverSet.has(name) ? f : undefined);
    }
    if (rule.left !== undefined && rule.left === rule.right) errors.push(`${at}: left and right are both "${String(rule.left)}"; a field cannot be compared with itself.`);
    const [l, rt] = sides;
    if (l && rt && rule.left !== rule.right) {
      const lk = sideKind(l);
      const rk = sideKind(rt);
      if (lk === undefined || rk === undefined || lk !== rk) {
        errors.push(`${at}: ${l.name} (${lk ?? "not comparable"}) and ${rt.name} (${rk ?? "not comparable"}) must both be numbers or both be dates, or both be datetimes.`);
      } else if (lk === "text" && rule.op !== "ne") {
        errors.push(`${at}: texts can only be compared with op "ne"; use numbers or dates for ${String(rule.op)}.`);
      }
    }
  });
  return errors;
}

/** The limits, labels and compare rules of every resource. */
export function limitErrors(spec: ApiSpec): string[] {
  const errors: string[] = [];
  for (const r of spec.resources) {
    const fields = Array.isArray(r.fields) ? r.fields : [];
    for (const f of fields) errors.push(...fieldLimitErrors(r, f));
    const serverSet = new Set<string>([
      ...fields.filter((f) => f.readOnly).map((f) => f.name),
      ...(r.stateMachine ? [r.stateMachine.field] : []),
      ...(Array.isArray(r.computed) ? r.computed.map((c) => c.name) : []),
    ]);
    errors.push(...compareErrors(r, serverSet));
  }
  return errors;
}

