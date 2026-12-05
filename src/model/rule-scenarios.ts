// The tests of the Phase 2 business rules (unique together, no overlap, record numbers, archive, capacity, monotonic, the
// `me` filter) as data: each scenario is a title and a list of steps over named rows. Both backends' test renderers
// (src/backend/render-tests-constraints.ts, src/backend/python/render-pytest-rules.ts) turn the same scenarios into
// code, so the two apps have the same tests with the same titles. A scenario is left out when the spec alone does not
// say what values a test could use (a rule on a field no test can set, a limit no sample reaches).
import { conditionParts, whereEntries } from "../http/business";
import type { Where } from "../http/spec";
import type { ApiModel, ModelField, ModelResource } from "./api-model";
import { kindOf } from "./field-kinds";
import { fieldRange } from "./sampling";
import { archiveMessages, archivedParentMessage, capacityRules, monotonicRules, numberRegex, numberRule, overlapRules, uniqueRules, userFields } from "./rules";
import { tableNameOf } from "../shared/naming";

/** A value in a step: a literal, or a field of a row an earlier step made (`upper`: in capitals). */
export type V = { lit: unknown } | { of: string; field: string; upper?: boolean };
/** What a request must answer: the status, the error text when it is an error, and the field the error names. */
export type Expect = { status: number; message?: string; field?: string };

export type Step =
  /** `make<Parent>()`: a new row of a resource, kept as `as`. */
  | { kind: "make"; as: string; resource: string }
  /** POST a sample body of `resource` with `set` over it (a ref the body names is given to a hook-aware input). */
  | { kind: "create"; as?: string; resource: string; set: Record<string, V>; expect: Expect }
  /** Two creates at the same moment: the statuses, sorted. */
  | { kind: "race"; resource: string; sets: Record<string, V>[]; statuses: number[]; /** Fields every body after the first copies from the first: the scope the rows race for. */ shared?: string[] }
  /** PATCH row `row` with `set`; when refused (`unchanged`) it is read back and `fields` must be what they were. */
  | { kind: "patch"; as?: string; row: string; resource: string; set: Record<string, V>; expect: Expect; unchanged?: string[] }
  /** POST /<path>/<id>/<action>. */
  | { kind: "action"; as?: string; row: string; resource: string; action: string; expect: Expect }
  /** Sets columns straight in the database, for a limit no request can set. */
  | { kind: "dbset"; row: string; resource: string; set: Record<string, unknown> }
  /** GET the list with `query`: it has the rows `has` and none of `hasNot`. */
  | { kind: "list"; resource: string; query: string; has: string[]; hasNot: string[]; as?: string }
  /** The latest body of row `row` has `field` null / not null / equal / matching. */
  | { kind: "field"; row: string; field: string; is: "null" | "notnull" | { equals: unknown } | { matches: string } }
  /** `a`'s and `b`'s number (`field`, with the regex's one group) differ by one. */
  | { kind: "consecutive"; a: string; b: string; field: string; regex: string }
  /** A GET of an unknown query value answers `expect`. */
  | { kind: "get"; resource: string; query: string; expect: Expect };

export type Scenario = { title: string; resource: string; steps: Step[] };

const lit = (value: unknown): V => ({ lit: value });
const of = (row: string, field: string): V => ({ of: row, field });
const find = (r: ModelResource, name: string): ModelField | undefined => [...r.allFields, ...r.serverFields].find((f) => f.name === name);
const settable = (r: ModelResource, f: ModelField): boolean => r.allFields.includes(f);

/** The value `k` steps from the start of the test's range for a date, datetime or number field (a day, an hour, a unit); null when the field has none to give (money and percent have none, and the validator refuses them). */
export function valueAt(f: ModelField, k: number): unknown {
  if (f.type === "string" && f.format === "date") return new Date(Date.UTC(2031, 2, 1 + k)).toISOString().slice(0, 10);
  // An instant: the k-th hour from 09:00 UTC on the first day, written as the API answers it.
  if (f.type === "datetime") return new Date(Date.UTC(2031, 2, 1, 9 + k)).toISOString();
  if (f.type === "integer" || f.type === "number") {
    const { lo, hi } = fieldRange(f);
    const base = Math.max(Number.isFinite(lo) ? lo : 0, 0);
    return base + k <= hi ? base + k : null;
  }
  return null;
}

