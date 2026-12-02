// Scores a produced spec against a rubric of checkable facts (see *.rubric.json), tolerating naming variance: names
// compare case-insensitively with punctuation dropped, a resource is matched by name or path, a transition by any of
// its listed aliases. Also `editDiff`: what changed in a spec that the edit request did not ask for.
//
// usage: node score.mjs <rubric.json> <spec.json>
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const norm = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const arr = (v) => (Array.isArray(v) ? v : []);
const sameSet = (a, b) => a.length === b.length && a.every((x) => b.some((y) => norm(y) === norm(x)));
const hasAll = (have, want) => want.every((w) => arr(have).some((h) => norm(h) === norm(w)));
const eqVal = (a, b) => (typeof a === "string" && typeof b === "string" ? norm(a) === norm(b) : a === b);

const findRes = (spec, name) => arr(spec.resources).find((r) => norm(r.name) === norm(name) || norm(r.path) === norm(name));
const aliasesOf = (c) => (c.names ?? (c.name ? [c.name] : [])).map(norm);
const findTransition = (r, c) => {
  const ts = arr(r?.stateMachine?.transitions);
  const names = aliasesOf(c);
  return ts.find((t) => (names.length ? names.includes(norm(t.name)) : true) && (!c.from || sameSet(arr(t.from), c.from)) && (!c.to || norm(t.to) === norm(c.to)));
};
/** The rule that applies to a key: its own entry, an action's fallback to `update`, an operation left out is open. */
function effectiveRule(r, c) {
  const p = r?.permissions;
  if (!p) return ["anyone"];
  if (["create", "read", "update", "delete"].includes(c.key)) return arr(p[c.key]).length ? p[c.key] : ["anyone"];
  const names = aliasesOf({ names: c.names });
  const hit = Object.entries(p.actions ?? {}).find(([k]) => names.includes(norm(k)));
  if (hit) return hit[1];
  return arr(p.update).length ? p.update : ["anyone"];
}
const formulaKey = (f) => String(f).replace(/\s+/g, "").toLowerCase();

const CHECKS = {
  resource: (s, c) => !!findRes(s, c.resource),
  ops: (s, c) => { const r = findRes(s, c.resource); return !!r && hasAll(r.operations, c.include ?? []) && !(c.exclude ?? []).some((o) => hasAll(r.operations, [o])); },
  filters: (s, c) => { const r = findRes(s, c.resource); return !!r && hasAll(r.filters, c.include); },
  field: (s, c) => {
    const r = findRes(s, c.resource);
    const f = arr(r?.fields).find((x) => norm(x.name) === norm(c.field));
    if (!f) return false;
    if (c.type && f.type !== c.type) return false;
    if ("optional" in c && !!f.optional !== c.optional) return false;
    if ("default" in c && !eqVal(f.default, c.default)) return false;
    if ("min" in c && !(typeof f.min === "number" && f.min >= c.min)) return false;
    if ("readOnly" in c && !!f.readOnly !== c.readOnly) return false;
    if (c.format && f.format !== c.format) return false;
    if (c.values && !(c.valuesExact ? sameSet(arr(f.values), c.values) : hasAll(f.values, c.values))) return false;
    return true;
  },
  ref: (s, c) => {
    const r = findRes(s, c.resource);
    const ref = arr(r?.refs).find((x) => norm(x.resource) === norm(c.parent));
    if (!ref) return false;
    if (c.onDelete && ref.onDelete !== c.onDelete) return false;
    if ("nestedList" in c && !!ref.nestedList !== c.nestedList) return false;
    return true;
  },
  whileParent: (s, c) => {
    const r = findRes(s, c.resource);
    const ref = arr(r?.refs).find((x) => norm(x.resource) === norm(c.parent));
    const w = ref?.whileParent;
    if (!w || !sameSet(arr(w.states), c.states)) return false;
    return !c.operations || !w.operations || hasAll(w.operations, c.operations);
  },
  stateField: (s, c) => {
    const r = findRes(s, c.resource);
    return !!r?.stateMachine && norm(r.stateMachine.field) === norm(c.field ?? "status") && (!c.values || sameSet(arr(arr(r.fields).find((f) => f.name === r.stateMachine.field)?.values), c.values));
  },
  transition: (s, c) => !!findTransition(findRes(s, c.resource), c),
  guard: (s, c) => {
    const t = findTransition(findRes(s, c.resource), c);
    return !!t && arr(t.guards).some((g) => (norm(g.children) === norm(c.children) || norm(findRes(s, g.children)?.name) === norm(c.children)) && (c.min === undefined || (typeof g.min === "number" && g.min >= c.min)) && (c.max === undefined || g.max === c.max));
  },
  effect: (s, c) => {
    const r = findRes(s, c.resource);
    const t = findTransition(r, c);
    return (t?.effect === true) || arr(r?.actions).some((a) => aliasesOf(c).includes(norm(a.name)));
  },
  hook: (s, c) => !!findRes(s, c.resource) && hasAll(findRes(s, c.resource).hooks, [c.hook]) || (c.orAction && arr(findRes(s, c.resource)?.actions).some((a) => (c.orAction.map(norm)).includes(norm(a.name)))),
  action: (s, c) => arr(findRes(s, c.resource)?.actions).some((a) => aliasesOf(c).includes(norm(a.name))) ||
    (c.orTransition && !!findTransition(findRes(s, c.resource), { names: c.names })),
  computed: (s, c) => arr(findRes(s, c.resource)?.computed).some((x) => (!c.name || norm(x.name) === norm(c.name)) && c.formulas.map(formulaKey).includes(formulaKey(x.formula))),
  aggregate: (s, c) => arr(findRes(s, c.resource)?.aggregates).some((a) => a.op === c.op && (norm(a.children) === norm(c.children) || norm(findRes(s, a.children)?.name) === norm(c.children)) && (!c.field || norm(a.field) === norm(c.field)) && (!c.where || JSON.stringify(a.where ?? {}).toLowerCase().includes(JSON.stringify(c.where).toLowerCase().slice(1, -1)))),
  owner: (s, c) => { const r = findRes(s, c.resource); return !!r?.owner && (!c.field || norm(r.owner) === norm(c.field)); },
  perm: (s, c) => {
    const r = findRes(s, c.resource);
    if (!r) return false;
    const rule = effectiveRule(r, c);
    return hasAll(rule, c.includes ?? []) && !(c.excludes ?? []).some((x) => hasAll(rule, [x])) && (!c.exact || sameSet(rule, c.exact));
  },
  auth: (s, c) => !!s.auth && hasAll(s.auth.roles, c.roles),
  job: (s, c) => arr(s.jobs).some((j) => (!c.every || j.every === c.every) &&
    (c.custom ? j.custom === true : !!j.transition && norm(j.transition.resource) === norm(c.resource) && aliasesOf(c).includes(norm(j.transition.name)) &&
      (!c.whereField || Object.keys(j.transition.where ?? {}).some((k) => norm(k) === norm(c.whereField))))),
  webhook: (s, c) => arr(s.webhooks).some((w) => hasAll(w.events, c.events) && (!c.urlEnv || w.urlEnv === c.urlEnv)),
};

