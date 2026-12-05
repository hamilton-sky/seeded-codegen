// v2 spec: an HTTP CRUD API. As in v1, the AI model only fills in this object; it never writes code.
import { businessErrors } from "./business";
import type { Filter } from "./filters";
import { houseSpecJsonSchema } from "./house-schema";
import { uiOptionErrors, type ResourceUi } from "./ui-options";
import { layoutErrors } from "./validate-layout";
import { checkErrors } from "./validate-checks";
import { fieldOptionErrors } from "./validate-fields";
import { limitErrors } from "./validate-limits";
import { listErrors } from "./validate-lists";
import { presentationErrors, TONES } from "./validate-presentation";
import { kindErrors } from "./validate-kinds";
import { ruleErrors } from "./validate-rules";
import { deprecatedErrors } from "./validate-deprecated";
import { storageErrors } from "./validate-storage";
import { hookAndActionValidator } from "./validate-hooks";
import { fileErrors } from "./validate-files";
import { iconErrors } from "./icons";

/**
 * `datetime`, `text`, `money`, `url`, `phone`, `percent` and `tags`, and the `file` and `image` of attachments, are the
 * house stack's (spec.md § Interfaces); the v2 schema (API_SPEC_JSON_SCHEMA) stays the four it was, and
 * HOUSE_SPEC_JSON_SCHEMA adds the rest.
 */
export type FieldType = "string" | "number" | "integer" | "boolean" | "datetime" | "text" | "money" | "url" | "phone" | "percent" | "tags" | "file" | "image";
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
  /**
   * House stack only. Numbers only: strict bounds, `"exclusiveMin": 0` means "more than 0" (a length, a price). Not with
   * `min` (or `max`) on the same side.
   */
  exclusiveMin?: number;
  exclusiveMax?: number;
  /** House stack only. Text, url and phone only (not a date or a field with `values`): the length of the text, in characters. */
  minLength?: number;
  maxLength?: number;
  /** House stack only. What people call the field: the form's label, the column header, the name in every message. Default: the name, split into words. */
  label?: string;
  /** House stack only. On a field with `values`: how each value is badged, `{ "overdue": "danger" }`. Values left out get a tone from their name (done, paid, active are success; cancelled, failed danger; blocked, overdue warning), else neutral. */
  tones?: Record<string, Tone>;
  /** Strings only. date: a calendar date written YYYY-MM-DD. */
  format?: "email" | "date";
  /** House stack only. Money only: the ISO 4217 code of the currency (EUR, USD, JPY); it fixes the decimals (2, 0, 3...). */
  currency?: string;
  /** House stack only. Tags only: how many tags the field holds, at least and at most (default 0 and 20). */
  minItems?: number;
  maxItems?: number;
  /** Strings only: the field takes only one of these. */
  values?: string[];
  /**
   * House stack only. `file` and `image` fields: the content types the field takes, exact (`application/pdf`) or a family
   * (`image/*`); default for `file` is pdf, images and text (plain, csv), for `image` the raster images (png, jpeg, gif, webp).
   */
  accept?: string[];
  /** House stack only. `file` and `image` fields: the largest file in bytes (default 10 MiB, at most 100 MiB). */
  maxBytes?: number;
  /** Set on create, never changed after: 400 if sent to replace or update. */
  immutable?: boolean;
  /**
   * House stack only. Set by the server, never by a client: left out of every request body (a value sent is ignored),
   * stored with its default on create, shown read-only in the UI. Needs a default. A transition's effect or a hook
   * may change it, e.g. an order's `total` that `place` works out.
   */
  readOnly?: boolean;
  /** House stack only. With `unique`, strings only: two values that differ only in case (`Ann@x.io`, `ann@x.io`) are the same value. */
  ignoreCase?: boolean;
  /** House stack only, needs `auth`. A string field holding the id of a signed-in user (an assignee): list filters take `me` for it. */
  user?: boolean;
  /** House stack only (safe migrations). The field's name before this change: the column is renamed, its values kept. Remove it once the change has been built. */
  renamedFrom?: string;
  /** House stack only (safe migrations). The first step of dropping a field: the column stays in the database (nullable) and the field leaves the API, the forms and the tests. Drop the field in a later change. */
  deprecated?: boolean;
  /** House stack only (safe migrations). A new field filled once from an existing field of the previous version when it is added. Remove it once the change has been built. */
  backfillFrom?: string;
  /**
   * House stack only (existing databases, see docs/adopt.md). The column's name in the database when it is not the field's
   * name in snake case: `postTitle`, `ISBN`. The API and the code keep the field's name; only the SQL uses the column.
   */
  column?: string;
};