/** Whether a condition holds for a value. Undefined: a comparison the generator does not evaluate. */
function holds(cond: unknown, value: unknown): boolean | undefined {
  const { key, value: want } = conditionParts(cond as never);
  if (key === "eq") return value === want;
  if (key === "not") return value !== want;
  if (key === "in") return (want as unknown[]).includes(value);
  return undefined;
}

/**
 * The sample row's status against a rule's `where`: whether a sample row is inside the rule, and (when a client-settable text
 * field with `values` can leave it) a field and value that put a row outside it.
 */
function whereState(r: ModelResource, where: Where | undefined): { inside: boolean; outside?: Record<string, unknown> } | undefined {
  if (where === undefined) return { inside: true };
  let inside = true;
  let outside: Record<string, unknown> | undefined;
  for (const [name, cond] of whereEntries(where)) {
    const f = find(r, name);
    if (!f) return undefined;
    const sample = r.sm?.field === name ? r.sm.initial : settable(r, f) && f.values ? kindOf(f).sampleValue(f, 1, r) : undefined;
    if (sample === undefined) return undefined;
    const ok = holds(cond, sample);
    if (ok === undefined) return undefined;
    if (!ok) inside = false;
    else if (!outside && settable(r, f) && f.values) {
      const other = f.values.find((v) => holds(cond, v) === false);
      if (other !== undefined) outside = { [name]: other };
    }
  }
  return { inside, outside };
}

const lits = (o: Record<string, unknown>): Record<string, V> => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, lit(v)]));

/** The title's tail when a resource has more than one rule of a kind. */
const nth = (count: number, n: number): string => (count > 1 ? ` (rule ${n})` : "");

/** A new parent the child's `per` ref names, when one can be made plainly (no state the parent must be held in). */
function otherParent(model: ApiModel, f: ModelField): string | undefined {
  const p = model.resources.find((x) => x.name === f.isRef?.resource);
  if (!p || (p.sm && f.isRef?.whileParent)) return undefined;
  return p.name;
}


