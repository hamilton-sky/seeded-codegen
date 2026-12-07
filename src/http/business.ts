// The house spec's business rules: state machines, read-only fields, computed fields, aggregates, ownership and
// permissions, jobs and webhooks (the types are in ./spec). This file checks them (messages are written for the model to
// read and fix) and holds what the renderers share: the formula parser and the names of a resource's rule-bearing parts.
// Tolerates any shape (a message, never a crash): build.ts runs it on whatever JSON the model wrote.
import { exportName } from "../shared/naming";
import { CURRENCIES, minorOf, normalizeDateTime, scaleOf } from "../model/formats";
import type { ApiSpec, AuthProvider, Condition, Resource, Where } from "./spec";
import { ruleFeatures } from "./rule-features";

/** The sign-in methods `auth.providers` takes. */
export const AUTH_PROVIDERS: readonly AuthProvider[] = ["password", "google"];
const NAME = /^[a-z][a-z0-9-]*$/;
const FIELD_NAME = /^[a-z][A-Za-z0-9]*$/;
const ENV_NAME = /^[A-Z][A-Z0-9_]*$/;
const RULE_WORDS = ["anyone", "user", "owner"] as const;
const OPERATIONS = ["create", "read", "update", "delete"] as const;
const AGGREGATE_OPS = ["count", "sum", "min", "max", "avg"] as const;
const CONDITION_KEYS = ["not", "in", "lt", "lte", "gt", "gte"] as const;
/** Duration units of a job's `every`, in milliseconds. */
const UNIT_MS: Record<string, number> = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 };

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isScalar = (v: unknown): v is string | number | boolean => typeof v === "string" || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v));
const list = (v: unknown): unknown[] | null => (Array.isArray(v) ? v : null);

/** The export a custom file gives a name (src/shared/naming.ts), re-exported for this module's callers. */
export { exportName };

/** A job's `every` in milliseconds ("30s", "5m", "1h", "1d"), or null when it is not one. */
export function everyMs(every: unknown): number | null {
  if (typeof every !== "string") return null;
  const m = /^([1-9][0-9]{0,4})([smhd])$/.exec(every);
  return m ? Number(m[1]) * UNIT_MS[m[2]!]! : null;
}

// ---------- formulas ----------

export type Formula = { kind: "num"; value: number } | { kind: "field"; name: string } | { kind: "op"; op: "+" | "-" | "*" | "/"; left: Formula; right: Formula } | { kind: "neg"; arg: Formula };

/** Parses a computed field's formula: names, numbers, + - * / and parentheses. Returns a message on a syntax error. */
export function parseFormula(text: string): Formula | string {
  const tokens = text.match(/\s+|[A-Za-z][A-Za-z0-9]*|\d+(?:\.\d+)?|[-+*/()]|./g) ?? [];
  const toks = tokens.filter((t) => !/^\s+$/.test(t));
  const bad = toks.find((t) => !/^([A-Za-z][A-Za-z0-9]*|\d+(?:\.\d+)?|[-+*/()])$/.test(t));
  if (bad !== undefined) return `the formula has ${JSON.stringify(bad)}; use field names, numbers, + - * / and parentheses`;
  let i = 0;
  const peek = (): string | undefined => toks[i];
  const expr = (): Formula | string => {
    let left = term();
    while (typeof left !== "string" && (peek() === "+" || peek() === "-")) {
      const op = toks[i++] as "+" | "-";
      const right = term();
      if (typeof right === "string") return right;
      left = { kind: "op", op, left, right };
    }
    return left;
  };
  const term = (): Formula | string => {
    let left = factor();
    while (typeof left !== "string" && (peek() === "*" || peek() === "/")) {
      const op = toks[i++] as "*" | "/";
      const right = factor();
      if (typeof right === "string") return right;
      left = { kind: "op", op, left, right };
    }
    return left;
  };
  const factor = (): Formula | string => {
    const t = toks[i++];
    if (t === undefined) return "the formula ends too early";
    if (t === "-") {
      const arg = factor();
      return typeof arg === "string" ? arg : { kind: "neg", arg };
    }
    if (t === "(") {
      const inner = expr();
      if (typeof inner === "string") return inner;
      if (toks[i++] !== ")") return "the formula has a ( without its )";
      return inner;
    }
    if (/^\d/.test(t)) return { kind: "num", value: Number(t) };
    if (/^[A-Za-z]/.test(t)) return { kind: "field", name: t };
    return `the formula has ${JSON.stringify(t)} where a name, a number or ( belongs`;
  };
  if (!toks.length) return "the formula is empty";
  const f = expr();
  if (typeof f === "string") return f;
  if (i < toks.length) return `the formula has ${JSON.stringify(toks[i])} where an operator or the end belongs`;
  return f;
}

/** The field names a formula uses. */
export function formulaFields(f: Formula): string[] {
  switch (f.kind) {
    case "num":
      return [];
    case "field":
      return [f.name];
    case "neg":
      return formulaFields(f.arg);
    case "op":
      return [...formulaFields(f.left), ...formulaFields(f.right)];
  }
}

/** Whether a formula divides anywhere. */
const divides = (f: Formula): boolean => (f.kind === "op" ? f.op === "/" || divides(f.left) || divides(f.right) : f.kind === "neg" ? divides(f.arg) : false);

/** The formula as SQL over quoted column names (`column(name)` gives each one's SQL). */
export function formulaSql(f: Formula, column: (name: string) => string): string {
  switch (f.kind) {
    case "num":
      return String(f.value);
    case "field":
      return column(f.name);
    case "neg":
      return `(-${formulaSql(f.arg, column)})`;
    case "op":
      return `(${formulaSql(f.left, column)} ${f.op} ${formulaSql(f.right, column)})`;
  }
}

/**
 * The Postgres type of a formula's value, as Postgres types the TypeScript app's generated column: an integer field
 * is int4 and a number field float8; a literal (as formulaSql writes it), with every minus before it folded in as
 * Postgres's parser folds it, is int4 when it is whole and fits 32 bits, int8 when it is whole and fits 64 (so
 * 2147483648 is int8 and -2147483648 int4), else numeric; a negated expression keeps its type; an operator takes the
 * wider of its two sides (int4 < int8 < numeric < float8).
 */
export type SqlNumberType = "int4" | "int8" | "numeric" | "float8";

const WIDTH: Record<SqlNumberType, number> = { int4: 0, int8: 1, numeric: 2, float8: 3 };

