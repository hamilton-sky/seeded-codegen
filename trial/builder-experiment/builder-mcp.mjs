#!/usr/bin/env node
// Mode B / C server: a stdio MCP server that holds ONE in-memory ApiSpec and lets the model build or change it with tools.
//
//   BUILDER_RUN_DIR   where it writes spec.json (the current spec, after every change), tool-log.jsonl (every call:
//                     name, ok, ms, error) and final.json (when `finish` passed). Required.
//   BUILDER_INITIAL   a spec file to start from (the edit task). Default: an empty spec.
//   BUILDER_TOOLSET   "builder" (default: typed tools) or "patch" (apply_json_patch, RFC 6902, over the whole spec).
//
// Every mutating tool applies what it is given item by item. An item that fails a local check (a name that does not
// exist, a duplicate, a wrong shape) is refused with a message that says what exists and what to do; the rest are
// applied. After a change the whole-spec validator (the generator's own) runs and the problems that change introduced
// are reported, so the model hears about a mistake on the call that made it. `finish` runs the full validator and
// refuses until it passes.
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { validateSpec } from "./lib.mjs";

const DIR = process.env.BUILDER_RUN_DIR;
if (!DIR) throw new Error("BUILDER_RUN_DIR is required");
mkdirSync(DIR, { recursive: true });
const TOOLSET = process.env.BUILDER_TOOLSET || "builder";

let spec = process.env.BUILDER_INITIAL ? JSON.parse(readFileSync(process.env.BUILDER_INITIAL, "utf8")) : { resources: [] };
if (!Array.isArray(spec.resources)) spec.resources = [];
let known = validateSpec(spec); // the validator's messages for the spec as it stands, to tell what a change introduced
const save = () => writeFileSync(join(DIR, "spec.json"), JSON.stringify(spec, null, 2));
save();

const clone = (v) => JSON.parse(JSON.stringify(v));
const names = (list) => list.map((x) => x.name).join(", ") || "(none)";
const findRes = (name) => spec.resources.find((r) => r.name === name);
const cap = (list, n = 25) => (list.length > n ? [...list.slice(0, n), `... and ${list.length - n} more`] : list);

class Refuse extends Error {}
const refuse = (msg) => { throw new Refuse(msg); };
const resOrRefuse = (name) => findRes(name) ?? refuse(`There is no resource "${name}". Resources so far: ${names(spec.resources)}. Create it with add_resource first (names are case-sensitive).`);

// ---------- results ----------

/** Runs the whole-spec validator and says which problems the last change introduced, and which it fixed. */
function afterChange() {
  save();
  const now = validateSpec(spec);
  const added = now.filter((e) => !known.includes(e));
  const fixed = known.filter((e) => !now.includes(e));
  known = now;
  const lines = [];
  if (added.length) lines.push(`Problems this change introduced in the whole spec (fix them with update_item / update_resource / remove, or by adding what is missing):\n${cap(added).map((e) => `- ${e}`).join("\n")}`);
  if (fixed.length) lines.push(`Problems this change fixed: ${fixed.length}.`);
  lines.push(now.length ? `The whole spec has ${now.length} open problem(s) in total (call validate to list them).` : "The whole spec validates.");
  return lines.join("\n");
}

const text = (t, isError = false) => ({ content: [{ type: "text", text: t }], ...(isError ? { isError: true } : {}) });

/** Wraps a handler: logs the call, turns Refuse into an error result. `items` handlers return { done, failed } lists. */
function tool(server, name, description, shape, handler) {
  server.registerTool(name, { description, inputSchema: shape }, async (args) => {
    const t0 = Date.now();
    let result;
    try {
      const r = await handler(args);
      result = typeof r === "string" ? text(r) : r;
    } catch (e) {
      result = text(e instanceof Refuse ? e.message : `Internal error: ${e instanceof Error ? e.message : e}`, true);
    }
    appendFileSync(join(DIR, "tool-log.jsonl"), JSON.stringify({ tool: name, ok: !result.isError, ms: Date.now() - t0, error: result.isError ? result.content[0].text.slice(0, 400) : undefined }) + "\n");
    return result;
  });
}

