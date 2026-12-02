// v2 spec: an HTTP CRUD API. As in v1, the AI model only fills in this object; it never writes code.
import { uiOptionErrors } from "../web/kits";
import { businessErrors, exportName } from "./business";

export type FieldType = "string" | "number" | "integer" | "boolean";
export type Operation = "create" | "list" | "get" | "replace" | "update" | "delete";

export type Field = {
  name: string;
  type: FieldType;
  /** May be left out on create and replace. */
  optional?: boolean;
  /** Used when the field is left out on create. A field with a default is not required on create. */
  default?: string | number | boolean;
  /** No two rows may share this value: 409 on conflict. */
  unique?: boolean;
  /** Numbers only: inclusive bounds. */
  min?: number;
  max?: number;
  /** Strings only. date: a calendar date written YYYY-MM-DD. */
  format?: "email" | "date";
  /** Strings only: the field takes only one of these. */
  values?: string[];
  /** Set on create, never changed after: 400 if sent to replace or update. */
  immutable?: boolean;
  /**
   * House stack only. Set by the server, never by a client: left out of every request body (a value sent is ignored),
   * stored with its default on create, shown read-only in the UI. Needs a default. A transition's effect or a hook
   * may change it, e.g. an order's `total` that `place` works out.
   */
  readOnly?: boolean;
};

export type Ref = {
  /** The parent resource's name. */
  resource: string;
  /** The field on this resource holding the parent's id, e.g. "authorId". Always a required string. */
  field: string;
  /** restrict: deleting a parent that still has children is 409. cascade: children are deleted too. */
  onDelete: "restrict" | "cascade";
  /** Adds GET /<parent path>/:id/<this path> listing this resource's rows for that parent. */
  nestedList?: boolean;
  /**
   * House stack only. The parent must have a stateMachine. Rows of this resource are added (create, or moved to
   * another parent by update), changed (update, replace, counters, actions) or deleted only while the parent's state is
   * one of `states`; otherwise 409. `operations` narrows which of create, update and delete it guards (default: all).
   * E.g. order lines only while the order is a draft: `{ "states": ["draft"] }`.
   */
  whileParent?: WhileParent;
};

export type WhileParent = { states: string[]; operations?: ("create" | "update" | "delete")[] };

/** POST /<path>/:id/<action> with {"<input>": integer} adds input to an integer field. */
export type Counter = { action: string; field: string; input: string; floor?: number; ceiling?: number };

export type Resource = {
  name: string;
  path: string;
  fields: Field[];
  refs: Ref[];
  operations: Operation[];
  /** Fields usable as exact-match query parameters on list. */
  filters: string[];
  sort?: { field: string; caseInsensitive?: boolean };
  /** When set, list takes limit/offset and returns {items, total}; otherwise list returns an array. */
  paginate?: { defaultLimit: number; maxLimit: number };
  counters: Counter[];
  /** House stack only: the hooks src/server/<kebab>.custom.ts exports and the router calls. */
  hooks?: HookName[];
  /** House stack only: POST /<path>/:id/<name>, handled by src/server/<kebab>.custom.ts. */
  actions?: CustomAction[];
  /** House stack only: the allowed moves of a status field, each its own route and button. See StateMachine. */
  stateMachine?: StateMachine;
  /** House stack only: number fields worked out from the row's other number fields, stored by the database. */
  computed?: ComputedField[];
  /** House stack only: numbers worked out from this row's children, added to every response that holds the row. */
  aggregates?: Aggregate[];
  /**
   * House stack only, needs `auth`. The field (added like a ref field, never in `fields`) that holds the id of the user
   * who created the row: set from the caller on create, never sent by a client, never changed. A rule's "owner" is the
   * user it names.
   */
  owner?: string;
  /** House stack only, needs `auth`. Who may do what; an operation left out is open to anyone. See Permissions. */
  permissions?: Permissions;
};

/**
 * House stack only. A string field with `values` (the states) and a `default` (the state every new row starts in) whose
 * value only moves along `transitions`. The field is server-set: left out of create, replace and update bodies (a value
 * sent on create is ignored), unless `editable`. Each transition is POST /<path>/:id/<name> answering the moved row:
 * 409 when the row's state is not one of `from` or a guard fails, and nothing is written. Its button shows on the detail
 * page, enabled only in a `from` state.
 */
export type StateMachine = {
  /** The status field, declared in `fields` with `values` and a `default`. */
  field: string;
  transitions: Transition[];
  /** PATCH (and PUT) may also set the field, but only to its current value or along a transition from it (else 409). */
  editable?: boolean;
};