export type Ref = {
  /** The parent resource's name. */
  resource: string;
  /** The field on this resource holding the parent's id, e.g. "authorId". Always a required string. */
  field: string;
  /** restrict: deleting a parent that still has children is 409. cascade: children are deleted too. */
  onDelete: "restrict" | "cascade";
  /** House stack only (existing databases). The foreign key column's name when it is not the field's name in snake case. */
  column?: string;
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

/** How a status shows as a badge: the colors every kit has. `info` is for a state that is neither good nor bad news (new, draft). */
export type Tone = (typeof TONES)[number];
export { TONES };

export type WhileParent = { states: string[]; operations?: ("create" | "update" | "delete")[] };

/** POST /<path>/:id/<action> with {"<input>": integer} adds input to an integer field. */
export type Counter = { action: string; field: string; input: string; floor?: number; ceiling?: number };

export type Resource = {
  name: string;
  /** House stack only (safe migrations). The resource's name before this change: its table is renamed, its rows kept. Remove it once the change has been built. */
  renamedFrom?: string;
  path: string;
  /** House stack only (existing databases). The table's name when it is not the path with `_` for `-`: `BlogPosts`, `tbl_orders`. */
  table?: string;
  /**
   * House stack only (existing databases). The primary key when it is not a text column called `id`: `type` is how the
   * database stores it (`text`, `uuid`, `integer`), `column` its name (`sku`, `order_id`). The API still names it `id`,
   * and an integer or a uuid is still a string there (`"42"`); a ref to the resource has the same column type.
   */
  id?: { type: "text" | "uuid" | "integer"; column?: string };
  fields: Field[];
  refs: Ref[];
  operations: Operation[];
  /** House stack only. The field or fields (at most 3, joined with " · ") that name a record: its heading, its first column, its label in a select and in the delete dialog. Default: the first required text field called name, title, label, subject, summary, reference, code or email, else the first text field. */
  title?: string | string[];
  /**
   * Fields usable as query parameters on list. A name is an exact match (`?status=open`); an object picks how it
   * matches (see Filter). The v2 JSON schema takes names only; the house schema takes both.
   */
  filters: (string | Filter)[];
  /** The default order of list; in the house stack `?sort=` (see `sortable`) overrides it. */
  sort?: { field: string; caseInsensitive?: boolean };
  /** House stack only. The fields `?sort=<field>` and `?sort=-<field>` (descending) may order list by; any other is a 400. */
  sortable?: string[];
  /**
   * House stack only. `?q=<words>` on list: every word must be a case-insensitive substring of at least one of `fields`
   * (text fields). Left out, the title fields (see `title`) are searched, so every list with a text title has a search box.
   */
  search?: { fields: string[] };
  /**
   * House stack only. Many-to-many: each entry gives the resource an array field (`tagIds`) of the ids of rows of another
   * resource, kept in a join table. See Link.
   */
  links?: Link[];
  /** When set, list takes limit/offset and returns {items, total}; otherwise list returns an array. */
  paginate?: { defaultLimit: number; maxLimit: number };
  counters: Counter[];
  /** House stack only: the hooks src/server/<kebab>.custom.ts exports and the router calls. */
  hooks?: HookName[];
  /** House stack only: the fields a hook may set or change; generated tests assert them for presence and type only. */
  hookSets?: string[];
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
  /**
   * House stack only. Rules between two fields of the row, e.g. `{ "left": "endDate", "op": "gte", "right": "startDate" }`:
   * checked on create, replace and update (a PATCH against the row as it will be stored) and by a database CHECK. A rule is
   * skipped while either field is empty. The fields are both numbers, or both `format: "date"` (`ne` also takes two texts).
   */
  compare?: Compare[];
  /**
   * House stack only. CSV files: `export` adds GET /<path>.csv (the list, with the list's filters, as a spreadsheet) and
   * `import` adds POST /<path>/import (a text/csv body; every row in or none). Who may: `exportRule` (default: the read rule)
   * and `importRule` (default: the create rule).
   */
  csv?: Csv;
  /**
   * House stack only, with --ui. How the UI shows this resource: `view: "board"` draws its list as a status board, a
   * column per state of its stateMachine (needs one); `detail: "sheet"` opens a row in a side sheet over the list, kept in
   * `?open=<id>`; `childTabs: true` shows its nested lists as tabs on the detail page. Each part is optional.
   */
  ui?: ResourceUi;
  /** House stack only. Several fields that are unique together, with a condition and without case. See UniqueRule. */
  unique?: UniqueRule[];
  /** House stack only. Intervals of this resource that may not overlap, per scope. See NoOverlap. */
  noOverlap?: NoOverlap | NoOverlap[];
  /** House stack only. A human record number the server gives each new row: `CT-2027-0042`. See NumberRule. */
  number?: NumberRule;
  /** House stack only. Soft delete: `POST /:id/archive` and `/restore`, archived rows hidden unless `?archived=true`, and read-only. */
  archive?: boolean;
  /** House stack only. A count, a sum or a value of this resource's rows bounded by a number or by a field of the parent. See Capacity. */
  capacity?: Capacity[];
  /** House stack only. A number or date that may not go down from one row to the next of the same parent. See Monotonic. */
  monotonic?: Monotonic[];
};

export type Csv = { export?: boolean; import?: boolean; exportRule?: Rule; importRule?: Rule };

export type { Filter, FilterMatch } from "./filters";

/**
 * House stack only. A many-to-many link to rows of `resource` that carries no data of its own (a post's tags, a
 * session's speakers). `field` (e.g. "tagIds") is the array of ids the API takes and answers on create, replace and
 * update; sending it replaces the whole set. A link with data of its own (a role, a quantity) is a resource with two refs.
 */
export type Link = { resource: string; field: string; label?: string };

/**
 * House stack only. `["roomId", "day"]` (the fields are unique together), or `{ fields, where?, ignoreCase?, name?, message? }`:
 * `where` limits the rule to the rows it matches (a live application per candidate: `{ "stage": { "not": "rejected" } }`),
 * `ignoreCase` compares the text fields without case, `name` is the database constraint's name and `message` replaces the
 * generated "A booking with this room and day already exists". A duplicate is a 409.
 */
export type UniqueRule = string[] | { fields: string[]; where?: Where; ignoreCase?: boolean; name?: string; message?: string };

/**
 * House stack only. Two rows with the same `per` values (a room, a practitioner; none: all rows) may not have intervals
 * `[start, end)` that overlap: one that ends when the next starts is fine. Checked inside the write's transaction, after taking a
 * lock for the scope, so two requests at once cannot both pass. `where` limits the rule to the rows it matches (only
 * `status: booked` rows hold a slot). An overlap is a 409.
 */
export type NoOverlap = { start: string; end: string; per?: string[]; where?: Where; message?: string };

/**
 * House stack only. The server fills `field` (a plain text field) on create with `pattern`: text with `{YYYY}`, `{YY}` and
 * one run of `N` for the counter, e.g. `CT-{YYYY}-{NNNN}` is `CT-2027-0042`. The counter is taken in the create's transaction
 * (no two rows share a number, a refused create gives its number back). `resetYearly` starts again at 1 each year.
 */
export type NumberRule = { field: string; pattern: string; resetYearly?: boolean };

/**
 * House stack only. For this resource's rows with the same `per` value (a ref to the parent, or any field), the number of
 * rows (default), the `sum` of a number field, or each row's `each` value, may be at most `max`: a number, or a field of the
 * parent, `{ "parent": "capacity" }`. `where` limits the rows counted. Count and sum over the limit are a 409, `each` a 400.
 */
export type Capacity = { per: string; sum?: string; each?: string; max: number | { parent: string }; where?: Where; message?: string };

/**
 * House stack only. Among rows with the same `per` values, in the order of `by` (default: when they were created), `field`
 * may not go down (with `strict`: must go up): a new row, or an edit, must fit between its neighbours. A 400 naming the field.
 */
export type Monotonic = { field: string; per?: string[]; by?: string; strict?: boolean; message?: string };

/** `left <op> right` must hold: lt, lte, gt, gte or ne. `message` replaces the generated "End date must be after start date". */
export type Compare = { left: string; op: "lt" | "lte" | "gt" | "gte" | "ne"; right: string; message?: string };
export const COMPARE_OPS: readonly Compare["op"][] = ["lt", "lte", "gt", "gte", "ne"];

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
  /** House stack only. How each state shows as a badge (see Field.tones); an alternative to putting `tones` on the field. */
  tones?: Record<string, Tone>;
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
  /** House stack only, with --ui. A Lucide icon name shown on its button, e.g. "check" or "send". */
  icon?: string;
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
export type ComputedField = { name: string; type: "number" | "integer" | "money"; formula: string; /** A money field's currency. */ currency?: string };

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
 * With `providers`, people really sign in (a sign-in page, a session cookie): "password" (email and password) and/or
 * "google". The session feeds the same identify, so rules are unchanged; the headers are no longer read. A new user
 * gets `defaultRole` (one of `roles`) or no role. Not with `custom`.
 * With `workspaces` (needs `providers`), every resource's rows belong to one workspace and a person sees only the
 * rows of the workspace they have open: they create workspaces, switch between them and add people to them. A
 * person's role is their role in the open workspace (`admin`, which the app adds to `roles`, is a workspace's creator
 * and may add people), so the same rules give each workspace its own staff.
 */