/**
 * Applies `items` with `apply(item)` (which throws Refuse on a local failure). Reports each failure by its position, and
 * the validator's news. The call counts as failed when any item was refused.
 */
function applyItems(label, items, apply, quiet = false) {
  const done = [];
  const failed = [];
  items.forEach((item, i) => {
    try { apply(item); done.push(item.name ?? item.field ?? item.parent ?? String(i)); } catch (e) {
      if (!(e instanceof Refuse)) throw e;
      failed.push(`${label}[${i}]${item.name ? ` "${item.name}"` : ""}: ${e.message}`);
    }
  });
  const parts = [];
  if (done.length) parts.push(`Applied ${done.length}: ${done.join(", ")}.`);
  if (failed.length) parts.push(`Refused ${failed.length} (not applied; send them again corrected):\n${failed.map((f) => `- ${f}`).join("\n")}`);
  if (done.length && !quiet) parts.push(afterChange());
  return text(parts.join("\n"), failed.length > 0);
}

// ---------- shared pieces ----------

const TYPE = z.enum(["string", "number", "integer", "boolean"]);
const OPS = z.enum(["create", "list", "get", "replace", "update", "delete"]);
const RULE = z.array(z.string()).describe('Who may: "anyone", "user" (any signed-in caller), "owner" (the row\'s owner field; not for create) and/or role names from set_auth.');
const WHERE = z.record(z.string(), z.any()).describe('field -> value, or {"not": v} / {"in": [..]} / {"lt"|"lte"|"gt"|"gte": v}; "today" on a date field.');

const FIELD = z.object({
  name: z.string().describe("camelCase, e.g. dueDate. Not id or createdAt."),
  type: TYPE,
  optional: z.boolean().optional().describe("May be left out on create."),
  default: z.union([z.string(), z.number(), z.boolean()]).optional().describe("Used when left out on create. A field with a default is not required on create."),
  unique: z.boolean().optional(),
  min: z.number().optional().describe("Numbers only, inclusive."),
  max: z.number().optional().describe("Numbers only, inclusive."),
  format: z.enum(["email", "date"]).optional().describe("Strings only. date is written YYYY-MM-DD."),
  values: z.array(z.string()).optional().describe("Strings only: the only allowed values. A state machine's status field needs values and a default."),
  immutable: z.boolean().optional().describe("Set on create, never changed after."),
  readOnly: z.boolean().optional().describe("Set by the server (a hook, an effect), never by a client. Needs a default or optional."),
});

const REF = z.object({
  parent: z.string().describe("Name of the parent resource (it must exist already)."),
  field: z.string().describe('The id field on this resource, e.g. "ticketId".'),
  onDelete: z.enum(["restrict", "cascade"]).describe("restrict: deleting a parent that still has children is 409. cascade: children are deleted too."),
  nestedList: z.boolean().optional().describe("Adds GET /<parent path>/:id/<this path>."),
  whileParent: z.object({ states: z.array(z.string()), operations: z.array(z.enum(["create", "update", "delete"])).optional() }).optional()
    .describe("Writes to this resource only while the parent's state is one of states (the parent needs a state machine). operations narrows it; default all."),
});

const GUARD = z.object({
  children: z.string().describe("A resource that has a ref to this one."),
  where: WHERE.optional(),
  min: z.number().int().optional(),
  max: z.number().int().optional(),
  message: z.string().optional().describe("Returned with the 409 when the guard fails."),
});

const TRANSITION = z.object({
  name: z.string().describe("lower-case with dashes, e.g. check-in. It becomes POST /<path>/:id/<name>."),
  from: z.array(z.string()).describe("States it may start from."),
  to: z.string(),
  label: z.string().optional(),
  guards: z.array(GUARD).optional().describe("Conditions on the row's children that must all hold, else 409."),
  effect: z.boolean().optional().describe("True when the move needs custom code (more than the state changes)."),
});