/** Whether an int4 or int8 value is outside its type (numeric and float8 values never are). */
const outside = (t: SqlNumberType, v: number): boolean =>
  t === "int4" ? v < -2147483648 || v > 2147483647 : t === "int8" ? v < -(2 ** 63) || v >= 2 ** 63 : false;

/** Thrown inside formulaFails where Postgres raises. */
class Refused extends Error {}

/** The value of a literal with the minuses before it folded in (one constant to Postgres), or undefined when the formula is not one. */
export const literal = (f: Formula): number | undefined => {
  if (f.kind === "num") return f.value;
  if (f.kind !== "neg") return undefined;
  const v = literal(f.arg);
  return v === undefined ? undefined : -v;
};

/** A literal's type, its minuses folded in: int4 when it is whole and fits 32 bits, int8 when it fits 64, else numeric. */
function literalType(value: number): SqlNumberType {
  const text = String(Math.abs(value));
  if (!/^\d+$/.test(text)) return "numeric";
  const n = value < 0 ? -BigInt(text) : BigInt(text);
  if (n >= -2147483648n && n <= 2147483647n) return "int4";
  return n >= -9223372036854775808n && n <= 9223372036854775807n ? "int8" : "numeric";
}

export function formulaType(f: Formula, fieldType: (name: string) => string): SqlNumberType {
  switch (f.kind) {
    case "num":
      return literalType(f.value);
    case "field":
      return fieldType(f.name) === "integer" ? "int4" : fieldType(f.name) === "money" ? "int8" : "float8";
    case "neg": {
      const constant = literal(f);
      return constant === undefined ? formulaType(f.arg, fieldType) : literalType(constant);
    }
    case "op": {
      const l = formulaType(f.left, fieldType);
      const r = formulaType(f.right, fieldType);
      return WIDTH[l] >= WIDTH[r] ? l : r;
    }
  }
}

/**
 * Whether Postgres refuses to work a computed field out from these values (the TypeScript app then answers 400 "a
 * value is not valid for the database"): a division by zero; an int4 or int8 step outside its range; a float8 step
 * that overflows, or a float8 product or quotient of non-zero values that underflows to 0; or a value the computed
 * column (`column`: integer is int4, number is float8) cannot hold. Both sides of an operator are worked out before a
 * null is seen, so a step fails even when the other side is null; a step with a null side is null.
 */
export function formulaFails(f: Formula, values: Record<string, number | null>, fieldType: (name: string) => string, column: "integer" | "number"): boolean {
  const fail = (): never => {
    throw new Refused("Postgres refuses the formula");
  };
  const value = (g: Formula): number | null => {
    switch (g.kind) {
      case "num":
        return g.value;
      case "field":
        return values[g.name] ?? null;
      case "neg": {
        const a = value(g.arg);
        if (a === null) return null;
        if (outside(formulaType(g, fieldType), -a)) fail();
        return -a;
      }
      case "op": {
        const l = value(g.left);
        const r = value(g.right);
        if (l === null || r === null) return null;
        const t = formulaType(g, fieldType);
        if (g.op === "/" && r === 0) fail();
        const whole = t === "int4" || t === "int8";
        const v = g.op === "+" ? l + r : g.op === "-" ? l - r : g.op === "*" ? l * r : whole ? Math.trunc(l / r) : l / r;
        if (outside(t, v)) fail();
        if (t === "float8" && (!Number.isFinite(v) || (v === 0 && l !== 0 && (g.op === "/" || (g.op === "*" && r !== 0))))) fail();
        return v;
      }
    }
  };
  try {
    const v = value(f);
    return v !== null && (column === "integer" ? outside("int4", v) : !Number.isFinite(v));
  } catch (err) {
    if (err instanceof Refused) return true;
    throw err;
  }
}

/**
 * What a money formula may be: amounts added and subtracted, an amount times a whole number (a field or a literal),
 * nothing divided. The sum is exact in minor units (a bigint), so it is money and not a float. `currency` is the
 * computed field's, default EUR; every amount in the formula must be in it.
 */
function moneyFormulaErrors(at: string, f: Formula, currency: unknown, r: Resource): string[] {
  const errors: string[] = [];
  const own = typeof currency === "string" ? currency : "EUR";
  if (!CURRENCIES.includes(own)) errors.push(`${at}.currency "${own}" is not a currency; use an ISO 4217 code such as EUR, USD or JPY.`);
  const types = new Map<string, { type: string; currency?: string }>();
  for (const x of list(r.fields) ?? []) if (isObject(x) && typeof x.name === "string" && typeof x.type === "string") types.set(x.name, { type: x.type, currency: typeof x.currency === "string" ? x.currency : "EUR" });
  const kind = (g: Formula): "money" | "whole" | undefined => {
    switch (g.kind) {
      case "num":
        if (!Number.isInteger(g.value)) errors.push(`${at}: a money formula takes whole numbers only; ${g.value} is not one.`);
        return "whole";
      case "field": {
        const t = types.get(g.name);
        if (t === undefined) {
          errors.push(`${at}: the formula uses "${g.name}", which is not a field of ${r.name}.`);
          return undefined;
        }
        if (t.type === "money") {
          if (t.currency !== own) errors.push(`${at}: the formula uses "${g.name}", an amount in ${t.currency}, in a ${own} computed field.`);
          return "money";
        }
        if (t.type === "integer") return "whole";
        errors.push(`${at}: the formula uses "${g.name}", a ${t.type} field; a money formula can use money and integer fields only.`);
        return undefined;
      }
      case "neg":
        return kind(g.arg);
      case "op": {
        const l = kind(g.left);
        const rt = kind(g.right);
        if (l === undefined || rt === undefined) return undefined;
        if (g.op === "/") {
          errors.push(`${at}: a money formula cannot divide; an amount cannot be split without losing cents.`);
          return undefined;
        }
        if (g.op === "*") {
          if (l === "money" && rt === "money") errors.push(`${at}: a money formula cannot multiply two amounts; multiply an amount by a whole number.`);
          return l === "money" || rt === "money" ? "money" : "whole";
        }
        if (l !== rt) errors.push(`${at}: a money formula cannot add or subtract an amount and a whole number.`);
        return l;
      }
    }
  };
  const result = kind(f);
  if (result === "whole" && errors.length === 0) errors.push(`${at}: a money formula must work out an amount; this one is a whole number.`);
  return errors;
}

// ---------- what a resource's rules can name ----------