export type Auth = { roles: string[]; custom?: boolean; providers?: AuthProvider[]; defaultRole?: string; workspaces?: boolean };

/** How a person signs in once `auth.providers` is set: a password the app keeps, or Google (OpenID Connect). */
export type AuthProvider = "password" | "google";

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
export type ApiSpec = { resources: Resource[]; checks?: Check[]; ui?: UiSpec; auth?: Auth; audit?: true | Audit; jobs?: Job[]; webhooks?: Webhook[] };

/**
 * House stack only, needs `auth`. `audit: true` keeps an append-only log of every create, update, delete, transition,
 * action and counter: who did it, when, in which workspace, to which row, and the changed fields before and after,
 * written in the same transaction as the change. `GET /audit` reads it (filter by resource, row id, user, action);
 * `readers` are the roles that may (default with `auth.workspaces`: `admin`; otherwise required); `resources` narrows
 * the log to the named resources (default: all). Every audited resource's page gets a History panel.
 */
export type Audit = { readers?: string[]; resources?: string[] };

/**
 * House stack only, with --ui: how the generated UI looks. `kit` is the component library (panel-frame-ui, shadcn,
 * mui), `theme` one of src/web/themes.ts (default, dark-compact, ocean, paper, terminal), `motion` how much it
 * animates (none, subtle, full), `layout` where the navigation sits (auto, sidebar, topbar), `home` what /ui/ shows (auto, list, dashboard). Every part is optional: panel-frame-ui, default, subtle.
 */