export function ruleScenarios(r: ModelResource, model: ApiModel): Scenario[] {
  const T = r.name;
  const out: Scenario[] = [];
  const add = (title: string, steps: Step[]): void => void out.push({ title, resource: T, steps });
  const ops = new Set(r.operations);
  const sqlName = tableNameOf(r);

  // ---- unique together
  const uniques = uniqueRules(r, sqlName);
  for (const u of uniques) {
    const names = u.fields.map((f) => f.name);
    if (names.some((n) => !settable(r, find(r, n)!))) continue;
    const where = whereState(r, u.where);
    if (!where?.inside) continue;
    const list = names.join(" and ");
    const copy = (upper: boolean): Record<string, V> => Object.fromEntries(names.map((n) => [n, { of: "first", field: n, upper: upper && u.folded.some((f) => f.name === n) } as V]));
    const title = u.ignoreCase ? `${T}: ${list} are unique ignoring case${nth(uniques.length, u.n)}` : `${T}: a second row with the same ${list} is 409${nth(uniques.length, u.n)}`;
    add(title, [
      { kind: "create", as: "first", resource: T, set: {}, expect: { status: 201 } },
      { kind: "create", resource: T, set: copy(u.ignoreCase), expect: { status: 409, message: u.message } },
    ]);
    if (where.outside)
      add(`${T}: ${list} may repeat in a row outside the rule's condition${nth(uniques.length, u.n)}`, [
        { kind: "create", as: "first", resource: T, set: {}, expect: { status: 201 } },
        { kind: "create", resource: T, set: { ...copy(false), ...lits(where.outside) }, expect: { status: 201 } },
      ]);
    else if (u.where === undefined && names.length > 1) {
      // A different value in one field of the key is a different row.
      const varied = u.fields.find((f) => !f.isRef && !f.values && f.type !== "boolean");
      if (varied)
        add(`${T}: rows that differ in ${varied.name} may share the rest of ${list}${nth(uniques.length, u.n)}`, [
          { kind: "create", as: "first", resource: T, set: {}, expect: { status: 201 } },
          { kind: "create", resource: T, set: Object.fromEntries(names.filter((n) => n !== varied.name).map((n) => [n, of("first", n)])), expect: { status: 201 } },
        ]);
    }
  }

  // ---- record number
  const num = numberRule(r);
  if (num) {
    const f = num.field.name;
    const group = numberRegex(num.parts).replace(/\[0-9\]\{(\d+),\}/, "([0-9]{$1,})");
    add(`${T}: ${f} is numbered ${num.pattern}`, [
      { kind: "create", as: "first", resource: T, set: {}, expect: { status: 201 } },
      { kind: "field", row: "first", field: f, is: { matches: numberRegex(num.parts) } },
      { kind: "create", as: "second", resource: T, set: {}, expect: { status: 201 } },
      { kind: "consecutive", a: "first", b: "second", field: f, regex: group },
    ]);
    add(`${T}: ${f} sent on create is ignored`, [
      { kind: "create", as: "first", resource: T, set: { [f]: lit("X-0") }, expect: { status: 201 } },
      { kind: "field", row: "first", field: f, is: { matches: numberRegex(num.parts) } },
    ]);
  }

  // ---- no overlap
  const overlaps = overlapRules(r);
  for (const o of overlaps) {
    const s = o.start;
    const e = o.end;
    const at = (k: number): unknown => valueAt(s, k);
    const atEnd = (k: number): unknown => valueAt(e, k);
    if ([0, 5, 10, 15, 20, 30].some((k) => at(k) === null || atEnd(k) === null) || !settable(r, s) || !settable(r, e)) continue;
    const where = whereState(r, o.where);
    if (!where?.inside) continue;
    const span = (a: number, b: number): Record<string, V> => ({ [s.name]: lit(at(a)), [e.name]: lit(atEnd(b)) });
    const scope = (row: string): Record<string, V> => Object.fromEntries(o.per.map((f) => [f.name, of(row, f.name)]));
    const tail = nth(overlaps.length, o.n);
    const who = o.per.length ? ` for the same ${o.per.map((f) => f.name).join(" and ")}` : "";
    const first: Step = { kind: "create", as: "first", resource: T, set: span(0, 10), expect: { status: 201 } };
    add(`${T}: an overlapping ${s.name} to ${e.name}${who} is 409${tail}`, [
      first,
      { kind: "create", resource: T, set: { ...scope("first"), ...span(5, 15) }, expect: { status: 409, message: o.message, field: s.name } },
    ]);
    add(`${T}: a ${s.name} that is the other's ${e.name}${who} is not an overlap${tail}`, [
      first,
      { kind: "create", resource: T, set: { ...scope("first"), ...span(10, 20) }, expect: { status: 201 } },
    ]);
    add(`${T}: two overlapping creates at once, one wins${tail}`, [
      { kind: "race", resource: T, sets: [span(0, 10), span(5, 15)].map((x) => ({ ...x })), statuses: [201, 409], shared: o.per.map((f) => f.name) },
    ]);
    if (ops.has("update") && ops.has("get"))
      add(`${T}: an update that makes it overlap another is 409 and changes nothing${tail}`, [
        first,
        { kind: "create", as: "second", resource: T, set: { ...scope("first"), ...span(20, 30) }, expect: { status: 201 } },
        { kind: "patch", row: "second", resource: T, set: { [s.name]: lit(at(5)) }, expect: { status: 409, message: o.message, field: s.name }, unchanged: [s.name, e.name] },
      ]);
    for (const f of o.per) {
      const parent = f.isRef ? otherParent(model, f) : undefined;
      if (parent)
        add(`${T}: the same ${s.name} to ${e.name} for another ${f.name} is allowed${tail}`, [
          first,
          { kind: "make", as: "other", resource: parent },
          { kind: "create", resource: T, set: { [f.name]: of("other", "id"), ...span(0, 10) }, expect: { status: 201 } },
        ]);
    }
    if (where.outside)
      add(`${T}: a row outside the rule's condition does not hold the ${s.name} to ${e.name}${tail}`, [
        { kind: "create", as: "first", resource: T, set: { ...span(0, 10), ...lits(where.outside) }, expect: { status: 201 } },
        { kind: "create", resource: T, set: { ...scope("first"), ...span(5, 15) }, expect: { status: 201 } },
      ]);
  }

  // ---- capacity
  const caps = capacityRules(r);
  /** The parent's other limits for this resource, set high enough that only the rule under test can refuse a row. */
  const roomy = (self: (typeof caps)[number]): Record<string, number> =>
    Object.fromEntries(
      caps
        .filter((o) => o !== self && typeof o.max === "object")
        .map((o) => {
          const f = find(model.resources.find((p) => p.name === (o.max as { resource: string }).resource)!, (o.max as { field: string }).field);
          return [(o.max as { field: string }).field, f ? Math.min(fieldRange(f).hi, 1000) : 1000] as const;
        }),
    );
  for (const c of caps) {
    if (!settable(r, c.per) || !ops.has("create")) continue;
    const where = whereState(r, c.where);
    if (!where?.inside) continue;
    const tail = nth(caps.length, c.n);
    const parentModel = typeof c.max === "object" ? model.resources.find((p) => p.name === (c.max as { resource: string }).resource) : undefined;
    const limitField = typeof c.max === "object" && parentModel ? find(parentModel, c.max.field) : undefined;
    if (typeof c.max === "object" && (!parentModel || !limitField || !otherParent(model, c.per))) continue;
    const fill = (m: string, max: number, total: number): string => m.replace(/\{max\}/g, String(max)).replace(/\{total\}/g, String(total));
    const field = c.field;
    const { lo: fLo, hi: fHi } = field ? fieldRange(field) : { lo: 0, hi: 0 };
    const unit = Math.max(Number.isFinite(fLo) ? Math.ceil(fLo) : 1, 1);
    const fits = (v: number): boolean => !field || (v >= fLo && v <= fHi);
    // The limit: a fixed number, or the parent's, set straight in the database.
    let limit: number;
    if (typeof c.max === "number") limit = c.max;
    else limit = c.op === "each" ? 5 * unit : c.op === "count" ? 2 : 2 * unit;
    const parentRange = limitField ? fieldRange(limitField) : undefined;
    if (parentRange && (limit < parentRange.lo || limit > parentRange.hi)) continue;
    const setup: Step[] = typeof c.max === "number" ? [] : [{ kind: "make", as: "parent", resource: parentModel!.name }, { kind: "dbset", row: "parent", resource: parentModel!.name, set: { ...roomy(c), [(c.max as { field: string }).field]: limit } }];
    const mine = (value?: number): Record<string, V> => ({
      ...(typeof c.max === "number" ? {} : { [c.per.name]: of("parent", "id") }),
      ...(field && value !== undefined ? { [field.name]: lit(value) } : {}),
    });
    // A fixed limit has no parent row to make: the rows share the first one's `per` value. Left to the samples, each row
    // gets its own (a hook on the resource gives each its own parent, see render-tests.ts freshParent, and a plain text
    // field counts up), and nothing would ever be counted together.
    const share = typeof c.max === "number";
    const later = (set: Record<string, V>): Record<string, V> => (share ? { ...set, [c.per.name]: of("first", c.per.name) } : set);
    const limitText = typeof c.max === "number" ? `${c.max}` : `the ${parentModel!.name}'s ${c.max.field}`;
    if (c.op === "count") {
      if (limit > 10 || limit < 1) continue;
      const ok: Step[] = Array.from({ length: limit }, (_, i) => ({ kind: "create", ...(share && i === 0 ? { as: "first" } : {}), resource: T, set: i === 0 ? mine() : later(mine()), expect: { status: 201 } }) as Step);
      add(`${T}: more than ${limitText} ${r.path} per ${c.per.name} is 409${tail}`, [
        ...setup,
        ...ok,
        { kind: "create", resource: T, set: later(mine()), expect: { status: 409, message: fill(c.message, limit, limit + 1), field: c.per.name } },
      ]);
    } else if (c.op === "sum" && field) {
      const first = typeof c.max === "number" ? limit : unit;
      if (!fits(first) || !fits(unit) || !settable(r, field)) continue;
      const ok: Step[] = typeof c.max === "number" ? [{ kind: "create", ...(share ? { as: "first" } : {}), resource: T, set: mine(first), expect: { status: 201 } } as Step] : [1, 2].map(() => ({ kind: "create", resource: T, set: mine(unit), expect: { status: 201 } }) as Step);
      const over = unit;
      const total = (typeof c.max === "number" ? first : 2 * unit) + over;
      add(`${T}: ${field.name} adding up to more than ${limitText} per ${c.per.name} is 409${tail}`, [
        ...setup,
        ...ok,
        { kind: "create", resource: T, set: later(mine(over)), expect: { status: 409, message: fill(c.message, limit, total), field: field.name } },
      ]);
      if (ops.has("update") && ops.has("get") && fits(total))
        add(`${T}: raising ${field.name} past ${limitText} per ${c.per.name} is 409 and changes nothing${tail}`, [
          ...setup,
          { kind: "create", as: "row", resource: T, set: mine(unit), expect: { status: 201 } },
          { kind: "patch", row: "row", resource: T, set: { [field.name]: lit(limit + unit) }, expect: { status: 409, message: fill(c.message, limit, limit + unit), field: field.name }, unchanged: [field.name] },
        ]);
    } else if (c.op === "each" && field) {
      if (!fits(limit) || !fits(limit + 1) || !settable(r, field)) continue;
      add(`${T}: a ${field.name} above ${limitText} is 400${tail}`, [
        ...setup,
        { kind: "create", resource: T, set: mine(limit), expect: { status: 201 } },
        { kind: "create", resource: T, set: mine(limit + 1), expect: { status: 400, message: fill(c.message, limit, limit + 1), field: field.name } },
      ]);
    }
  }

  // ---- monotonic
  const monos = monotonicRules(r);
  for (const m of monos) {
    const f = m.field;
    const by = m.by;
    if (!settable(r, f) || (by && !settable(r, by))) continue;
    if (valueAt(f, 0) === null || valueAt(f, 20) === null || (by && (valueAt(by, 1) === null || valueAt(by, 3) === null))) continue;
    const tail = nth(monos.length, m.n);
    const v = (k: number): unknown => valueAt(f, k);
    const row = (value: number, order: number, scope?: Record<string, V>): Record<string, V> => ({ ...(scope ?? {}), [f.name]: lit(v(value)), ...(by ? { [by.name]: lit(valueAt(by, order)) } : {}) });
    const fillP = (msg: string, other: unknown): string => msg.replace(/\{previous\}|\{next\}/g, String(other));
    add(`${T}: ${f.name} may not go below the previous row's${tail}`, [
      { kind: "create", as: "first", resource: T, set: row(20, 1), expect: { status: 201 } },
      { kind: "create", resource: T, set: row(10, 2, Object.fromEntries(m.per.map((p) => [p.name, of("first", p.name)]))), expect: { status: 400, message: fillP(m.low, v(20)), field: f.name } },
    ]);
    add(`${T}: an equal ${f.name} is ${m.strict ? "refused" : "allowed"}${tail}`, [
      { kind: "create", as: "first", resource: T, set: row(10, 1), expect: { status: 201 } },
      { kind: "create", resource: T, set: row(10, 2, Object.fromEntries(m.per.map((p) => [p.name, of("first", p.name)]))), expect: m.strict ? { status: 400, message: fillP(m.low, v(10)), field: f.name } : { status: 201 } },
    ]);
    if (ops.has("update") && ops.has("get"))
      add(`${T}: an edit of ${f.name} that breaks the order with the next row is 400 and changes nothing${tail}`, [
        { kind: "create", as: "first", resource: T, set: row(10, 1), expect: { status: 201 } },
        { kind: "create", as: "second", resource: T, set: row(20, 2, Object.fromEntries(m.per.map((p) => [p.name, of("first", p.name)]))), expect: { status: 201 } },
        { kind: "patch", row: "first", resource: T, set: { [f.name]: lit(v(30)) }, expect: { status: 400, message: fillP(m.high, v(20)), field: f.name }, unchanged: [f.name] },
      ]);
    for (const p of m.per) {
      const parent = p.isRef ? otherParent(model, p) : undefined;
      if (parent)
        add(`${T}: another ${p.name} has its own ${f.name} sequence${tail}`, [
          { kind: "create", as: "first", resource: T, set: row(20, 1), expect: { status: 201 } },
          { kind: "make", as: "other", resource: parent },
          { kind: "create", resource: T, set: row(10, 2, { ...Object.fromEntries(m.per.map((q) => [q.name, of("first", q.name)])), [p.name]: of("other", "id") }), expect: { status: 201 } },
        ]);
    }
  }

  // ---- archive
  if (r.archive && ops.has("create") && ops.has("get")) {
    const words = archiveMessages(r);
    const query = r.paginate ? `limit=${r.paginate.maxLimit}&` : "";
    const create: Step = { kind: "create", as: "row", resource: T, set: {}, expect: { status: 201 } };
    add(`${T}: archive sets archivedAt, and restore clears it`, [
      create,
      { kind: "field", row: "row", field: "archivedAt", is: "null" },
      { kind: "action", as: "row", row: "row", resource: T, action: "archive", expect: { status: 200 } },
      { kind: "field", row: "row", field: "archivedAt", is: "notnull" },
      { kind: "action", as: "row", row: "row", resource: T, action: "restore", expect: { status: 200 } },
      { kind: "field", row: "row", field: "archivedAt", is: "null" },
    ]);
    if (ops.has("list"))
      add(`${T}: an archived row is out of the list unless ?archived=true or all`, [
        create,
        { kind: "action", row: "row", resource: T, action: "archive", expect: { status: 200 } },
        { kind: "list", resource: T, query: `${query}`.replace(/&$/, ""), has: [], hasNot: ["row"] },
        { kind: "list", resource: T, query: `${query}archived=true`, has: ["row"], hasNot: [] },
        { kind: "list", resource: T, query: `${query}archived=all`, has: ["row"], hasNot: [] },
        { kind: "action", row: "row", resource: T, action: "restore", expect: { status: 200 } },
        { kind: "list", resource: T, query: `${query}archived=true`, has: [], hasNot: ["row"] },
        { kind: "list", resource: T, query: `${query}`.replace(/&$/, ""), has: ["row"], hasNot: [] },
      ]);
    add(`${T}: archiving an archived row, or restoring one that is not, is 409`, [
      create,
      { kind: "action", row: "row", resource: T, action: "restore", expect: { status: 409, message: words.not } },
      { kind: "action", row: "row", resource: T, action: "archive", expect: { status: 200 } },
      { kind: "action", row: "row", resource: T, action: "archive", expect: { status: 409, message: words.already } },
    ]);
    const editable = r.allFields.find((f) => !f.isRef && !f.unique && f.type !== "boolean");
    if (ops.has("update") && editable)
      add(`${T}: an archived row cannot be updated`, [
        create,
        { kind: "action", row: "row", resource: T, action: "archive", expect: { status: 200 } },
        { kind: "patch", row: "row", resource: T, set: { [editable.name]: lit(kindOf(editable).sampleValue(editable, 1, r)) }, expect: { status: 409, message: words.archived }, unchanged: [] },
      ]);
    if (ops.has("list"))
      add(`${T}: ?archived= with another value is 400`, [{ kind: "get", resource: T, query: "archived=maybe", expect: { status: 400, message: words.filter, field: "archived" } }]);
  }
  for (const f of r.allFields.filter((x) => x.isRef)) {
    const parent = model.resources.find((p) => p.name === f.isRef!.resource);
    if (!parent?.archive || !ops.has("create") || !otherParent(model, f)) continue;
    add(`${T}: a ${f.name} that is archived is 409`, [
      { kind: "make", as: "parent", resource: parent.name },
      { kind: "action", row: "parent", resource: parent.name, action: "archive", expect: { status: 200 } },
      { kind: "create", resource: T, set: { [f.name]: of("parent", "id") }, expect: { status: 409, message: archivedParentMessage(parent, r), field: f.name } },
    ]);
  }

  // ---- the signed-in user's rows
  if (model.auth)
    for (const f of userFields(r)) {
      if (!ops.has("list") || !ops.has("create") || r.paginate) continue;
      add(`${T}: ?${f.name}=me lists only the rows of the signed-in user`, [
        { kind: "create", as: "mine", resource: T, set: { [f.name]: lit("u1") }, expect: { status: 201 } },
        { kind: "create", as: "theirs", resource: T, set: { [f.name]: lit("u2") }, expect: { status: 201 } },
        { kind: "list", resource: T, query: `${f.name}=me`, has: ["mine"], hasNot: ["theirs"] },
      ]);
    }
  return out;
}