const COMPUTED = z.object({ name: z.string(), type: z.enum(["number", "integer"]), formula: z.string().describe('Field names of the same row, numbers, + - * / and parentheses, e.g. "quantity * unitPrice".') });
const AGGREGATE = z.object({
  name: z.string(),
  op: z.enum(["count", "sum", "min", "max", "avg"]),
  children: z.string().describe("A resource that has a ref to this one."),
  field: z.string().optional().describe("The child's number field; not for count."),
  where: WHERE.optional(),
});
const ACTION = z.object({ name: z.string().describe("lower-case with dashes"), label: z.string().optional() });
const HOOK = z.enum(["beforeCreate", "afterCreate", "beforeUpdate", "afterUpdate", "beforeDelete"]);
const COUNTER = z.object({ action: z.string(), field: z.string(), input: z.string(), floor: z.number().optional(), ceiling: z.number().optional() });
const SORT = z.object({ field: z.string(), caseInsensitive: z.boolean().optional() });
const PAGINATE = z.object({ defaultLimit: z.number().int(), maxLimit: z.number().int() });

// ---------- item appliers ----------

function addField(r, f) {
  if (r.fields.some((x) => x.name === f.name)) refuse(`${r.name} already has a field "${f.name}". To change it use update_item {kind:"field"}. Fields: ${names(r.fields)}.`);
  if (r.refs.some((x) => x.field === f.name)) refuse(`"${f.name}" is already the ref field of ${r.name}.`);
  if (f.values && f.type !== "string") refuse(`values only apply to string fields; "${f.name}" is ${f.type}.`);
  if ((f.min !== undefined || f.max !== undefined) && f.type !== "number" && f.type !== "integer") refuse(`min/max only apply to number or integer fields; "${f.name}" is ${f.type}.`);
  if (f.format && f.type !== "string") refuse(`format only applies to string fields; "${f.name}" is ${f.type}.`);
  if (f.default !== undefined && f.values && !f.values.includes(f.default)) refuse(`default ${JSON.stringify(f.default)} is not one of values ${JSON.stringify(f.values)}.`);
  r.fields.push(clone(f));
}
function addRef(r, x) {
  findRes(x.parent) ?? refuse(`parent resource "${x.parent}" does not exist. Resources so far: ${names(spec.resources)}. Add the parent first.`);
  if (r.fields.some((f) => f.name === x.field) || r.refs.some((y) => y.field === x.field)) refuse(`${r.name} already has a field or ref named "${x.field}".`);
  const { parent: p, ...rest } = x;
  r.refs.push(clone({ resource: p, ...rest }));
}
function addTransition(r, t) {
  const sm = r.stateMachine ?? refuse(`${r.name} has no state machine. Call set_state_machine first (its field needs values and a default).`);
  if (sm.transitions.some((x) => x.name === t.name)) refuse(`${r.name} already has a transition "${t.name}". Transitions: ${names(sm.transitions)}. To change it use update_item {kind:"transition"}.`);
  const states = r.fields.find((f) => f.name === sm.field)?.values ?? [];
  for (const s of [...t.from, t.to]) if (!states.includes(s)) refuse(`"${s}" is not a state of ${sm.field}. States: ${states.join(", ")}.`);
  for (const g of t.guards ?? []) {
    const child = findRes(g.children) ?? refuse(`guard children "${g.children}" is not a resource. Resources: ${names(spec.resources)}.`);
    if (!child.refs.some((x) => x.resource === r.name)) refuse(`guard children "${g.children}" has no ref to ${r.name}; add one with add_refs on ${g.children} first.`);
    if (g.min === undefined && g.max === undefined) refuse(`a guard needs min, max or both.`);
  }
  sm.transitions.push(clone(t));
}
function addComputed(r, c) {
  if ([...r.fields, ...(r.computed ?? [])].some((x) => x.name === c.name)) refuse(`${r.name} already has a field or computed field "${c.name}".`);
  (r.computed ??= []).push(clone(c));
}
function addAggregate(r, a) {
  if ([...r.fields, ...(r.aggregates ?? [])].some((x) => x.name === a.name)) refuse(`${r.name} already has a field or aggregate "${a.name}".`);
  const child = findRes(a.children) ?? refuse(`children "${a.children}" is not a resource. Resources: ${names(spec.resources)}.`);
  if (!child.refs.some((x) => x.resource === r.name)) refuse(`${a.children} has no ref to ${r.name}; add one with add_refs on ${a.children} first.`);
  if (a.op !== "count" && !a.field) refuse(`${a.op} needs a "field" (a number field of ${a.children}).`);
  (r.aggregates ??= []).push(clone(a));
}