export type Transition = {
  /** POST /<path>/:id/<name>; matches ^[a-z][a-z0-9-]*$ and is not also an action or counter name. */
  name: string;
  /** The states it may start from. */
  from: string[];
  /** The state it moves to. */
  to: string;
  /** The button text; default: the name, capitalised. */
  label?: string;
  /** Conditions on the row's children that must all hold, checked after `from`; else 409 with the guard's message. */
  guards?: Guard[];
  /**
   * The row needs more than its state changed (other fields, other tables): src/server/<kebab>.custom.ts exports a
   * function named after the transition (`mark-paid` -> `markPaid`), called after the move in the same transaction
   * with (row after the move, row before, request body, ctx); it returns the row to answer with. A throw undoes it all.
   */
  effect?: boolean;
};

/**
 * Counts this row's children of resource `children` (by its ref to this resource) that match `where`, and requires
 * min <= count <= max. E.g. a project closes only when no task is not done:
 * `{ "children": "Task", "where": { "status": { "not": "done" } }, "max": 0, "message": "every task must be done" }`.
 */
export type Guard = { children: string; where?: Where; min?: number; max?: number; message?: string };

/** Field name -> condition, all of which must hold. */
export type Where = Record<string, Condition>;
/**
 * A value (equal to it), or one of: { not: value }, { in: [values] }, or a comparison { lt | lte | gt | gte: value }.
 * On a date field a comparison's value may be "today" (the server's current date, UTC).
 */
export type Condition = Scalar | { not: Scalar } | { in: Scalar[] } | { lt: Scalar } | { lte: Scalar } | { gt: Scalar } | { gte: Scalar };
export type Scalar = string | number | boolean;

/**
 * A field the database works out from the row's own number fields and keeps up to date: `formula` uses their names,
 * numbers, + - * / and parentheses, e.g. "quantity * unitPrice". Read-only; empty when a field it uses is empty. An
 * integer formula may not divide.
 */
export type ComputedField = { name: string; type: "number" | "integer"; formula: string };

/**
 * A number worked out from this row's children of resource `children` (by its ref to this resource) that match `where`:
 * count, or sum, min, max or avg of the child's number `field`. Added to the row in every response under `name`; count
 * and sum of no children are 0, min, max and avg of none are null. Read-only; not filterable.
 */
export type Aggregate = { name: string; op: "count" | "sum" | "min" | "max" | "avg"; children: string; field?: string; where?: Where };

/**
 * Who may call each operation. A rule lists any of: "anyone" (no user needed), "user" (any signed-in user), "owner"
 * (the user the row's `owner` field names) and role names from `auth.roles`. No user where one is needed is 401; a user
 * the rule does not allow is 403; a row a user may not read is 404, and a list holds only the rows they may read.
 * `actions` names transitions, custom actions and counters; each defaults to the `update` rule.
 */
export type Permissions = {
  create?: Rule;
  read?: Rule;
  update?: Rule;
  delete?: Rule;
  actions?: Record<string, Rule>;
};
export type Rule = string[];

/**
 * House stack only. Who is calling: by default the `x-user-id` header (the user's id) and `x-user-role` (one of
 * `roles`), as set by an auth proxy in front of the app. With `custom`, src/server/auth.custom.ts exports
 * `identify(req)` returning { id, role } or null, e.g. to check a token.
 */
export type Auth = { roles: string[]; custom?: boolean };

/**
 * House stack only. A job the server runs every `every` ("30s", "5m", "1h", "1d"). Either `transition`: applies that
 * transition of `resource` to every row in one of its `from` states that matches `where` (a row a guard refuses is
 * left as it is), e.g. complete every booking whose end is before today; or `custom`: src/server/jobs.custom.ts exports
 * a function named after the job (`send-reminders` -> `sendReminders`), called with ctx.
 */
export type Job = { name: string; every: string; transition?: { resource: string; name: string; where?: Where }; custom?: boolean };

/**
 * House stack only. POSTs each event to the URL in the environment variable `urlEnv`, as JSON
 * { id, event, webhook, resource, row, at }. An event is "<Resource>.created", ".updated", ".deleted" or
 * ".<transition or action name>". Events are stored in the same transaction as the write (never lost, never sent for a
 * write that was undone) and sent in the background, retried with backoff; with WEBHOOK_SECRET set, each carries
 * x-webhook-signature: sha256=<HMAC of the body>.
 */