type FieldInfo = { type: string; format?: string; values?: unknown; currency?: string };

/** Every column a Where on this resource may name: its fields, ref fields, owner and computed fields. */
function columnsOf(r: Resource): Map<string, FieldInfo> {
  const out = new Map<string, FieldInfo>();
  for (const f of list(r.fields) ?? []) if (isObject(f) && typeof f.name === "string") out.set(f.name, f as unknown as FieldInfo);
  for (const ref of list(r.refs) ?? []) if (isObject(ref) && typeof ref.field === "string") out.set(ref.field, { type: "string" });
  if (typeof r.owner === "string") out.set(r.owner, { type: "string" });
  for (const c of list(r.computed) ?? [])
    if (isObject(c) && typeof c.name === "string" && typeof c.type === "string") out.set(c.name, { type: c.type, ...(c.type === "money" ? { currency: typeof c.currency === "string" ? c.currency : "EUR" } : {}) });
  return out;
}

/** The children of `parent` among `resources` with exactly one ref to it, by name; more than one ref is ambiguous. */
function childRef(resources: Resource[], parent: string, child: string): { ok: true; field: string } | { ok: false; why: string } {
  const c = resources.find((x) => x.name === child);
  if (!c) return { ok: false, why: `"${child}" is not a resource. Resources: ${resources.map((x) => x.name).join(", ")}` };
  const refs = (list(c.refs) ?? []).filter((ref): ref is { resource: string; field: string } => isObject(ref) && ref.resource === parent && typeof ref.field === "string");
  if (refs.length === 0) return { ok: false, why: `${child} has no ref to ${parent}` };
  if (refs.length > 1) return { ok: false, why: `${child} has ${refs.length} refs to ${parent}, so which one is meant is unclear` };
  return { ok: true, field: refs[0]!.field };
}

/** Messages for a Where on resource `r`, prefixed with `at`. */
export function whereErrors(at: string, where: unknown, r: Resource): string[] {
  if (where === undefined) return [];
  if (!isObject(where)) return [`${at}: where must be an object of field name -> condition.`];
  const errors: string[] = [];
  const columns = columnsOf(r);
  for (const [name, cond] of Object.entries(where)) {
    const f = columns.get(name);
    if (!f) {
      errors.push(`${at}: where names "${name}", which is not a field of ${r.name}. Fields: ${[...columns.keys()].join(", ")}.`);
      continue;
    }
    const numeric = f.type === "number" || f.type === "integer" || f.type === "percent" || f.type === "money";
    const date = f.type === "string" && f.format === "date";
    const instant = f.type === "datetime";
    const fits = (v: unknown, comparison: boolean): boolean => {
      if (comparison && date && v === "today") return true;
      if (comparison && instant && v === "now") return true;
      if (instant) return typeof v === "string" && normalizeDateTime(v) !== undefined;
      if (f.type === "tags") return false;
      if (f.type === "money") return (typeof v === "number" || typeof v === "string") && minorOf(v, scaleOf(f.currency ?? "EUR")) !== undefined;
      if (f.type === "string" || f.type === "text" || f.type === "url" || f.type === "phone") return typeof v === "string" && (!Array.isArray(f.values) || (f.values as unknown[]).includes(v));
      if (f.type === "boolean") return typeof v === "boolean";
      return typeof v === "number" && Number.isFinite(v) && (f.type !== "integer" || Number.isInteger(v));
    };
    const expect = `${f.type === "datetime" ? "a date and time with a zone, like 2031-04-10T09:30:00Z" : f.type === "money" ? "an amount, like 12.50" : `a ${f.type}`}${Array.isArray(f.values) ? ` (one of ${(f.values as unknown[]).join(", ")})` : ""}`;
    if (isScalar(cond)) {
      if (!fits(cond, false)) errors.push(`${at}: where.${name} must be ${expect}; got ${JSON.stringify(cond)}.`);
      continue;
    }
    if (!isObject(cond) || Object.keys(cond).length !== 1) {
      errors.push(`${at}: where.${name} must be a value or an object with exactly one of ${CONDITION_KEYS.join(", ")}.`);
      continue;
    }
    const [key, value] = Object.entries(cond)[0]!;
    if (!(CONDITION_KEYS as readonly string[]).includes(key)) {
      errors.push(`${at}: where.${name} has "${key}"; a condition is one of ${CONDITION_KEYS.join(", ")}.`);
    } else if (key === "in") {
      const values = list(value);
      if (!values || values.length === 0 || values.length > 50) errors.push(`${at}: where.${name}.in must be an array of 1 to 50 values.`);
      else values.forEach((v, i) => fits(v, false) || errors.push(`${at}: where.${name}.in[${i}] must be ${expect}; got ${JSON.stringify(v)}.`));
    } else if (key === "not") {
      if (!fits(value, false)) errors.push(`${at}: where.${name}.not must be ${expect}; got ${JSON.stringify(value)}.`);
    } else {
      if (!numeric && !date && !instant) errors.push(`${at}: where.${name}.${key} compares, so ${name} must be a number, an integer, a percent, a money, a date or a datetime field.`);
      else if (!fits(value, true)) errors.push(`${at}: where.${name}.${key} must be ${date ? 'a date written YYYY-MM-DD or "today"' : instant ? 'a date and time with a zone, like 2031-04-10T09:30:00Z, or "now"' : f.type === "money" ? "an amount, like 12.50" : `a ${f.type}`}; got ${JSON.stringify(value)}.`);
    }
  }
  return errors;
}

/** The condition's key and value: a bare value is "eq". */
export function conditionParts(cond: Condition): { key: "eq" | (typeof CONDITION_KEYS)[number]; value: unknown } {
  if (!isObject(cond)) return { key: "eq", value: cond };
  const [key, value] = Object.entries(cond)[0]!;
  return { key: key as (typeof CONDITION_KEYS)[number], value };
}

/** Transition, action and counter names of a resource: what `permissions.actions` and webhook events may name. */
function actionNames(r: Resource): string[] {
  const names: string[] = [];
  const sm = isObject(r.stateMachine) ? r.stateMachine : undefined;
  for (const t of list(sm?.transitions) ?? []) if (isObject(t) && typeof t.name === "string") names.push(t.name);
  for (const a of list(r.actions) ?? []) if (isObject(a) && typeof a.name === "string") names.push(a.name);
  for (const c of list(r.counters) ?? []) if (isObject(c) && typeof c.action === "string") names.push(c.action);
  if (r.archive === true) names.push("archive", "restore");
  return names;
}