/** Scores `spec` against `rubric` ({ checks: [{ id, desc, check, ... }] }). */
export function score(rubric, spec) {
  const results = rubric.checks.map((c) => {
    let ok = false;
    try { ok = !!CHECKS[c.check](spec, c); } catch (e) { ok = false; }
    return { id: c.id, desc: c.desc, ok };
  });
  const passed = results.filter((r) => r.ok).length;
  return { passed, total: results.length, pct: Math.round((1000 * passed) / results.length) / 10, results };
}

// ---------- the edit task: what changed that was not asked for ----------

const stable = (v) => (Array.isArray(v) ? v.map(stable) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, stable(v[k])])) : v);
const keyOf = (x) => (x && typeof x === "object" && typeof x.name === "string" ? `name:${x.name}` : null);

/** Paths at which a and b differ. Arrays of named objects are matched by name, arrays of scalars as sets. */
export function diffPaths(a, b, path = "") {
  if (JSON.stringify(stable(a)) === JSON.stringify(stable(b))) return [];
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.every((x) => typeof x !== "object") && b.every((x) => typeof x !== "object")) return JSON.stringify([...a].sort()) === JSON.stringify([...b].sort()) ? [] : [path];
    const m = new Map(a.map((x, i) => [keyOf(x) ?? `#${i}`, x]));
    const n = new Map(b.map((x, i) => [keyOf(x) ?? `#${i}`, x]));
    const out = [];
    for (const k of new Set([...m.keys(), ...n.keys()])) {
      if (!m.has(k)) out.push(`${path}[${k}] added`);
      else if (!n.has(k)) out.push(`${path}[${k}] removed`);
      else out.push(...diffPaths(m.get(k), n.get(k), `${path}[${k}]`));
    }
    return out;
  }
  if (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
    const out = [];
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!(k in a)) out.push(`${path}.${k} added`);
      else if (!(k in b)) out.push(`${path}.${k} removed`);
      else out.push(...diffPaths(a[k], b[k], `${path}.${k}`));
    }
    return out;
  }
  return [path];
}

/**
 * Unrelated changes: the diff of `before` against `after`, minus what the edit request asks for. The allowed changes are
 * the new resource, the Ticket's new field / transition / cancel permission / any aggregates or ... and new jobs.
 */
export const ALLOWED = {
  edit: [
    /^\.resources\[name:SlaPolicy\] added$/i,
    /^\.resources\[name:Ticket\]\.fields\[name:breached\] added$/,
    /^\.resources\[name:Ticket\]\.stateMachine\.transitions\[name:cancel\] added$/,
    /^\.resources\[name:Ticket\]\.permissions\.actions\.cancel added$/,
    /^\.jobs\[name:[^\]]+\] added$/,
  ],
  editbig: [
    /^\.resources\[name:Referral\] added$/i,
    /^\.resources\[name:Patient\]\.fields\[name:insuranceNumber\] added$/,
    /^\.resources\[name:Appointment\]\.stateMachine\.transitions\[name:reschedule\] added$/,
    /^\.resources\[name:Appointment\]\.permissions\.actions\.reschedule added$/,
    /^\.webhooks\[name:clinic-events\]\.events$/,
  ],
};
export function editDiff(before, after, allowed = ALLOWED.edit) {
  return diffPaths(before, after).filter((p) => !allowed.some((re) => re.test(p)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [rubricFile, specFile] = process.argv.slice(2);
  const r = score(JSON.parse(readFileSync(rubricFile, "utf8")), JSON.parse(readFileSync(specFile, "utf8")));
  for (const x of r.results) console.log(`${x.ok ? "ok  " : "FAIL"} ${x.id} ${x.desc}`);
  console.log(`${r.passed}/${r.total} = ${r.pct}%`);
  process.exit(r.passed === r.total ? 0 : 1);
}
