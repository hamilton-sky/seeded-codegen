// Every key of HOUSE_SPEC_JSON_SCHEMA: which chapter explains it, and one line on what it does. The key list itself comes
// from the schema (so a key added there shows up here and the drift test names it); only the sentences live here.
import { HOUSE_SPEC_JSON_SCHEMA } from "../http/spec";

export type KeyDoc = { chapter: string; doc: string };

/** Every schema key path ("resources.fields.min", "resources.stateMachine.transitions.guards") that has a doc. */
const LIVE: Record<string, KeyDoc> = {
  resources: { chapter: "resources", doc: "the things the app keeps, 1 to 12" },
  "resources.name": { chapter: "resources", doc: "PascalCase, singular: `Order`" },
  "resources.path": { chapter: "resources", doc: "kebab-case, plural: the URL and the menu label" },
  "resources.operations": { chapter: "resources", doc: "create (required), list, get, replace, update, delete" },
  "resources.filters": { chapter: "filters", doc: "fields usable as list filters: a name (exact match) or `{ field, match }` with match `exact`, `any` (several values), `range` (`fMin`/`fMax`, inclusive) or `contains` (`fContains`)" },
  "resources.sortable": { chapter: "filters", doc: "fields a caller may sort the list by, `?sort=f` or `?sort=-f`; any other is a 400" },
  "resources.search": { chapter: "filters", doc: "`?q=` finds rows whose text fields contain every word typed; default is the title fields" },
  "resources.search.fields": { chapter: "filters", doc: "the text fields `?q=` looks in (1 to 6)" },
  "resources.links": { chapter: "relations", doc: "many-to-many: this resource has any number of another's rows, kept in a join table" },
  "resources.links.resource": { chapter: "relations", doc: "the other resource's name" },
  "resources.links.field": { chapter: "relations", doc: "the array of ids this resource gets, e.g. `tagIds`" },
  "resources.links.label": { chapter: "relations", doc: "what the set is called in the form and the answers' words: `tags`" },
  "resources.sort": { chapter: "resources", doc: "the list's order: `{ field, caseInsensitive? }`" },
  "resources.sort.field": { chapter: "resources", doc: "the field the list sorts by" },
  "resources.sort.caseInsensitive": { chapter: "resources", doc: "sort text without regard to case" },
  "resources.paginate": { chapter: "resources", doc: "list takes limit and offset and answers `{ items, total }`" },
  "resources.paginate.defaultLimit": { chapter: "resources", doc: "page size when none is asked for" },
  "resources.paginate.maxLimit": { chapter: "resources", doc: "the largest page size a caller may ask for" },
  "resources.counters": { chapter: "limits", doc: "buttons that add a whole number to an integer field (stock in/out)" },
  "resources.counters.action": { chapter: "limits", doc: "the route and button name, kebab-case" },
  "resources.counters.field": { chapter: "limits", doc: "the integer field it changes" },
  "resources.counters.input": { chapter: "limits", doc: "the request body key holding the amount" },
  "resources.counters.floor": { chapter: "limits", doc: "the field may not go below this (409); defaults to its `min`" },
  "resources.counters.ceiling": { chapter: "limits", doc: "the field may not go above this (409); defaults to its `max`" },
  "resources.fields": { chapter: "fields", doc: "what one record holds" },
  "resources.fields.name": { chapter: "fields", doc: "camelCase; `id` is generated and may not be declared" },
  "resources.fields.type": { chapter: "field-types", doc: "string, text, number, integer, boolean, datetime, money, url, phone, percent, tags, file or image" },
  "resources.fields.format": { chapter: "field-types", doc: "`email` or `date` (YYYY-MM-DD), on a string" },
  "resources.fields.values": { chapter: "field-types", doc: "a fixed list of 1 to 50 strings: a select, a filter, a badge" },
  "resources.fields.readOnly": { chapter: "fields", doc: "set by the server, never by a client; needs a default" },
  "resources.fields.optional": { chapter: "limits", doc: "may be left out; not together with `default`" },
  "resources.fields.default": { chapter: "limits", doc: "used when left out on create; the field is then not required" },
  "resources.fields.unique": { chapter: "limits", doc: "no two rows share the value (409); not with `optional`" },
  "resources.fields.immutable": { chapter: "limits", doc: "set on create, refused on update (400)" },
  "resources.fields.min": { chapter: "limits", doc: "numbers: inclusive lower bound" },
  "resources.fields.max": { chapter: "limits", doc: "numbers: inclusive upper bound" },
  "resources.refs": { chapter: "relations", doc: "this resource belongs to a parent: adds the parent's id field" },
  "resources.refs.resource": { chapter: "relations", doc: "the parent's name" },
  "resources.refs.field": { chapter: "relations", doc: "the id field this resource gets, e.g. `orderId`" },
  "resources.refs.onDelete": { chapter: "relations", doc: "`restrict` (409 while children exist) or `cascade` (children go too)" },
  "resources.refs.nestedList": { chapter: "relations", doc: "adds GET /<parent>/:id/<children> and a list on the parent's page" },
  "resources.refs.whileParent": { chapter: "relations", doc: "children change only while the parent is in given states" },
  "resources.refs.whileParent.states": { chapter: "relations", doc: "the parent's states in which the children may change" },
  "resources.refs.whileParent.operations": { chapter: "relations", doc: "which of create, update, delete it guards (default all)" },
  "resources.stateMachine": { chapter: "state-machines", doc: "the allowed moves of a status field, each a route and a button" },
  "resources.stateMachine.field": { chapter: "state-machines", doc: "the status field: a string with `values` and a `default`" },
  "resources.stateMachine.editable": { chapter: "state-machines", doc: "PATCH may also move the status, along a transition" },
  "resources.stateMachine.transitions": { chapter: "state-machines", doc: "1 to 30 moves" },
  "resources.stateMachine.transitions.name": { chapter: "state-machines", doc: "kebab-case verb; the route and the permission key" },
  "resources.stateMachine.transitions.from": { chapter: "state-machines", doc: "the states it may start from" },
  "resources.stateMachine.transitions.to": { chapter: "state-machines", doc: "the state it moves to" },
  "resources.stateMachine.transitions.label": { chapter: "copy", doc: "the button text; default is the name, capitalised" },
  "resources.stateMachine.transitions.icon": { chapter: "layout", doc: "a Lucide icon name shown before the button text" },
  "resources.stateMachine.transitions.effect": { chapter: "hooks", doc: "the move also changes other things: a custom function runs in the same transaction" },
  "resources.stateMachine.transitions.guards": { chapter: "state-machines", doc: "conditions on the row's children that must hold" },
  "resources.stateMachine.transitions.guards.children": { chapter: "state-machines", doc: "the child resource to count" },
  "resources.stateMachine.transitions.guards.where": { chapter: "state-machines", doc: "which children count: `{ field: value | { not | in | lt | ... } }`" },
  "resources.stateMachine.transitions.guards.min": { chapter: "state-machines", doc: "at least this many matching children" },
  "resources.stateMachine.transitions.guards.max": { chapter: "state-machines", doc: "at most this many matching children" },
  "resources.stateMachine.transitions.guards.message": { chapter: "copy", doc: "the sentence a refused move shows" },
  "resources.computed": { chapter: "computed", doc: "number, integer and money fields the database works out from the row's own numbers and amounts" },
  "resources.computed.name": { chapter: "computed", doc: "camelCase; not a field name" },
  "resources.computed.type": { chapter: "computed", doc: "number, integer or money" },
  "resources.computed.currency": { chapter: "computed", doc: "money: the ISO 4217 code of the amounts in the formula (default EUR)" },
  "resources.computed.formula": { chapter: "computed", doc: "field names, numbers, + - * / and parentheses" },
  "resources.aggregates": { chapter: "computed", doc: "numbers (money for a money field) worked out from this row's children, added to every response" },
  "resources.aggregates.name": { chapter: "computed", doc: "camelCase; not a field name" },
  "resources.aggregates.op": { chapter: "computed", doc: "count, sum, min, max or avg" },
  "resources.aggregates.children": { chapter: "computed", doc: "the child resource" },
  "resources.aggregates.field": { chapter: "computed", doc: "the child's number, integer or money field (not for count)" },
  "resources.aggregates.where": { chapter: "computed", doc: "which children count" },
  "resources.owner": { chapter: "permissions", doc: "the field holding the creating user's id; set by the server" },
  "resources.permissions": { chapter: "permissions", doc: "who may do what; an operation left out is open to anyone" },
  "resources.permissions.create": { chapter: "permissions", doc: "a rule: `anyone`, `user`, `owner` or role names" },
  "resources.permissions.read": { chapter: "permissions", doc: "who may read; a row they may not read is a 404" },
  "resources.permissions.update": { chapter: "permissions", doc: "who may change a row" },
  "resources.permissions.delete": { chapter: "permissions", doc: "who may delete a row" },
  "resources.permissions.actions": { chapter: "permissions", doc: "rules per transition, action or counter; default is the `update` rule" },
  "resources.renamedFrom": { chapter: "migrations", doc: "the resource's name before this change: its table is renamed, its rows kept; remove it once the migration ran" },
  "resources.fields.renamedFrom": { chapter: "migrations", doc: "the field's name before this change: the column is renamed, its values kept; remove it once the migration ran" },
  "resources.fields.deprecated": { chapter: "migrations", doc: "the first step of removing a field: it leaves the API, the forms and the UI, the column stays (nullable); drop the field in a later change" },
  "resources.fields.backfillFrom": { chapter: "migrations", doc: "a new column filled once from an existing field of the previous version (CAST to the new type)" },
  "resources.table": { chapter: "adopt", doc: "the table's name in an existing database when it is not the path with `_` for `-`: `BlogPosts`, `tbl_orders`; the API and the code keep the resource's name" },
  "resources.id": { chapter: "adopt", doc: "the primary key when it is not a text column called `id`: `{ type: text|uuid|integer, column? }`; the API still calls it `id` and it is a string there, an integer included (`\"42\"`)" },
  "resources.id.type": { chapter: "adopt", doc: "how the database stores the key: text, uuid or integer; a ref to the resource has the same column type" },
  "resources.id.column": { chapter: "adopt", doc: "the key column's name when it is not `id` (`sku`, `order_id`)" },
  "resources.fields.column": { chapter: "adopt", doc: "the column's name in an existing database when it is not the field's name in snake case (`postTitle`, `ISBN`); the API keeps the field's name" },
  "resources.refs.column": { chapter: "adopt", doc: "the foreign key column's name when it is not the field's name in snake case" },
  "resources.hooks": { chapter: "hooks", doc: "code the router calls before or after a write, from a `*.custom.ts` file" },
  "resources.actions": { chapter: "hooks", doc: "a custom button and route handled by the custom file" },
  "resources.actions.name": { chapter: "hooks", doc: "kebab-case route name" },
  "resources.actions.label": { chapter: "copy", doc: "the button text" },
  "resources.actions.icon": { chapter: "layout", doc: "a Lucide icon name shown before the button text" },
  auth: { chapter: "permissions", doc: "who is calling: the user's id and role come from headers (or your `identify`)" },
  "auth.roles": { chapter: "permissions", doc: "staff role names, up to 20; may be empty" },
  "auth.custom": { chapter: "hooks", doc: "you write `identify(req)` in auth.custom.ts" },
  "auth.providers": { chapter: "login", doc: "real sign-in: `password` (email and password) and/or `google`; the session feeds identify" },
  "auth.defaultRole": { chapter: "login", doc: "the role a person gets when they sign up (one of `auth.roles`); with providers" },
  "auth.workspaces": { chapter: "workspaces", doc: "`true`: every row belongs to a workspace, people belong to several with a role in each, and a person sees only the open one; needs providers" },
  audit: { chapter: "audit", doc: "`true` or { readers?, resources? }: an append-only log of every create, update, delete and transition, read at GET /audit; needs auth" },
  "audit.readers": { chapter: "audit", doc: "the roles that may read GET /audit; with workspaces the default is `admin`, otherwise required" },
  "audit.resources": { chapter: "audit", doc: "the resource names the log covers; default every resource" },
  jobs: { chapter: "jobs-webhooks", doc: "work the server runs on a timer" },
  "jobs.name": { chapter: "jobs-webhooks", doc: "kebab-case" },
  "jobs.every": { chapter: "jobs-webhooks", doc: "`30s`, `5m`, `1h` or `1d`; from 1s to 7d" },
  "jobs.transition": { chapter: "jobs-webhooks", doc: "apply a transition to every matching row" },
  "jobs.transition.resource": { chapter: "jobs-webhooks", doc: "the resource whose rows move" },
  "jobs.transition.name": { chapter: "jobs-webhooks", doc: "its transition" },
  "jobs.transition.where": { chapter: "jobs-webhooks", doc: "which rows: a date compare may use `\"today\"`" },
  "jobs.custom": { chapter: "hooks", doc: "you write the job in jobs.custom.ts" },
  webhooks: { chapter: "jobs-webhooks", doc: "tell another system when something happens" },
  "webhooks.name": { chapter: "jobs-webhooks", doc: "kebab-case" },
  "webhooks.urlEnv": { chapter: "jobs-webhooks", doc: "the environment variable holding the URL" },
  "webhooks.events": { chapter: "jobs-webhooks", doc: "`Order.created`, `.updated`, `.deleted` or `Order.<transition name>`" },
  checks: { chapter: "checks", doc: "the app's own browser and API tests, as stepper workflows" },
  "checks.name": { chapter: "checks", doc: "snake_case; becomes a file name" },
  "checks.description": { chapter: "checks", doc: "what the check proves, in a sentence" },
  "checks.steps": { chapter: "checks", doc: "1 to 50 stepper blocks" },
  "checks.steps.action": { chapter: "checks", doc: "the block's name, e.g. `app_create`" },
  "checks.steps.description": { chapter: "checks", doc: "the step in words" },
  "checks.steps.extra": { chapter: "checks", doc: "the block's params" },
  ui: { chapter: "style", doc: "how the generated UI looks (with --ui)" },
  "ui.kit": { chapter: "style", doc: "the component library" },
  "ui.theme": { chapter: "style", doc: "colours, radii, density, font" },
  "ui.motion": { chapter: "style", doc: "none, subtle or full" },
  "ui.layout": { chapter: "layout", doc: "`auto`, `sidebar` or `topbar`: where the navigation sits" },
  "ui.home": { chapter: "layout", doc: "`auto`, `list` or `dashboard`: what /ui/ shows" },
  "resources.ui": { chapter: "layout", doc: "how this resource is shown: `{ view?, detail?, childTabs?, icon? }`" },
  "resources.ui.view": { chapter: "layout", doc: "`table` (default) or `board`: a column per state (needs a stateMachine)" },
  "resources.ui.detail": { chapter: "layout", doc: "`page` (default) or `sheet`: a row opens in a side sheet over the list, `?open=<id>`" },
  "resources.ui.icon": { chapter: "layout", doc: "a Lucide icon name (`calendar`, `shopping-cart`): beside its nav link and above its empty list" },
  "resources.ui.childTabs": { chapter: "layout", doc: "nested lists become tabs on the detail page, `?tab=<child path>`" },
  "resources.title": { chapter: "layout", doc: "the field names (up to 3) that name a row" },
  "resources.compare": { chapter: "limits", doc: "rules across two fields of one row: start before end" },
  "resources.compare.left": { chapter: "limits", doc: "the first field" },
  "resources.compare.op": { chapter: "limits", doc: "lt, lte, gt, gte or ne" },
  "resources.compare.right": { chapter: "limits", doc: "the second field" },
  "resources.compare.message": { chapter: "copy", doc: "the sentence shown when the rule fails" },
  "resources.hookSets": { chapter: "hooks", doc: "the fields a hook sets or changes, so the generated tests do not expect their defaults" },
  "resources.fields.label": { chapter: "copy", doc: "the words the UI and messages call the field" },
  "resources.fields.tones": { chapter: "copy", doc: "badge tone per value: success, neutral, warning, danger, info" },
  "resources.fields.exclusiveMin": { chapter: "limits", doc: "numbers: strict lower bound" },
  "resources.fields.exclusiveMax": { chapter: "limits", doc: "numbers: strict upper bound" },
  "resources.fields.minLength": { chapter: "limits", doc: "strings: shortest allowed" },
  "resources.fields.maxLength": { chapter: "limits", doc: "strings, text and urls: longest allowed" },
  "resources.fields.currency": { chapter: "fields", doc: "money: the ISO 4217 code that fixes the scale (EUR 2, JPY 0, KWD 3)" },
  "resources.fields.minItems": { chapter: "limits", doc: "tags: fewest tags allowed" },
  "resources.fields.maxItems": { chapter: "limits", doc: "tags: most tags allowed (default 20)" },
  "resources.stateMachine.tones": { chapter: "copy", doc: "badge tone per state" },
  "resources.fields.accept": { chapter: "attachments", doc: "file and image fields: the content types it takes (`application/pdf`, `image/*`)" },
  "resources.fields.maxBytes": { chapter: "attachments", doc: "file and image fields: the largest upload, in bytes (default 10 MB, at most 100 MB)" },
  "resources.csv": { chapter: "csv", doc: "a spreadsheet export of the list and an import that creates rows from one" },
  "resources.csv.export": { chapter: "csv", doc: "GET /<path>.csv: the list, with its filters, as CSV" },
  "resources.csv.import": { chapter: "csv", doc: "POST /<path>/import: a text/csv body, every line created or none" },
  "resources.csv.exportRule": { chapter: "csv", doc: "who may export (default: who may list)" },
  "resources.csv.importRule": { chapter: "csv", doc: "who may import (default: who may create)" },
  "resources.fields.ignoreCase": { chapter: "business-rules", doc: "unique text compared without case: `Ann` and `ann` are one value" },
  "resources.fields.user": { chapter: "business-rules", doc: "holds a signed-in user's id; `?field=me` lists the caller's rows (needs auth and a filter)" },
  "resources.unique": { chapter: "business-rules", doc: "fields that are unique together, with `where`, `ignoreCase`, `name`, `message`" },
  "resources.noOverlap": { chapter: "business-rules", doc: "no two rows of a scope have overlapping `start`..`end` spans (a double booking)" },
  "resources.number": { chapter: "business-rules", doc: "the server writes a human record number such as `CT-2027-0042`" },
  "resources.number.field": { chapter: "business-rules", doc: "the plain text field that holds the number" },
  "resources.number.pattern": { chapter: "business-rules", doc: "text with `{YYYY}`, `{YY}` and one run of `N` for the counter" },
  "resources.number.resetYearly": { chapter: "business-rules", doc: "the counter starts again at 1 each year (needs a year in the pattern)" },
  "resources.archive": { chapter: "business-rules", doc: "soft delete: archive and restore actions, archived rows hidden and read-only" },
  "resources.capacity": { chapter: "business-rules", doc: "a count, a sum or each value of the rows of one parent, bounded by a number or the parent's field" },
  "resources.capacity.per": { chapter: "business-rules", doc: "the field that groups the rows: the ref to the parent" },
  "resources.capacity.sum": { chapter: "business-rules", doc: "add this number field up (409 over the limit)" },
  "resources.capacity.each": { chapter: "business-rules", doc: "each row's own value of this number field may be at most the limit (400)" },
  "resources.capacity.max": { chapter: "business-rules", doc: "a number, or `{ \"parent\": \"<number field of the parent>\" }`" },
  "resources.capacity.where": { chapter: "business-rules", doc: "which rows count" },
  "resources.capacity.message": { chapter: "copy", doc: "the sentence shown when the limit is passed; `{max}` and `{total}` are filled in" },
  "resources.monotonic": { chapter: "business-rules", doc: "a number or date that may not go down from one row to the next of the same parent" },
  "resources.monotonic.field": { chapter: "business-rules", doc: "the number or date field that may not go down" },
  "resources.monotonic.per": { chapter: "business-rules", doc: "the fields that name the sequence (the vehicle)" },
  "resources.monotonic.by": { chapter: "business-rules", doc: "the field the rows are ordered by; default: when they were created" },
  "resources.monotonic.strict": { chapter: "business-rules", doc: "must go up, an equal value is refused" },
  "resources.monotonic.message": { chapter: "copy", doc: "the sentence shown when the order breaks; `{previous}` and `{next}` are filled in" },
};