/** Whether a spec uses any business rule (for a backend that does not support them yet to refuse it, naming them). */
export function businessFeatures(spec: ApiSpec): string[] {
  const used = new Set<string>();
  if (spec.auth !== undefined) used.add("auth");
  if (spec.auth?.workspaces === true) used.add("workspaces");
  if (spec.audit !== undefined) used.add("audit");
  if (spec.jobs !== undefined && (list(spec.jobs)?.length ?? 1) > 0) used.add("jobs");
  if (spec.webhooks !== undefined && (list(spec.webhooks)?.length ?? 1) > 0) used.add("webhooks");
  for (const r of list(spec.resources) ?? []) {
    if (!isObject(r)) continue;
    for (const key of ["stateMachine", "computed", "aggregates", "owner", "permissions"]) if (r[key] !== undefined) used.add(key);
    for (const f of list(r.fields) ?? []) if (isObject(f) && f.readOnly !== undefined) used.add("readOnly");
    for (const ref of list(r.refs) ?? []) if (isObject(ref) && ref.whileParent !== undefined) used.add("whileParent");
  }
  for (const feature of ruleFeatures(spec)) used.add(feature);
  return [...used].sort();
}

// ---------- the checks ----------

export function ruleErrors(at: string, rule: unknown, roles: string[], hasOwner: boolean, ownerAllowed: boolean): string[] {
  const words = list(rule);
  if (!words || words.length === 0) return [`${at} must be a non-empty array of "anyone", "user", "owner" or role names.`];
  const errors: string[] = [];
  for (const w of words) {
    if (typeof w !== "string") errors.push(`${at}: ${JSON.stringify(w)} is not a string.`);
    else if (w === "owner" && !hasOwner) errors.push(`${at}: "owner" needs the resource's "owner" field; declare owner or drop "owner".`);
    else if (w === "owner" && !ownerAllowed) errors.push(`${at}: "owner" cannot apply to create (the row has no owner yet); use "user" or roles.`);
    else if (!(RULE_WORDS as readonly string[]).includes(w) && !roles.includes(w))
      errors.push(`${at}: ${JSON.stringify(w)} is not "anyone", "user", "owner" or a role from auth.roles (${roles.join(", ") || "none"}).`);
  }
  return errors;
}

function stateMachineErrors(r: Resource, resources: Resource[], usedRoutes: Map<string, string>): string[] {
  const sm = r.stateMachine as unknown;
  if (sm === undefined) return [];
  const at = `${r.name}.stateMachine`;
  if (!isObject(sm)) return [`${at} must be an object { field, transitions, editable? }.`];
  const errors: string[] = [];
  const field = (list(r.fields) ?? []).find((f) => isObject(f) && f.name === sm.field) as Record<string, unknown> | undefined;
  let states: string[] = [];
  if (typeof sm.field !== "string" || !field) errors.push(`${at}.field must name a field of ${r.name}.`);
  else if (field.type !== "string" || !Array.isArray(field.values) || typeof field.default !== "string")
    errors.push(`${at}: ${sm.field} must be a string field with "values" (the states) and a "default" (the state a new row starts in).`);
  else {
    states = field.values as string[];
    if (field.readOnly !== undefined) errors.push(`${at}: ${sm.field} is already server-set by the state machine; remove its readOnly.`);
    if (field.immutable) errors.push(`${at}: ${sm.field} cannot be immutable: its transitions change it.`);
    if (field.optional) errors.push(`${at}: ${sm.field} cannot be optional.`);
  }
  if (sm.editable !== undefined && typeof sm.editable !== "boolean") errors.push(`${at}.editable must be true or false.`);
  if (sm.editable === true && !(list(r.operations) ?? []).some((o) => o === "update" || o === "replace"))
    errors.push(`${at}.editable needs the "update" or "replace" operation.`);
  const transitions = list(sm.transitions);
  if (!transitions || transitions.length === 0 || transitions.length > 30) return [...errors, `${at}.transitions must be an array of 1 to 30 transitions.`];
  const seenExports = new Map<string, string>();
  for (const a of list(r.actions) ?? []) if (isObject(a) && typeof a.name === "string") seenExports.set(exportName(a.name), `action "${a.name}"`);
  transitions.forEach((t, i) => {
    const tat = `${at}.transitions[${i}]`;
    if (!isObject(t)) return errors.push(`${tat} must be an object { name, from, to, label?, icon?, guards?, effect? }.`);
    for (const key of Object.keys(t))
      if (!["name", "from", "to", "label", "icon", "guards", "effect"].includes(key)) errors.push(`${tat} has the key "${key}"; a transition has name, from, to, label, icon, guards and effect.`);
    if (typeof t.name !== "string" || !NAME.test(t.name)) return errors.push(`${tat}.name must match ${NAME.source}.`);
    const name = t.name;
    const clash = usedRoutes.get(name);
    if (clash) errors.push(`${tat}: "${name}" is already ${clash}; rename the transition.`);
    usedRoutes.set(name, `the transition POST /${r.path}/:id/${name}`);
    const from = list(t.from);
    if (!from || from.length === 0) errors.push(`${tat}.from must be a non-empty array of states.`);
    else if (states.length) from.forEach((s) => states.includes(s as string) || errors.push(`${tat}.from: ${JSON.stringify(s)} is not a state of ${String(sm.field)} (${states.join(", ")}).`));
    if (typeof t.to !== "string" || (states.length && !states.includes(t.to))) errors.push(`${tat}.to must be one state of ${String(sm.field)}${states.length ? ` (${states.join(", ")})` : ""}.`);
    if (t.label !== undefined && (typeof t.label !== "string" || !t.label.trim())) errors.push(`${tat}.label must be a non-empty string.`);
    if (t.effect !== undefined && typeof t.effect !== "boolean") errors.push(`${tat}.effect must be true or false.`);
    if (t.effect === true) {
      const ex = exportName(name);
      if (!FIELD_NAME.test(ex)) errors.push(`${tat}: "${name}" has no function name: use single dashes between words.`);
      else if (seenExports.has(ex)) errors.push(`${tat}: "${name}" would be exported as ${ex}, the same as ${seenExports.get(ex)}; rename one.`);
      seenExports.set(ex, `transition "${name}"`);
      if (sm.editable === true) errors.push(`${tat}: a transition with an effect cannot also be made by PATCH; drop "editable" or the effect.`);
    }
    const guards = t.guards === undefined ? [] : list(t.guards);
    if (!guards) return errors.push(`${tat}.guards must be an array.`);
    guards.forEach((g, j) => {
      const gat = `${tat}.guards[${j}]`;
      if (!isObject(g)) return errors.push(`${gat} must be an object { children, where?, min?, max?, message? }.`);
      for (const key of Object.keys(g))
        if (!["children", "where", "min", "max", "message"].includes(key)) errors.push(`${gat} has the key "${key}"; a guard has children, where, min, max and message.`);
      const c = childRef(resources, r.name, String(g.children));
      if (!c.ok) return errors.push(`${gat}.children: ${c.why}.`);
      for (const k of ["min", "max"] as const)
        if (g[k] !== undefined && (typeof g[k] !== "number" || !Number.isInteger(g[k]) || (g[k] as number) < 0)) errors.push(`${gat}.${k} must be a whole number, 0 or more.`);
      if (g.min === undefined && g.max === undefined) errors.push(`${gat} needs min, max or both.`);
      if (typeof g.min === "number" && typeof g.max === "number" && g.min > g.max) errors.push(`${gat}: min is greater than max.`);
      if (g.message !== undefined && (typeof g.message !== "string" || !g.message.trim())) errors.push(`${gat}.message must be a non-empty string.`);
      errors.push(...whereErrors(gat, g.where, resources.find((x) => x.name === g.children)!));
      return undefined;
    });
    return undefined;
  });
  return errors;
}