export type Webhook = { name: string; urlEnv: string; events: string[] };

/** House stack only: a self-test the app's stepper site carries, as a stepper workflow. Never scored. */
export type Check = { name: string; description: string; steps: CheckStep[] };
/** One workflow step from the stepper book: a block, what it does, and its params. */
export type CheckStep = { action: string; description: string; extra?: Record<string, unknown> };
export type ApiSpec = { resources: Resource[]; checks?: Check[]; ui?: UiSpec; auth?: Auth; jobs?: Job[]; webhooks?: Webhook[] };

/**
 * House stack only, with --ui: how the generated UI looks. `kit` is the component library (panel-frame-ui, shadcn,
 * mui), `theme` one of src/web/themes.ts (default, dark-compact, ocean, paper, terminal), `motion` how much it
 * animates (none, subtle, full). Every part is optional: panel-frame-ui, default, subtle.
 */
export type UiSpec = { kit?: "panel-frame-ui" | "shadcn" | "mui"; theme?: string; motion?: "none" | "subtle" | "full" };

export type HookName = "beforeCreate" | "afterCreate" | "beforeUpdate" | "afterUpdate" | "beforeDelete";
/** A custom action: `name` matches ^[a-z][a-z0-9-]*$; `label` is the button text. */
export type CustomAction = { name: string; label?: string };
export const HOOK_NAMES: readonly HookName[] = ["beforeCreate", "afterCreate", "beforeUpdate", "afterUpdate", "beforeDelete"];

const fieldSchema = {
  type: "object",
  additionalProperties: false,
  required: ["name", "type"],
  properties: {
    name: { type: "string", pattern: "^[a-z][A-Za-z0-9]*$" },
    type: { enum: ["string", "number", "integer", "boolean"] },
    optional: { type: "boolean" },
    default: { type: ["string", "number", "boolean"] },
    unique: { type: "boolean" },
    min: { type: "number" },
    max: { type: "number" },
    format: { enum: ["email"] },
    immutable: { type: "boolean" },
  },
} as const;

/** JSON Schema to hand the model as a structured-output schema. */
export const API_SPEC_JSON_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["resources"],
  properties: {
    resources: {
      type: "array",
      minItems: 1,
      maxItems: 12,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "path", "fields", "refs", "operations", "filters", "counters"],
        properties: {
          name: { type: "string", pattern: "^[A-Z][A-Za-z0-9]*$" },
          path: { type: "string", pattern: "^[a-z][a-z0-9-]*$" },
          fields: { type: "array", items: fieldSchema },
          refs: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["resource", "field", "onDelete"],
              properties: {
                resource: { type: "string" },
                field: { type: "string", pattern: "^[a-z][A-Za-z0-9]*$" },
                onDelete: { enum: ["restrict", "cascade"] },
                nestedList: { type: "boolean" },
              },
            },
          },
          operations: { type: "array", items: { enum: ["create", "list", "get", "replace", "update", "delete"] } },
          filters: { type: "array", items: { type: "string" } },
          sort: {
            type: "object",
            additionalProperties: false,
            required: ["field"],
            properties: { field: { type: "string" }, caseInsensitive: { type: "boolean" } },
          },
          paginate: {
            type: "object",
            additionalProperties: false,
            required: ["defaultLimit", "maxLimit"],
            properties: { defaultLimit: { type: "integer", minimum: 1 }, maxLimit: { type: "integer", minimum: 1 } },
          },
          counters: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["action", "field", "input"],
              properties: {
                action: { type: "string", pattern: "^[a-z][a-z0-9-]*$" },
                field: { type: "string" },
                input: { type: "string", pattern: "^[a-z][A-Za-z0-9]*$" },
                floor: { type: "integer" },
                ceiling: { type: "integer" },
              },
            },
          },
        },
      },
    },
  },
} as const;