const KINDS = {
  field: { list: (r) => r.fields, key: "name" },
  ref: { list: (r) => r.refs, key: "field" },
  transition: { list: (r) => r.stateMachine?.transitions ?? [], key: "name" },
  computed: { list: (r) => r.computed ?? [], key: "name" },
  aggregate: { list: (r) => r.aggregates ?? [], key: "name" },
  action: { list: (r) => r.actions ?? [], key: "name" },
};
const KIND = z.enum(["resource", "field", "ref", "transition", "computed", "aggregate", "action", "hook", "permission_action", "job", "webhook"]);
const KIND_DOC = 'kind: resource | field | ref (name = its id field) | transition | computed | aggregate | action | hook (name = the hook) | permission_action (an entry of permissions.actions) | job | webhook';

function locate(kind, resource, name) {
  if (kind === "job" || kind === "webhook") {
    const list = kind === "job" ? (spec.jobs ?? []) : (spec.webhooks ?? []);
    const item = list.find((x) => x.name === name) ?? refuse(`There is no ${kind} "${name}". ${kind}s: ${names(list)}.`);
    return { list, item };
  }
  if (!resource) refuse(`kind "${kind}" needs "resource".`);
  const r = resOrRefuse(resource);
  if (kind === "resource") return { r, item: r };
  if (kind === "hook") return { r, list: r.hooks ?? [], item: name };
  if (kind === "permission_action") return { r };
  const k = KINDS[kind];
  const list = k.list(r);
  const item = list.find((x) => x[k.key] === name) ?? refuse(`${r.name} has no ${kind} "${name}". Existing: ${list.map((x) => x[k.key]).join(", ") || "(none)"}.`);
  return { r, list, item };
}

// ---------- the server ----------

const server = new McpServer({ name: "builder", version: "1.0.0" });

const finishTool = () => tool(server, "finish", "Run the generator's full validation on the spec. If it passes the spec is saved and you are done: stop calling tools. If it fails you get every problem; fix them and call finish again.", {}, () => {
  const errors = validateSpec(spec);
  known = errors;
  if (errors.length) return text(`Not finished: the spec has ${errors.length} problem(s):\n${cap(errors, 40).map((e) => `- ${e}`).join("\n")}`, true);
  writeFileSync(join(DIR, "final.json"), JSON.stringify(spec, null, 2));
  return `The spec validates and is saved (${spec.resources.length} resources). You are done.`;
});
const validateTool = () => tool(server, "validate", "List every problem the generator's validator finds in the spec as it stands (an unfinished spec has some). Read-only.", {}, () => {
  const errors = validateSpec(spec);
  known = errors;
  return errors.length ? `${errors.length} problem(s):\n${cap(errors, 40).map((e) => `- ${e}`).join("\n")}` : "The spec validates.";
});
const getSpecTool = () => tool(server, "get_spec", "Read the spec as it stands: all of it, or one resource. Use it to check what you built; it is not needed after every call.", { resource: z.string().optional().describe("A resource name; omit for the whole spec.") }, ({ resource }) => {
  if (resource) return JSON.stringify(resOrRefuse(resource), null, 1);
  return JSON.stringify(spec, null, 1);
});