export type UiSpec = { kit?: "panel-frame-ui" | "shadcn" | "mui"; theme?: string; motion?: "none" | "subtle" | "full"; layout?: "auto" | "sidebar" | "topbar"; home?: "auto" | "list" | "dashboard" };

export type HookName = "beforeCreate" | "afterCreate" | "beforeUpdate" | "afterUpdate" | "beforeDelete";
/** A custom action: `name` matches ^[a-z][a-z0-9-]*$; `label` is the button text. */
/** `icon`: a Lucide icon name for its button (src/http/icons.ts). */
export type CustomAction = { name: string; label?: string; icon?: string };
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
      // The kinds of the house stack take their own bounds and defaults (validate-kinds.ts checks them).
      const numeric = f.type === "number" || f.type === "integer" || f.type === "percent" || f.type === "money";
      const ownDefault = !["string", "number", "integer", "boolean"].includes(f.type);
      if ((f.min !== undefined || f.max !== undefined) && !numeric) errors.push(`${r.name}.${f.name}: min/max only apply to number or integer fields.`);
      if (f.min !== undefined && f.max !== undefined && f.min > f.max) errors.push(`${r.name}.${f.name}: min is greater than max.`);
      if (f.format && f.type !== "string") errors.push(`${r.name}.${f.name}: format only applies to string fields.`);
      if (f.default !== undefined && !ownDefault) {
        const t = typeof f.default;
        const ok = f.type === "string" ? t === "string" : f.type === "boolean" ? t === "boolean" : t === "number" && (f.type !== "integer" || Number.isInteger(f.default));
        if (!ok) errors.push(`${r.name}.${f.name}: default must be a ${f.type}.`);
      }
      if (f.default !== undefined && f.optional) errors.push(`${r.name}.${f.name}: use either optional or default, not both.`);
      if (f.unique && f.optional) errors.push(`${r.name}.${f.name}: a unique field cannot be optional.`);
    }
    for (const ref of r.refs) {
      if (!names.has(ref.resource)) errors.push(`${r.name} refers to unknown resource "${ref.resource}". Known: ${[...names].join(", ")}.`);
      if (ref.resource === r.name) errors.push(`${r.name} cannot refer to itself.`);
      if (fields.has(ref.field)) errors.push(`${r.name}.${ref.field} is the ref field for ${ref.resource}; remove it from fields.`);
      fields.set(ref.field, { name: ref.field, type: "string", immutable: false });
    }
    // A many-to-many link's field (`tagIds`) can be filtered on: `?tagIds=<id>` keeps the rows linked to that row.
    for (const l of r.links ?? []) if (typeof l?.field === "string" && !fields.has(l.field)) fields.set(l.field, { name: l.field, type: "string" });
    if (!r.operations.includes("create")) errors.push(`${r.name}: operations must include "create".`);
    if (r.paginate && r.paginate.defaultLimit > r.paginate.maxLimit) errors.push(`${r.name}: paginate.defaultLimit is greater than maxLimit.`);
    if ((r.paginate || r.sort || r.filters.length) && !r.operations.includes("list")) errors.push(`${r.name}: filters, sort and paginate need the "list" operation.`);
    for (const entry of r.filters) {
      const q = typeof entry === "object" && entry !== null ? entry.field : entry;
      if (typeof q !== "string" || !fields.has(q)) errors.push(`${r.name}: filter "${String(q)}" is not a field. Fields: ${[...fields.keys()].join(", ")}.`);
    }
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