/** Checks the schema cannot express. Messages are written for the model to read and fix. */
export function validateApiSpec(spec: ApiSpec): string[] {
  const errors: string[] = [];
  const names = new Set<string>();
  const paths = new Set<string>();
  for (const r of spec.resources) {
    if (names.has(r.name)) errors.push(`Resource "${r.name}" is declared twice.`);
    if (paths.has(r.path)) errors.push(`Path "${r.path}" is used twice.`);
    names.add(r.name);
    paths.add(r.path);
  }
  for (const r of spec.resources) {
    const fields = new Map<string, Field>();
    for (const f of r.fields) {
      if (f.name === "id") errors.push(`${r.name}.id is generated; remove it from fields.`);
      if (fields.has(f.name)) errors.push(`${r.name}.${f.name} is declared twice.`);
      fields.set(f.name, f);
      const numeric = f.type === "number" || f.type === "integer";
      if ((f.min !== undefined || f.max !== undefined) && !numeric) errors.push(`${r.name}.${f.name}: min/max only apply to number or integer fields.`);
      if (f.min !== undefined && f.max !== undefined && f.min > f.max) errors.push(`${r.name}.${f.name}: min is greater than max.`);
      if (f.format && f.type !== "string") errors.push(`${r.name}.${f.name}: format only applies to string fields.`);
      if (f.default !== undefined) {
        const t = typeof f.default;
        const ok = f.type === "string" ? t === "string" : f.type === "boolean" ? t === "boolean" : t === "number" && (f.type !== "integer" || Number.isInteger(f.default));
        if (!ok) errors.push(`${r.name}.${f.name}: default must be a ${f.type}.`);
        if (f.optional) errors.push(`${r.name}.${f.name}: use either optional or default, not both.`);
      }
      if (f.unique && f.optional) errors.push(`${r.name}.${f.name}: a unique field cannot be optional.`);
    }
    for (const ref of r.refs) {
      if (!names.has(ref.resource)) errors.push(`${r.name} refers to unknown resource "${ref.resource}". Known: ${[...names].join(", ")}.`);
      if (ref.resource === r.name) errors.push(`${r.name} cannot refer to itself.`);
      if (fields.has(ref.field)) errors.push(`${r.name}.${ref.field} is the ref field for ${ref.resource}; remove it from fields.`);
      fields.set(ref.field, { name: ref.field, type: "string", immutable: false });
    }
    if (!r.operations.includes("create")) errors.push(`${r.name}: operations must include "create".`);
    if (r.paginate && r.paginate.defaultLimit > r.paginate.maxLimit) errors.push(`${r.name}: paginate.defaultLimit is greater than maxLimit.`);
    if ((r.paginate || r.sort || r.filters.length) && !r.operations.includes("list")) errors.push(`${r.name}: filters, sort and paginate need the "list" operation.`);
    for (const q of r.filters) if (!fields.has(q)) errors.push(`${r.name}: filter "${q}" is not a field. Fields: ${[...fields.keys()].join(", ")}.`);
    if (r.sort && !fields.has(r.sort.field)) errors.push(`${r.name}: sort field "${r.sort.field}" is not a field.`);
    const actions = new Set<string>();
    for (const c of r.counters) {
      const f = fields.get(c.field);
      if (!f) errors.push(`${r.name}: counter "${c.action}" uses unknown field "${c.field}".`);
      else if (f.type !== "integer") errors.push(`${r.name}: counter "${c.action}" needs an integer field; "${c.field}" is ${f.type}.`);
      if (actions.has(c.action)) errors.push(`${r.name}: counter action "${c.action}" is declared twice.`);
      actions.add(c.action);
    }
  }
  return errors;
}

/** The custom file's export for an action: its name in camel case, `mark-done` -> `markDone`; `delete` -> `deleteAction`. */
export const actionExportName = (name: string): string => exportName(name, "Action");

/** A calendar date written YYYY-MM-DD (2031-02-30 is not one): the pattern, then the same day read back in UTC. */
export function isDateString(value: unknown): boolean {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(Date.parse(value) || 0).toISOString().slice(0, 10) === value;
}

/**
 * The house stack's field options, `format: "date"` and `values` (spec.md § Interfaces). Tolerates any shape (a
 * message, never a crash); a format on a non-string field is validateApiSpec's message, not repeated here.
 */