if (TOOLSET === "builder") {
  tool(server, "set_auth", "Declare who calls the API: the role names rules can use. Needed before any permissions or owner. Calling it again replaces it.", {
    roles: z.array(z.string()).describe("lower-case role names, e.g. [\"agent\",\"admin\"]. Not anyone/user/owner."),
    custom: z.boolean().optional().describe("True to write the identify(req) function yourself later."),
  }, ({ roles, custom }) => { spec.auth = custom ? { roles, custom } : { roles }; return text(`auth set.\n${afterChange()}`); });

  tool(server, "add_resource", "Create a resource, optionally with its fields and refs in the same call (preferred: one call per resource). The id and createdAt fields are generated. Parents of refs must already exist, so create parents first. Business rules (state machine, computed, aggregates, permissions) are added with their own tools afterwards.", {
    name: z.string().describe("PascalCase singular, e.g. Ticket."),
    path: z.string().describe("URL path, lower-case, e.g. tickets."),
    operations: z.array(OPS).describe("Must include create. Leave out update/delete when the request says a row can't be changed or deleted."),
    filters: z.array(z.string()).optional().describe("Fields (or ref fields) usable as exact-match list filters."),
    fields: z.array(FIELD).optional(),
    refs: z.array(REF).optional(),
    owner: z.string().optional().describe("Needs set_auth. A new field holding the id of the creating user, e.g. reporterId; not listed in fields."),
    sort: SORT.optional(), paginate: PAGINATE.optional(),
    hooks: z.array(HOOK).optional().describe("Custom hooks written later, for a rule the spec cannot say."),
    actions: z.array(ACTION).optional().describe("Custom POST /<path>/:id/<name> actions written later."),
    counters: z.array(COUNTER).optional(),
  }, (a) => {
    if (findRes(a.name)) refuse(`Resource "${a.name}" already exists. Use update_resource, add_fields, ... to change it.`);
    const clash = spec.resources.find((r) => r.path === a.path);
    if (clash) refuse(`path "${a.path}" is already used by ${clash.name}.`);
    const r = { name: a.name, path: a.path, fields: [], refs: [], operations: [...a.operations], filters: [...(a.filters ?? [])], counters: clone(a.counters ?? []) };
    for (const k of ["sort", "paginate", "hooks", "actions", "owner"]) if (a[k] !== undefined) r[k] = clone(a[k]);
    spec.resources.push(r);
    const res = applyItems("fields", a.fields ?? [], (f) => addField(r, f), true);
    const res2 = applyItems("refs", a.refs ?? [], (x) => addRef(r, x), true);
    const failed = res.isError || res2.isError;
    const msgs = [res, res2].map((x) => x.content[0].text).filter((t) => !/^$/.test(t));
    return text(`Resource ${a.name} created${(a.fields ?? []).length + (a.refs ?? []).length ? "" : " (no fields or refs yet)"}.\n${msgs.join("\n")}\n${afterChange()}`, failed);
  });

  tool(server, "update_resource", "Change a resource's own settings: path, operations, filters, owner, sort, paginate, hooks, actions, counters. A list you pass replaces the old list. Pass owner null to remove the owner. Fields, refs and rules have their own tools.", {
    resource: z.string(),
    path: z.string().optional(), operations: z.array(OPS).optional(), filters: z.array(z.string()).optional(),
    owner: z.string().nullable().optional(), sort: SORT.nullable().optional(), paginate: PAGINATE.nullable().optional(),
    hooks: z.array(HOOK).optional(), actions: z.array(ACTION).optional(), counters: z.array(COUNTER).optional(),
  }, ({ resource, ...ch }) => {
    const r = resOrRefuse(resource);
    for (const [k, v] of Object.entries(ch)) {
      if (v === undefined) continue;
      if (v === null) delete r[k]; else r[k] = clone(v);
    }
    return text(`${resource} updated.\n${afterChange()}`);
  });

  tool(server, "add_fields", "Add fields to an existing resource (several per call).", { resource: z.string(), fields: z.array(FIELD).min(1) },
    ({ resource, fields }) => { const r = resOrRefuse(resource); return applyItems("fields", fields, (f) => addField(r, f)); });
  tool(server, "add_refs", "Add refs (links to parent resources) to an existing resource. The parent must exist.", { resource: z.string().describe("The child."), refs: z.array(REF).min(1) },
    ({ resource, refs }) => { const r = resOrRefuse(resource); return applyItems("refs", refs, (x) => addRef(r, x)); });

  tool(server, "set_state_machine", "Make a string field of the resource a state machine (the field must already exist with values and a default). Replaces any earlier machine. Optionally give the transitions now; otherwise add them with add_transitions.", {
    resource: z.string(), field: z.string().describe("The status field."), editable: z.boolean().optional().describe("PATCH may also set it, along an unguarded, effect-free transition."),
    transitions: z.array(TRANSITION).optional(),
  }, ({ resource, field, editable, transitions }) => {
    const r = resOrRefuse(resource);
    const f = r.fields.find((x) => x.name === field) ?? refuse(`${resource} has no field "${field}". Fields: ${names(r.fields)}. Add it first with values and a default.`);
    if (f.type !== "string" || !f.values || f.default === undefined) refuse(`"${field}" must be a string field with values (the states) and a default (the starting state). Fix it with update_item {kind:"field"}.`);
    r.stateMachine = editable ? { field, editable, transitions: [] } : { field, transitions: [] };
    const out = applyItems("transitions", transitions ?? [], (t) => addTransition(r, t), true);
    return text(`State machine set on ${resource}.${field}.\n${out.content[0].text}\n${afterChange()}`, out.isError);
  });
  tool(server, "add_transitions", "Add transitions (moves between states) to a resource that has a state machine (several per call). Each becomes POST /<path>/:id/<name> and a button.", { resource: z.string(), transitions: z.array(TRANSITION).min(1) },
    ({ resource, transitions }) => { const r = resOrRefuse(resource); return applyItems("transitions", transitions, (t) => addTransition(r, t)); });

  tool(server, "add_computed", "Add computed fields: numbers the database works out from the row's own number fields.", { resource: z.string(), computed: z.array(COMPUTED).min(1) },
    ({ resource, computed }) => { const r = resOrRefuse(resource); return applyItems("computed", computed, (c) => addComputed(r, c)); });
  tool(server, "add_aggregates", "Add aggregates: numbers worked out from the row's children (count, sum, min, max, avg), added to every response of this resource.", { resource: z.string().describe("The parent."), aggregates: z.array(AGGREGATE).min(1) },
    ({ resource, aggregates }) => { const r = resOrRefuse(resource); return applyItems("aggregates", aggregates, (a) => addAggregate(r, a)); });

  tool(server, "set_permissions", "Set who may do what on a resource. Keys you pass replace those keys; keys you leave out keep their value (a key never set means anyone may). Needs set_auth. A transition, action or counter not named under actions follows the update rule.", {
    resource: z.string(), create: RULE.optional(), read: RULE.optional(), update: RULE.optional(), delete: RULE.optional(),
    actions: z.record(z.string(), RULE).optional().describe("transition / action / counter name -> rule."),
  }, ({ resource, actions, ...ops }) => {
    const r = resOrRefuse(resource);
    if (!spec.auth) refuse(`The spec has no auth yet. Call set_auth with the roles first.`);
    const p = (r.permissions ??= {});
    for (const [k, v] of Object.entries(ops)) if (v !== undefined) p[k] = [...v];
    if (actions) p.actions = { ...(p.actions ?? {}), ...clone(actions) };
    return text(`permissions set on ${resource}.\n${afterChange()}`);
  });

  tool(server, "add_jobs", "Add background jobs. Give either transition (apply a transition of a resource to every row matching where, every `every`) or custom: true (code written later).", {
    jobs: z.array(z.object({
      name: z.string(), every: z.string().describe('"30s", "5m", "1h" or "1d" (1s to 7d).'),
      transition: z.object({ resource: z.string(), name: z.string(), where: WHERE.optional() }).optional(), custom: z.boolean().optional(),
    })).min(1),
  }, ({ jobs }) => applyItems("jobs", jobs, (j) => {
    if ((spec.jobs ?? []).some((x) => x.name === j.name)) refuse(`There is already a job "${j.name}".`);
    if (!!j.transition === !!j.custom) refuse(`give exactly one of transition and custom: true.`);
    if (j.transition) {
      const r = resOrRefuse(j.transition.resource);
      const ts = r.stateMachine?.transitions ?? [];
      if (!ts.some((t) => t.name === j.transition.name)) refuse(`${r.name} has no transition "${j.transition.name}". Transitions: ${names(ts)}.`);
    }
    (spec.jobs ??= []).push(clone(j));
  }));
  tool(server, "add_webhooks", 'Add webhooks: POST events to the URL in an environment variable. An event is "<Resource>.created", ".updated", ".deleted" or ".<transition or action name>".', {
    webhooks: z.array(z.object({ name: z.string(), urlEnv: z.string().describe("UPPER_SNAKE_CASE variable name."), events: z.array(z.string()).min(1) })).min(1),
  }, ({ webhooks }) => applyItems("webhooks", webhooks, (w) => {
    if ((spec.webhooks ?? []).some((x) => x.name === w.name)) refuse(`There is already a webhook "${w.name}".`);
    (spec.webhooks ??= []).push(clone(w));
  }));

  tool(server, "update_item", `Change one existing thing by merging \`changes\` into it (a key set to null is removed). ${KIND_DOC}. For permission_action, changes is {"rule": [...]}.`, {
    kind: KIND, resource: z.string().optional().describe("Not for job or webhook."), name: z.string(), changes: z.record(z.string(), z.any()),
  }, ({ kind, resource, name, changes }) => {
    const loc = locate(kind, resource, name);
    if (kind === "permission_action") {
      if (!changes.rule) refuse(`pass {"rule": ["role", ...]}.`);
      ((loc.r.permissions ??= {}).actions ??= {})[name] = clone(changes.rule);
    } else if (kind === "hook") refuse(`a hook has nothing to change; use remove, then update_resource hooks.`);
    else for (const [k, v] of Object.entries(changes)) { if (v === null) delete loc.item[k]; else loc.item[k] = clone(v); }
    if (kind === "ref" && changes.parent) { loc.item.resource = changes.parent; delete loc.item.parent; }
    return text(`${kind} "${name}" updated.\n${afterChange()}`);
  });

  tool(server, "remove", `Delete one thing. ${KIND_DOC}. Things that referred to it become problems; the reply lists them.`, {
    kind: KIND, resource: z.string().optional().describe("Not for job or webhook."), name: z.string(),
  }, ({ kind, resource, name }) => {
    const loc = locate(kind, resource, name);
    if (kind === "resource") spec.resources = spec.resources.filter((x) => x !== loc.r);
    else if (kind === "permission_action") { if (!loc.r.permissions?.actions?.[name]) refuse(`${resource} has no permissions.actions entry "${name}".`); delete loc.r.permissions.actions[name]; }
    else if (kind === "hook") { if (!loc.list.includes(name)) refuse(`${resource} has no hook "${name}". Hooks: ${loc.list.join(", ") || "(none)"}.`); loc.r.hooks = loc.list.filter((h) => h !== name); }
    else if (kind === "job") spec.jobs = spec.jobs.filter((x) => x !== loc.item);
    else if (kind === "webhook") spec.webhooks = spec.webhooks.filter((x) => x !== loc.item);
    else if (kind === "transition") loc.r.stateMachine.transitions = loc.list.filter((x) => x !== loc.item);
    else if (kind === "field") loc.r.fields = loc.list.filter((x) => x !== loc.item);
    else if (kind === "ref") loc.r.refs = loc.list.filter((x) => x !== loc.item);
    else if (kind === "computed") loc.r.computed = loc.list.filter((x) => x !== loc.item);
    else if (kind === "aggregate") loc.r.aggregates = loc.list.filter((x) => x !== loc.item);
    else if (kind === "action") loc.r.actions = loc.list.filter((x) => x !== loc.item);
    return text(`${kind} "${name}" removed.\n${afterChange()}`);
  });

  getSpecTool();
  validateTool();
  finishTool();
} else if (TOOLSET === "patch") {
  const decode = (s) => s.replace(/~1/g, "/").replace(/~0/g, "~");
  const parse = (p) => {
    if (p === "") return [];
    if (!p.startsWith("/")) refuse(`path ${JSON.stringify(p)} is not a JSON Pointer (it must start with "/").`);
    return p.slice(1).split("/").map(decode);
  };
  const describe = (v) => (Array.isArray(v) ? `an array of ${v.length}` : v && typeof v === "object" ? `an object with keys ${Object.keys(v).join(", ") || "(none)"}` : JSON.stringify(v));
  /** The parent container of the pointer's last token, with the token. */
  const walk = (doc, tokens, p) => {
    let cur = doc;
    for (let i = 0; i < tokens.length - 1; i++) {
      const t = tokens[i];
      if (Array.isArray(cur)) { if (!/^\d+$/.test(t) || +t >= cur.length) refuse(`path ${p}: "${t}" is not an index of an array of ${cur.length}.`); cur = cur[+t]; }
      else if (cur && typeof cur === "object") { if (!(t in cur)) refuse(`path ${p}: "${t}" does not exist; here is ${describe(cur)}.`); cur = cur[t]; }
      else refuse(`path ${p}: cannot go into ${describe(cur)} at "${t}".`);
    }
    return cur;
  };
  const get = (doc, p) => {
    const tokens = parse(p);
    if (!tokens.length) return doc;
    const parent = walk(doc, tokens, p);
    const t = tokens[tokens.length - 1];
    const v = Array.isArray(parent) ? parent[+t] : parent?.[t];
    if (v === undefined) refuse(`path ${p}: nothing there; the parent is ${describe(parent)}.`);
    return v;
  };
  const add = (doc, p, value) => {
    const tokens = parse(p);
    if (!tokens.length) return value;
    const parent = walk(doc, tokens, p);
    const t = tokens[tokens.length - 1];
    if (Array.isArray(parent)) {
      const i = t === "-" ? parent.length : /^\d+$/.test(t) ? +t : refuse(`path ${p}: "${t}" is not an array index (use "-" to append).`);
      if (i > parent.length) refuse(`path ${p}: index ${i} is past the end of an array of ${parent.length}.`);
      parent.splice(i, 0, value);
    } else if (parent && typeof parent === "object") parent[t] = value;
    else refuse(`path ${p}: the parent is ${describe(parent)}, not a container.`);
    return doc;
  };
  const remove = (doc, p) => {
    const tokens = parse(p);
    if (!tokens.length) refuse(`cannot remove the whole document.`);
    get(doc, p);
    const parent = walk(doc, tokens, p);
    const t = tokens[tokens.length - 1];
    if (Array.isArray(parent)) parent.splice(+t, 1); else delete parent[t];
    return doc;
  };
  const deepEq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  tool(server, "apply_json_patch", "Change the spec with an RFC 6902 JSON Patch (array of {op, path, value?, from?}; ops add, remove, replace, move, copy, test; paths are JSON Pointers into the spec, e.g. /resources/0/fields/-, array index or - to append). All-or-nothing: if any operation fails, nothing changes and you are told which. Use get_spec to see current indexes.", {
    patch: z.array(z.object({ op: z.enum(["add", "remove", "replace", "move", "copy", "test"]), path: z.string(), value: z.any().optional(), from: z.string().optional() })).min(1),
  }, ({ patch }) => {
    let doc = clone(spec);
    patch.forEach((o, i) => {
      try {
        if (o.op === "add") doc = add(doc, o.path, clone(o.value ?? null));
        else if (o.op === "remove") doc = remove(doc, o.path);
        else if (o.op === "replace") { get(doc, o.path); doc = remove(doc, o.path); doc = add(doc, o.path, clone(o.value ?? null)); }
        else if (o.op === "move") { if (!o.from) refuse(`move needs "from".`); const v = clone(get(doc, o.from)); doc = remove(doc, o.from); doc = add(doc, o.path, v); }
        else if (o.op === "copy") { if (!o.from) refuse(`copy needs "from".`); doc = add(doc, o.path, clone(get(doc, o.from))); }
        else if (!deepEq(get(doc, o.path), o.value)) refuse(`test failed: ${o.path} is ${JSON.stringify(get(doc, o.path)).slice(0, 200)}.`);
      } catch (e) {
        if (e instanceof Refuse) refuse(`Patch refused, nothing changed. Operation ${i} (${o.op} ${o.path}): ${e.message}`);
        throw e;
      }
    });
    if (!doc || !Array.isArray(doc.resources)) refuse(`Patch refused, nothing changed: the result must be an object with a "resources" array.`);
    spec = doc;
    return `Applied ${patch.length} operation(s).\n${afterChange()}`;
  });
  getSpecTool();
  validateTool();
  finishTool();
} else throw new Error(`BUILDER_TOOLSET must be builder or patch, got ${TOOLSET}`);

await server.connect(new StdioServerTransport());