function resourceErrors(r: Resource, spec: ApiSpec, roles: string[] | null, usedRoutes: Map<string, string>): string[] {
  const errors: string[] = [];
  const resources = spec.resources;
  const taken = new Set<string>([...(list(r.fields) ?? []).map((f) => (isObject(f) ? f.name : undefined)), ...(list(r.refs) ?? []).map((x) => (isObject(x) ? x.field : undefined))].filter((x): x is string => typeof x === "string"));
  const takeName = (at: string, name: unknown): boolean => {
    if (typeof name !== "string" || !FIELD_NAME.test(name)) {
      errors.push(`${at} must match ${FIELD_NAME.source}.`);
      return false;
    }
    if (name === "id" || name === "createdAt") {
      errors.push(`${at}: "${name}" is generated; choose another name.`);
      return false;
    }
    if (taken.has(name)) {
      errors.push(`${at}: "${name}" is already a field of ${r.name}; choose another name.`);
      return false;
    }
    taken.add(name);
    return true;
  };

  for (const f of list(r.fields) ?? []) {
    if (!isObject(f) || f.readOnly === undefined) continue;
    const at = `${r.name}.${String(f.name)}`;
    if (typeof f.readOnly !== "boolean") errors.push(`${at}: readOnly must be true or false.`);
    else if (f.readOnly) {
      if (f.default === undefined && !f.optional) errors.push(`${at}: a readOnly field needs a default (or optional): no client sets it.`);
      if (f.unique) errors.push(`${at}: a readOnly field cannot be unique.`);
      if (f.immutable) errors.push(`${at}: readOnly already means no client changes it; remove immutable.`);
    }
  }

  errors.push(...stateMachineErrors(r, resources, usedRoutes));

  for (const ref of list(r.refs) ?? []) {
    if (!isObject(ref) || ref.whileParent === undefined) continue;
    const at = `${r.name}.refs ${String(ref.field)}.whileParent`;
    const wp = ref.whileParent;
    if (!isObject(wp)) {
      errors.push(`${at} must be an object { states, operations? }.`);
      continue;
    }
    const parent = resources.find((p) => p.name === ref.resource);
    const psm = parent && isObject(parent.stateMachine) ? parent.stateMachine : undefined;
    const pfield = psm && (list(parent!.fields) ?? []).find((f) => isObject(f) && f.name === psm.field);
    const pstates = isObject(pfield) && Array.isArray(pfield.values) ? (pfield.values as unknown[]) : null;
    if (!psm) errors.push(`${at}: ${String(ref.resource)} has no stateMachine, so it has no states to wait for.`);
    const states = list(wp.states);
    if (!states || states.length === 0) errors.push(`${at}.states must be a non-empty array of ${String(ref.resource)}'s states.`);
    else if (pstates) states.forEach((s) => pstates.includes(s) || errors.push(`${at}.states: ${JSON.stringify(s)} is not a state of ${String(ref.resource)} (${pstates.join(", ")}).`));
    if (wp.operations !== undefined) {
      const ops = list(wp.operations);
      if (!ops || ops.length === 0 || ops.some((o) => o !== "create" && o !== "update" && o !== "delete")) errors.push(`${at}.operations must be a non-empty array of "create", "update" and "delete".`);
    }
    for (const key of Object.keys(wp)) if (key !== "states" && key !== "operations") errors.push(`${at} has the key "${key}"; it has states and operations.`);
  }

  const computed = r.computed === undefined ? [] : list(r.computed);
  if (!computed) errors.push(`${r.name}.computed must be an array of { name, type, formula }.`);
  const fieldTypes = new Map<string, string>();
  for (const f of list(r.fields) ?? []) if (isObject(f) && typeof f.name === "string" && typeof f.type === "string") fieldTypes.set(f.name, f.type);
  (computed ?? []).forEach((c, i) => {
    const at = `${r.name}.computed[${i}]`;
    if (!isObject(c)) return errors.push(`${at} must be an object { name, type, formula }.`);
    takeName(`${at}.name`, c.name);
    if (c.type !== "number" && c.type !== "integer" && c.type !== "money") errors.push(`${at}.type must be "number", "integer" or "money".`);
    if (typeof c.formula !== "string") return errors.push(`${at}.formula must be a string such as "quantity * unitPrice".`);
    const f = parseFormula(c.formula);
    if (typeof f === "string") return errors.push(`${at}: ${f}.`);
    if (c.type === "money") {
      errors.push(...moneyFormulaErrors(at, f, c.currency, r));
      return undefined;
    }
    if (c.currency !== undefined) errors.push(`${at}.currency only applies to a money computed field.`);
    for (const name of formulaFields(f)) {
      const t = fieldTypes.get(name);
      if (t === undefined) errors.push(`${at}: the formula uses "${name}", which is not a field of ${r.name}.`);
      else if (t !== "number" && t !== "integer") errors.push(`${at}: the formula uses "${name}", a ${t} field; only number and integer fields can be used.`);
      else if (c.type === "integer" && t !== "integer") errors.push(`${at}: an integer formula can only use integer fields; "${name}" is a number. Make the computed field a number.`);
    }
    if (c.type === "integer" && (divides(f) || /\./.test(c.formula))) errors.push(`${at}: an integer formula cannot divide or use decimals; make the computed field a number.`);
    return undefined;
  });

  const aggregates = r.aggregates === undefined ? [] : list(r.aggregates);
  if (!aggregates) errors.push(`${r.name}.aggregates must be an array of { name, op, children, field?, where? }.`);
  (aggregates ?? []).forEach((a, i) => {
    const at = `${r.name}.aggregates[${i}]`;
    if (!isObject(a)) return errors.push(`${at} must be an object { name, op, children, field?, where? }.`);
    takeName(`${at}.name`, a.name);
    if (!(AGGREGATE_OPS as readonly unknown[]).includes(a.op)) errors.push(`${at}.op must be one of ${AGGREGATE_OPS.join(", ")}.`);
    const c = childRef(resources, r.name, String(a.children));
    if (!c.ok) return errors.push(`${at}.children: ${c.why}.`);
    const child = resources.find((x) => x.name === a.children)!;
    if (a.op === "count") {
      if (a.field !== undefined) errors.push(`${at}: count takes no field.`);
    } else {
      const f = columnsOf(child).get(String(a.field));
      if (typeof a.field !== "string" || !f) errors.push(`${at}.field must name a number field of ${child.name}.`);
      else if (f.type !== "number" && f.type !== "integer" && f.type !== "money") errors.push(`${at}.field: ${a.field} is a ${f.type}; ${String(a.op)} needs a number, integer or money field.`);
    }
    errors.push(...whereErrors(at, a.where, child));
    return undefined;
  });

  if (r.owner !== undefined) {
    if (roles === null) errors.push(`${r.name}.owner needs "auth" at the top of the spec: an owner is a signed-in user.`);
    takeName(`${r.name}.owner`, r.owner);
  }

  if (r.permissions !== undefined) {
    const at = `${r.name}.permissions`;
    const p = r.permissions as unknown;
    if (roles === null) errors.push(`${at} needs "auth" at the top of the spec.`);
    else if (!isObject(p)) errors.push(`${at} must be an object with create, read, update, delete and actions.`);
    else {
      const hasOwner = r.owner !== undefined;
      for (const key of Object.keys(p)) {
        if (key === "actions") continue;
        if (!(OPERATIONS as readonly string[]).includes(key)) errors.push(`${at} has the key "${key}"; it has ${OPERATIONS.join(", ")} and actions.`);
        else errors.push(...ruleErrors(`${at}.${key}`, p[key], roles, hasOwner, key !== "create"));
      }
      if (hasOwner && isObject(p) && Array.isArray(p.create) && p.create.includes("anyone"))
        errors.push(`${at}.create: the row's owner is the caller, so create cannot be open to "anyone"; use "user" or roles.`);
      if (p.actions !== undefined) {
        if (!isObject(p.actions)) errors.push(`${at}.actions must be an object of action name -> rule.`);
        else {
          const names = actionNames(r);
          for (const [name, rule] of Object.entries(p.actions)) {
            if (!names.includes(name)) errors.push(`${at}.actions: "${name}" is not a transition, action or counter of ${r.name}${names.length ? ` (${names.join(", ")})` : ""}.`);
            else errors.push(...ruleErrors(`${at}.actions.${name}`, rule, roles, hasOwner, true));
          }
        }
      }
    }
  } else if (r.owner !== undefined && roles !== null) {
    errors.push(`${r.name}: an owner without permissions protects nothing; add permissions, e.g. { "create": ["user"], "read": ["owner"], "update": ["owner"], "delete": ["owner"] }.`);
  }
  return errors;
}