function fieldOptionErrors(r: Resource): string[] {
  const errors: string[] = [];
  for (const f of r.fields) {
    const at = `${r.name}.${f.name}`;
    const raw = f as unknown as { format?: unknown; values?: unknown };
    if (raw.format !== undefined && raw.format !== "email" && raw.format !== "date" && f.type === "string") {
      errors.push(`${at}: format must be "email" or "date"; got ${JSON.stringify(raw.format)}.`);
    }
    if (f.type === "string" && raw.format === "date" && typeof f.default === "string" && !isDateString(f.default)) {
      errors.push(`${at}: default must be a date written YYYY-MM-DD; got ${JSON.stringify(f.default)}.`);
    }
    if (raw.values === undefined) continue;
    if (f.type !== "string") {
      errors.push(`${at}: values only apply to string fields.`);
      continue;
    }
    if (raw.format !== undefined) {
      errors.push(`${at}: use either format or values, not both.`);
      continue;
    }
    if (!Array.isArray(raw.values) || raw.values.length < 1 || raw.values.length > 50) {
      errors.push(`${at}: values must be an array of 1 to 50 distinct, non-blank strings.`);
      continue;
    }
    const seen = new Set<string>();
    const before = errors.length;
    raw.values.forEach((v: unknown, i: number) => {
      if (typeof v !== "string") errors.push(`${at}: values[${i}] must be a string; got ${JSON.stringify(v)}.`);
      else if (!v.trim()) errors.push(`${at}: values[${i}] is blank.`);
      else if (v.trim().replace(/\s+/g, " ") !== v) errors.push(`${at}: values[${i}] ${JSON.stringify(v)} has leading, trailing or repeated whitespace.`);
      else if (seen.has(v)) errors.push(`${at}: values[${i}] ${JSON.stringify(v)} is listed twice.`);
      else seen.add(v);
    });
    if (errors.length > before) continue;
    if (typeof f.default === "string" && !seen.has(f.default)) {
      errors.push(`${at}: default ${JSON.stringify(f.default)} is not one of the values: ${[...seen].join(", ")}.`);
    }
    if (f.unique && seen.size < 2) errors.push(`${at}: a unique field with values needs at least two values; it has one.`);
  }
  return errors;
}

/**
 * validateApiSpec plus the house stack's checks of `hooks`, `actions`, `checks` and the field options (`format: "date"`,
 * `values`), which validateApiSpec ignores. Called only by src/backend/build.ts, so the v2 generator and the seeded
 * trial behave as before. Messages are written for the model to read and fix. Tolerates hooks/actions of the wrong
 * shape (a message, never a crash).
 */
export function validateHouseSpec(spec: ApiSpec): string[] {
  const errors = validateApiSpec(spec);
  errors.push(...businessErrors(spec));
  for (const r of spec.resources) {
    errors.push(...fieldOptionErrors(r));
    const raw = r as unknown as { hooks?: unknown; actions?: unknown };
    const hooks: unknown[] = raw.hooks === undefined ? [] : Array.isArray(raw.hooks) ? raw.hooks : (errors.push(`${r.name}: hooks must be an array of hook names.`), []);
    const actions: unknown[] = raw.actions === undefined ? [] : Array.isArray(raw.actions) ? raw.actions : (errors.push(`${r.name}: actions must be an array of { name, label? }.`), []);

    const seenHooks = new Set<string>();
    const canUpdate = r.operations.includes("update") || r.operations.includes("replace") || r.counters.length > 0;
    for (const h of hooks) {
      if (typeof h !== "string" || !(HOOK_NAMES as readonly string[]).includes(h)) {
        errors.push(`${r.name}: hook ${JSON.stringify(h)} is not a hook. Hooks: ${HOOK_NAMES.join(", ")}.`);
        continue;
      }
      if (seenHooks.has(h)) {
        errors.push(`${r.name}: hook "${h}" is listed twice.`);
        continue;
      }
      seenHooks.add(h);
      if ((h === "beforeUpdate" || h === "afterUpdate") && !canUpdate)
        errors.push(`${r.name}: hook "${h}" would never run: the resource has no "update" or "replace" operation and no counter.`);
      if (h === "beforeDelete" && !r.operations.includes("delete")) errors.push(`${r.name}: hook "${h}" would never run: the resource has no "delete" operation.`);
    }

    // The routes an action's POST /<path>/:id/<name> must not shadow.
    const routes = new Map<string, string>();
    for (const c of r.counters) routes.set(c.action, `the counter route POST /${r.path}/:id/${c.action}`);
    for (const child of spec.resources)
      for (const ref of child.refs) if (ref.resource === r.name && ref.nestedList) routes.set(child.path, `the nested list route GET /${r.path}/:id/${child.path}`);
    const names = new Set<string>();
    const exportNames = new Map<string, string>();
    actions.forEach((a, i) => {
      if (typeof a !== "object" || a === null || Array.isArray(a) || typeof (a as { name?: unknown }).name !== "string") {
        errors.push(`${r.name}: actions[${i}] must be an object with a string "name" (and an optional string "label").`);
        return;
      }
      const { name, label } = a as { name: string; label?: unknown };
      if (label !== undefined && typeof label !== "string") errors.push(`${r.name}: action "${name}": label must be a string.`);
      if (!/^[a-z][a-z0-9-]*$/.test(name)) {
        errors.push(`${r.name}: action name ${JSON.stringify(name)} must match ^[a-z][a-z0-9-]*$ (lower-case letters, digits and dashes, starting with a letter).`);
        return;
      }
      if (names.has(name)) {
        errors.push(`${r.name}: action "${name}" is declared twice.`);
        return;
      }
      names.add(name);
      const route = routes.get(name);
      if (route) errors.push(`${r.name}: action "${name}" clashes with ${route}; rename the action.`);
      const exported = actionExportName(name);
      if (!/^[a-z][A-Za-z0-9]*$/.test(exported)) {
        errors.push(`${r.name}: action name ${JSON.stringify(name)} has no function name: use single dashes between words and no dash at the end.`);
        return;
      }
      const other = exportNames.get(exported);
      if (other !== undefined) errors.push(`${r.name}: actions "${other}" and "${name}" would both be exported as ${exported}; rename one.`);
      else exportNames.set(exported, name);
    });
  }
  errors.push(...checkErrors((spec as unknown as { checks?: unknown }).checks));
  errors.push(...uiOptionErrors((spec as unknown as { ui?: unknown }).ui));
  return errors;
}