/** JSON Schema of a house-stack spec: API_SPEC_JSON_SCHEMA plus the house stack's additions (src/http/house-schema.ts). */
export const HOUSE_SPEC_JSON_SCHEMA = houseSpecJsonSchema(API_SPEC_JSON_SCHEMA, HOOK_NAMES);

// Moved beside the validators that use them; callers keep importing them from here.
export { actionExportName } from "./validate-hooks";
export { FILTER_MATCHES, filterMatch, filterName } from "./filters";
export { isDateString } from "./validate-fields";

/** The checks each resource gets, in turn: its field options, then its hooks and actions. */
export const RESOURCE_VALIDATORS: readonly ((resource: Resource, spec: ApiSpec) => string[])[] = [fieldOptionErrors, hookAndActionValidator(HOOK_NAMES), listErrors];

/** RESOURCE_VALIDATORS for each resource in turn, so each resource's messages stay together. */
function resourceOptionErrors(spec: ApiSpec): string[] {
  return spec.resources.flatMap((r) => RESOURCE_VALIDATORS.flatMap((validate) => validate(r, spec)));
}

/** The list's entry for `ui`: uiOptionErrors (src/http/ui-options.ts) reads the `ui` value, this reads it off the spec. */
const specUiOptionErrors = Object.defineProperty(
  (spec: ApiSpec): string[] => uiOptionErrors((spec as unknown as { ui?: unknown }).ui),
  "name",
  { value: "uiOptionErrors" },
);

/** The house stack's validators, in the order validateHouseSpec reports their messages. A spec feature adds one. */
export const HOUSE_VALIDATORS: readonly ((spec: ApiSpec) => string[])[] = [validateApiSpec, businessErrors, resourceOptionErrors, checkErrors, specUiOptionErrors, limitErrors, presentationErrors, kindErrors, fileErrors, layoutErrors, iconErrors, ruleErrors, deprecatedErrors, storageErrors];

/**
 * validateApiSpec plus the house stack's checks of `hooks`, `actions`, `checks` and the field options (`format: "date"`,
 * `values`), which validateApiSpec ignores: HOUSE_VALIDATORS' messages, in order. Called only by src/backend/build.ts,
 * so the v2 generator and the seeded trial behave as before. Messages are written for the model to read and fix.
 * Tolerates hooks/actions of the wrong shape (a message, never a crash).
 */
export function validateHouseSpec(spec: ApiSpec): string[] {
  return HOUSE_VALIDATORS.flatMap((validate) => validate(spec));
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
    for (const key of ["hooks", "actions", "hookSets"]) if (r[key] !== undefined && !Array.isArray(r[key])) errors.push(`resources[${i}].${key} must be an array when present.`);
    return undefined;
  });
  return errors;
}