/** `audit`: true, or { readers?, resources? } (needs auth; readers are roles, required unless the app has workspaces). */
function auditErrors(raw: Record<string, unknown>, roles: string[] | null, spec: ApiSpec): string[] {
  const audit = raw.audit;
  if (audit === undefined) return [];
  const errors: string[] = [];
  if (raw.auth === undefined) errors.push(`audit needs "auth" at the top of the spec: the log says who did each thing.`);
  const workspaces = isObject(raw.auth) && raw.auth.workspaces === true;
  if (audit !== true && !isObject(audit)) {
    errors.push(`audit must be true or an object { readers?, resources? }; leave it out for no log.`);
    return errors;
  }
  const o = audit === true ? {} : audit;
  for (const key of Object.keys(o)) if (!["readers", "resources"].includes(key)) errors.push(`audit has the key "${key}"; it has readers and resources.`);
  if (o.readers === undefined) {
    if (!workspaces && raw.auth !== undefined) errors.push(`audit.readers is required without auth.workspaces: name the roles that may read GET /audit, e.g. { "readers": ["admin"] } with "admin" in auth.roles.`);
  } else {
    const rs = list(o.readers);
    if (!rs || rs.length === 0) errors.push(`audit.readers must be a non-empty array of role names.`);
    else
      for (const w of rs)
        if (typeof w !== "string" || (roles !== null && !roles.includes(w)) || (RULE_WORDS as readonly string[]).includes(w))
          errors.push(`audit.readers: ${JSON.stringify(w)} is not a role from auth.roles (${(roles ?? []).join(", ") || "none"}).`);
  }
  if (o.resources !== undefined) {
    const rs = list(o.resources);
    const names = (list(spec.resources) ?? []).map((r) => (isObject(r) ? r.name : undefined));
    if (!rs || rs.length === 0) errors.push(`audit.resources must be a non-empty array of resource names; leave it out to log every resource.`);
    else for (const n of rs) if (!names.includes(n)) errors.push(`audit.resources: ${JSON.stringify(n)} is not a resource of the spec (${names.join(", ")}).`);
  }
  for (const r of list(spec.resources) ?? []) if (isObject(r) && r.path === "audit") errors.push(`${String(r.name)}: path "audit" is where GET /audit reads the log; choose another path.`);
  return errors;
}