const CHECK_NAME = /^[a-z][a-z0-9_]{0,40}$/;
const STEP_KEYS = new Set(["action", "description", "extra"]);
const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * The shape of `checks` (a check's `name` becomes a file name in the app). Whether each step's block and params exist
 * is the stepper's to say: src/backend/build.ts validates them with it. Tolerates any shape (a message, never a crash).
 */
function checkErrors(raw: unknown): string[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return [`checks must be an array of { name, description, steps }.`];
  const errors: string[] = [];
  const seen = new Map<string, number>();
  raw.forEach((c: unknown, i: number) => {
    if (!isPlainObject(c)) {
      errors.push(`checks[${i}] must be an object with name, description and steps.`);
      return;
    }
    const { name, description, steps } = c;
    let at = `checks[${i}]`;
    if (typeof name !== "string" || !CHECK_NAME.test(name)) errors.push(`checks[${i}]: name must match ${CHECK_NAME.source}`);
    else {
      at = `checks[${i}] "${name}"`;
      const first = seen.get(name);
      if (first !== undefined) errors.push(`checks[${i}]: name "${name}" is already used by checks[${first}]; check names must be unique.`);
      else seen.set(name, i);
    }
    if (typeof description !== "string" || !description.trim()) errors.push(`${at}: description must be a non-empty string.`);
    if (!Array.isArray(steps) || steps.length < 1 || steps.length > 50) {
      errors.push(`${at}: steps must be an array of 1 to 50 steps.`);
      return;
    }
    steps.forEach((s: unknown, j: number) => {
      if (!isPlainObject(s)) {
        errors.push(`${at}: steps[${j}] must be an object with a string action and description, and an optional object extra.`);
        return;
      }
      if (typeof s.action !== "string") errors.push(`${at}: steps[${j}].action must be a string, the name of a block in the stepper book.`);
      if (typeof s.description !== "string") errors.push(`${at}: steps[${j}].description must be a string.`);
      if (s.extra !== undefined && !isPlainObject(s.extra)) errors.push(`${at}: steps[${j}].extra must be an object of the block's params.`);
      for (const key of Object.keys(s)) {
        if (!STEP_KEYS.has(key)) errors.push(`${at}: steps[${j}] has the key "${key}"; a step has only action, description and extra.`);
      }
    });
  });
  return errors;
}

/** validateHouseSpec assumes the schema's shape; check the parts it walks so a wrong shape is a message, not a crash. */
export function specShapeErrors(value: unknown): string[] {
  const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
  if (!isObject(value) || !Array.isArray(value.resources)) return [`The spec must be a JSON object with a "resources" array.`];
  const errors: string[] = [];
  value.resources.forEach((r: unknown, i: number) => {
    if (!isObject(r)) return errors.push(`resources[${i}] must be an object.`);
    for (const key of ["name", "path"]) if (typeof r[key] !== "string") errors.push(`resources[${i}].${key} must be a string.`);
    for (const key of ["fields", "refs", "operations", "filters", "counters"]) if (!Array.isArray(r[key])) errors.push(`resources[${i}].${key} must be an array.`);
    for (const key of ["hooks", "actions"]) if (r[key] !== undefined && !Array.isArray(r[key])) errors.push(`resources[${i}].${key} must be an array when present.`);
    return undefined;
  });
  return errors;
}