export const KEY_DOCS: Record<string, KeyDoc> = LIVE;

type Node = Record<string, unknown>;
const isNode = (v: unknown): v is Node => typeof v === "object" && v !== null;

/** One row of a schema key walk: the dotted path, its JSON type, whether the parent requires it, the allowed values. */
export type KeyRow = { path: string; type: string; required: boolean; allowed?: string; pattern?: string; doc: string; chapter: string };

function describe(node: Node): { type: string; allowed?: string; pattern?: string } {
  const items = isNode(node.items) ? node.items : undefined;
  const t = Array.isArray(node.type) ? (node.type as string[]).join("|") : typeof node.type === "string" ? node.type : "any";
  const allowed = Array.isArray(node.enum) ? (node.enum as unknown[]).map(String).join(" · ") : items && Array.isArray(items.enum) ? (items.enum as unknown[]).map(String).join(" · ") : undefined;
  const type = t === "array" && items ? `${typeof items.type === "string" ? items.type : "object"}[]` : t;
  return { type: node.enum ? "enum" : type, allowed, pattern: typeof node.pattern === "string" ? node.pattern : undefined };
}

/** Walks a JSON Schema's `properties` and array `items`, in declaration order. */
export function schemaKeyRows(schema: unknown = HOUSE_SPEC_JSON_SCHEMA): KeyRow[] {
  const rows: KeyRow[] = [];
  const walk = (s: unknown, prefix: string): void => {
    if (!isNode(s)) return;
    const props = isNode(s.properties) ? s.properties : {};
    const required = Array.isArray(s.required) ? (s.required as string[]) : [];
    for (const [key, v] of Object.entries(props)) {
      const path = prefix ? `${prefix}.${key}` : key;
      const node = isNode(v) ? v : {};
      const known = KEY_DOCS[path];
      rows.push({ path, ...describe(node), required: required.includes(key), doc: known?.doc ?? "", chapter: known?.chapter ?? "" });
      walk(node.items ?? node, path);
    }
  };
  walk(schema, "");
  return rows;
}

/** The chapter a schema key (or its last segment, `whileParent`) belongs to; the full path wins over a bare name. */
export function chapterForKey(key: string): string | undefined {
  if (KEY_DOCS[key]) return KEY_DOCS[key]!.chapter;
  const hits = Object.keys(KEY_DOCS).filter((p) => p === key || p.endsWith(`.${key}`));
  const chapters = new Set(hits.map((p) => KEY_DOCS[p]!.chapter));
  return chapters.size >= 1 ? KEY_DOCS[hits[0]!]!.chapter : undefined;
}

/** The schema paths a bare key name stands for: `min` is `resources.fields.min` and `resources.stateMachine.transitions.guards.min`. */
export function pathsForKey(key: string): string[] {
  return Object.keys(KEY_DOCS).filter((p) => p === key || p.endsWith(`.${key}`));
}

/** The set of schema key paths the house schema declares right now. */
export function schemaKeyPaths(): Set<string> {
  return new Set(schemaKeyRows().map((r) => r.path));
}