/** Every business-rule message of a house spec. validateApiSpec's own checks run first; this assumes only the shape. */
export function businessErrors(spec: ApiSpec): string[] {
  const errors: string[] = [];
  const raw = spec as unknown as Record<string, unknown>;
  let roles: string[] | null = null;
  if (raw.auth !== undefined) {
    const auth = raw.auth;
    if (!isObject(auth)) errors.push(`auth must be an object { roles, custom?, providers?, defaultRole?, workspaces? }.`);
    else {
      const rs = list(auth.roles);
      if (!rs || rs.length > 20) errors.push(`auth.roles must be an array of up to 20 role names (it may be empty).`);
      else {
        roles = [];
        for (const role of rs) {
          if (typeof role !== "string" || !NAME.test(role)) errors.push(`auth.roles: ${JSON.stringify(role)} must match ${NAME.source}.`);
          else if ((RULE_WORDS as readonly string[]).includes(role)) errors.push(`auth.roles: "${role}" already means something in a rule; choose another role name.`);
          else if (roles.includes(role)) errors.push(`auth.roles: "${role}" is listed twice.`);
          else roles.push(role);
        }
      }
      if (auth.custom !== undefined && typeof auth.custom !== "boolean") errors.push(`auth.custom must be true or false.`);
      if (auth.providers !== undefined) {
        const ps = list(auth.providers);
        if (!ps || ps.length < 1 || ps.length > AUTH_PROVIDERS.length) errors.push(`auth.providers must be an array of ${AUTH_PROVIDERS.map((p) => `"${p}"`).join(" and/or ")}.`);
        else {
          const seen: unknown[] = [];
          for (const p of ps) {
            if (!(AUTH_PROVIDERS as readonly unknown[]).includes(p)) errors.push(`auth.providers: ${JSON.stringify(p)} is not a sign-in method; use ${AUTH_PROVIDERS.map((x) => `"${x}"`).join(" or ")}.`);
            else if (seen.includes(p)) errors.push(`auth.providers: "${String(p)}" is listed twice.`);
            seen.push(p);
          }
        }
        if (auth.custom === true) errors.push(`auth.providers and auth.custom cannot both be set: providers sign people in for real, custom is your own identify.`);
      }
      if (auth.defaultRole !== undefined) {
        if (auth.providers === undefined) errors.push(`auth.defaultRole needs auth.providers: it is the role a person gets when they sign up.`);
        else if (typeof auth.defaultRole !== "string" || (roles !== null && !roles.includes(auth.defaultRole))) errors.push(`auth.defaultRole must be one of auth.roles (${(roles ?? []).join(", ") || "none"}).`);
      }
      if (auth.workspaces !== undefined) {
        if (typeof auth.workspaces !== "boolean") errors.push(`auth.workspaces must be true or false.`);
        else if (auth.workspaces && auth.providers === undefined) errors.push(`auth.workspaces needs auth.providers: workspaces belong to people who signed in for real; add "providers": ["password"].`);
        // The person who creates a workspace is its admin, whatever roles the spec names: rules may name it too.
        if (auth.workspaces === true && roles !== null && !roles.includes("admin")) roles.push("admin");
      }
      for (const key of Object.keys(auth)) if (!["roles", "custom", "providers", "defaultRole", "workspaces"].includes(key)) errors.push(`auth has the key "${key}"; it has roles, custom, providers, defaultRole and workspaces.`);
    }
  }
  errors.push(...auditErrors(raw, roles, spec));
  for (const r of spec.resources) {
    // The routes a transition's POST /<path>/:id/<name> must not shadow.
    const used = new Map<string, string>();
    for (const c of r.counters) used.set(c.action, `the counter POST /${r.path}/:id/${c.action}`);
    for (const a of list(r.actions) ?? []) if (isObject(a) && typeof a.name === "string") used.set(a.name, `the action POST /${r.path}/:id/${a.name}`);
    for (const child of spec.resources) for (const ref of child.refs) if (ref.resource === r.name && ref.nestedList) used.set(child.path, `the nested list GET /${r.path}/:id/${child.path}`);
    errors.push(...resourceErrors(r, spec, roles, used));
  }

  const jobs = raw.jobs === undefined ? [] : list(raw.jobs);
  if (!jobs) errors.push(`jobs must be an array of { name, every, transition? , custom? }.`);
  const jobNames = new Set<string>();
  (jobs ?? []).forEach((j, i) => {
    const at = `jobs[${i}]`;
    if (!isObject(j)) return errors.push(`${at} must be an object { name, every, transition?, custom? }.`);
    for (const key of Object.keys(j)) if (!["name", "every", "transition", "custom"].includes(key)) errors.push(`${at} has the key "${key}"; a job has name, every, transition and custom.`);
    if (typeof j.name !== "string" || !NAME.test(j.name)) errors.push(`${at}.name must match ${NAME.source}.`);
    else if (jobNames.has(j.name)) errors.push(`${at}: the job name "${j.name}" is used twice.`);
    else {
      jobNames.add(j.name);
      const ex = exportName(j.name, "Job");
      if (j.custom === true && !FIELD_NAME.test(ex)) errors.push(`${at}: "${j.name}" would be exported as ${ex}, which cannot be a function name; rename the job.`);
    }
    const ms = everyMs(j.every);
    if (ms === null || ms < 1000 || ms > 7 * UNIT_MS.d!) errors.push(`${at}.every must be a duration such as "30s", "5m", "1h" or "1d", from 1s to 7d.`);
    const hasTransition = j.transition !== undefined;
    if (hasTransition === (j.custom === true)) errors.push(`${at} needs exactly one of transition and "custom": true.`);
    if (j.custom !== undefined && typeof j.custom !== "boolean") errors.push(`${at}.custom must be true or false.`);
    if (hasTransition) {
      const t = j.transition;
      if (!isObject(t)) return errors.push(`${at}.transition must be an object { resource, name, where? }.`);
      const r = spec.resources.find((x) => x.name === t.resource);
      if (!r) return errors.push(`${at}.transition.resource must name a resource. Resources: ${spec.resources.map((x) => x.name).join(", ")}.`);
      const sm = isObject(r.stateMachine) ? r.stateMachine : undefined;
      const names = (list(sm?.transitions) ?? []).map((x) => (isObject(x) ? x.name : undefined));
      if (!names.includes(t.name)) errors.push(`${at}.transition.name must be a transition of ${r.name}${names.length ? ` (${names.join(", ")})` : "; it has no stateMachine"}.`);
      errors.push(...whereErrors(`${at}.transition`, t.where, r));
      for (const key of Object.keys(t)) if (!["resource", "name", "where"].includes(key)) errors.push(`${at}.transition has the key "${key}"; it has resource, name and where.`);
    }
    return undefined;
  });

  const hooks = raw.webhooks === undefined ? [] : list(raw.webhooks);
  if (!hooks) errors.push(`webhooks must be an array of { name, urlEnv, events }.`);
  const hookNames = new Set<string>();
  (hooks ?? []).forEach((w, i) => {
    const at = `webhooks[${i}]`;
    if (!isObject(w)) return errors.push(`${at} must be an object { name, urlEnv, events }.`);
    for (const key of Object.keys(w)) if (!["name", "urlEnv", "events"].includes(key)) errors.push(`${at} has the key "${key}"; a webhook has name, urlEnv and events.`);
    if (typeof w.name !== "string" || !NAME.test(w.name)) errors.push(`${at}.name must match ${NAME.source}.`);
    else if (hookNames.has(w.name)) errors.push(`${at}: the webhook name "${w.name}" is used twice.`);
    else hookNames.add(w.name);
    if (typeof w.urlEnv !== "string" || !ENV_NAME.test(w.urlEnv)) errors.push(`${at}.urlEnv must name an environment variable, matching ${ENV_NAME.source}.`);
    const events = list(w.events);
    if (!events || events.length === 0 || events.length > 50) return errors.push(`${at}.events must be an array of 1 to 50 events such as "Order.created".`);
    events.forEach((e, j) => {
      const m = typeof e === "string" ? /^([A-Z][A-Za-z0-9]*)\.([a-z][a-z0-9-]*)$/.exec(e) : null;
      const r = m ? spec.resources.find((x) => x.name === m[1]) : undefined;
      if (!m || !r) return errors.push(`${at}.events[${j}] must be "<Resource>.<event>" with a resource of the spec; got ${JSON.stringify(e)}.`);
      const allowed = ["created", "updated", "deleted", ...actionNames(r).filter((n) => !(r.counters ?? []).some((c) => c.action === n))];
      if (!allowed.includes(m[2]!)) errors.push(`${at}.events[${j}]: ${r.name} has no event "${m[2]}"; it has ${allowed.join(", ")}.`);
      return undefined;
    });
    return undefined;
  });
  return errors;
}

/** Kept for the renderers: a Where's conditions in a fixed order. */
export const whereEntries = (where: Where | undefined): [string, Condition][] => Object.entries(where ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

// ---------- the structured-output schema's additions ----------

const WHERE_SCHEMA = { type: "object", additionalProperties: true } as const;
const RULE_SCHEMA = { type: "array", minItems: 1, items: { type: "string" } } as const;

/**
 * The JSON Schema of the business rules, for a model filling in a house spec with structured output: what each part
 * adds to the field, ref, resource and top-level objects of API_SPEC_JSON_SCHEMA. businessErrors checks the rest
 * (which names exist, which states, which roles).
 */
export const BUSINESS_JSON_SCHEMA = {
  field: { readOnly: { type: "boolean" } },
  ref: {
    whileParent: {
      type: "object",
      additionalProperties: false,
      required: ["states"],
      properties: { states: { type: "array", minItems: 1, items: { type: "string" } }, operations: { type: "array", items: { enum: ["create", "update", "delete"] } } },
    },
  },
  resource: {
    stateMachine: {
      type: "object",
      additionalProperties: false,
      required: ["field", "transitions"],
      properties: {
        field: { type: "string" },
        editable: { type: "boolean" },
        tones: { type: "object", additionalProperties: { enum: ["success", "neutral", "warning", "danger", "info"] } },
        transitions: {
          type: "array",
          minItems: 1,
          maxItems: 30,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["name", "from", "to"],
            properties: {
              name: { type: "string", pattern: NAME.source },
              from: { type: "array", minItems: 1, items: { type: "string" } },
              to: { type: "string" },
              label: { type: "string" },
              icon: { type: "string", pattern: "^[a-z0-9]+(-[a-z0-9]+)*$" },
              effect: { type: "boolean" },
              guards: {
                type: "array",
                items: {
                  type: "object",
                  additionalProperties: false,
                  required: ["children"],
                  properties: { children: { type: "string" }, where: WHERE_SCHEMA, min: { type: "integer", minimum: 0 }, max: { type: "integer", minimum: 0 }, message: { type: "string" } },
                },
              },
            },
          },
        },
      },
    },
    computed: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "type", "formula"],
        properties: { name: { type: "string", pattern: FIELD_NAME.source }, type: { enum: ["number", "integer", "money"] }, formula: { type: "string" }, currency: { enum: [...CURRENCIES] } },
      },
    },
    aggregates: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "op", "children"],
        properties: { name: { type: "string", pattern: FIELD_NAME.source }, op: { enum: [...AGGREGATE_OPS] }, children: { type: "string" }, field: { type: "string" }, where: WHERE_SCHEMA },
      },
    },
    owner: { type: "string", pattern: FIELD_NAME.source },
    permissions: {
      type: "object",
      additionalProperties: false,
      properties: {
        create: RULE_SCHEMA,
        read: RULE_SCHEMA,
        update: RULE_SCHEMA,
        delete: RULE_SCHEMA,
        actions: { type: "object", additionalProperties: RULE_SCHEMA },
      },
    },
  },
  top: {
    auth: {
      type: "object",
      additionalProperties: false,
      required: ["roles"],
      properties: {
        roles: { type: "array", maxItems: 20, items: { type: "string", pattern: NAME.source } },
        custom: { type: "boolean" },
        providers: { type: "array", minItems: 1, maxItems: 2, uniqueItems: true, items: { enum: ["password", "google"] } },
        defaultRole: { type: "string", pattern: NAME.source },
        workspaces: { type: "boolean" },
      },
    },
    audit: {
      type: ["boolean", "object"],
      additionalProperties: false,
      properties: {
        readers: { type: "array", minItems: 1, items: { type: "string", pattern: NAME.source } },
        resources: { type: "array", minItems: 1, items: { type: "string" } },
      },
    },
    jobs: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "every"],
        properties: {
          name: { type: "string", pattern: NAME.source },
          every: { type: "string", pattern: "^[1-9][0-9]{0,4}[smhd]$" },
          custom: { type: "boolean" },
          transition: {
            type: "object",
            additionalProperties: false,
            required: ["resource", "name"],
            properties: { resource: { type: "string" }, name: { type: "string" }, where: WHERE_SCHEMA },
          },
        },
      },
    },
    webhooks: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "urlEnv", "events"],
        properties: { name: { type: "string", pattern: NAME.source }, urlEnv: { type: "string", pattern: ENV_NAME.source }, events: { type: "array", minItems: 1, items: { type: "string" } } },
      },
    },
  },
} as const;
