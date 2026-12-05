import { test } from "node:test";
import { strict as assert } from "node:assert";
import { formatPlan, planMigration } from "./plan";
import { EXIT_MIGRATION_REFUSED } from "./types";

type F = Record<string, unknown>;
const field = (name: string, type = "string", extra: F = {}): F => ({ name, type, ...extra });
const resource = (name: string, path: string, fields: F[], extra: F = {}): F => ({ name, path, fields, refs: [], operations: ["create", "list", "get"], filters: [], counters: [], ...extra });
const spec = (...resources: F[]): F => ({ resources });
const ticket = (fields: F[], extra: F = {}): F => spec(resource("Ticket", "tickets", fields, extra));

const BASE = [field("title"), field("notes", "string", { optional: true })];

/** A table of spec pairs: [name, previous, next, expected "kind:class" list (sorted)]. */
const TABLE: [string, unknown, unknown, string[]][] = [
  ["identical", ticket(BASE), ticket(BASE), []],
  ["new resource", ticket(BASE), spec(resource("Ticket", "tickets", BASE), resource("Tag", "tags", [field("label")])), ["add_table:safe"]],
  ["new optional field", ticket(BASE), ticket([...BASE, field("due", "string", { optional: true })]), ["add_column:safe"]],
  ["new defaulted field", ticket(BASE), ticket([...BASE, field("priority", "string", { default: "normal" })]), ["add_column:safe"]],
  ["new required field, no default", ticket(BASE), ticket([...BASE, field("priority")]), ["add_column:needs-default"]],
  ["new unique optional field", ticket(BASE), ticket([...BASE, field("code", "string", { optional: true, unique: true })]), ["add_column:safe"]],
  ["drop a field", ticket(BASE), ticket([field("title")]), ["drop_column:destructive"]],
  ["drop a resource", spec(resource("Ticket", "tickets", BASE), resource("Tag", "tags", [field("label")])), ticket(BASE), ["drop_table:destructive"]],
  ["type change", ticket([field("n", "integer")]), ticket([field("n", "string")]), ["change_type:destructive"]],
  ["optional -> required", ticket(BASE), ticket([field("title"), field("notes")]), ["make_required:destructive"]],
  ["required -> optional", ticket([field("title")]), ticket([field("title", "string", { optional: true })]), ["make_optional:safe"]],
  ["add unique", ticket(BASE), ticket([field("title", "string", { unique: true }), BASE[1]!]), ["add_unique:destructive"]],
  ["drop unique", ticket([field("title", "string", { unique: true })]), ticket([field("title")]), ["drop_unique:safe"]],
  ["change default", ticket([field("p", "integer", { default: 1 })]), ticket([field("p", "integer", { default: 2 })]), ["change_default:safe"]],
  ["field rename", ticket(BASE), ticket([field("title"), field("details", "string", { optional: true, renamedFrom: "notes" })]), ["rename_column:rename"]],
  ["field rename and widen", ticket([field("n", "integer", { min: 5 })]), ticket([field("count", "integer", { min: 1, renamedFrom: "n" })]), ["rename_column:rename", "widen_limit:safe"]],
  ["resource rename", spec(resource("Ticket", "tickets", BASE)), spec(resource("Issue", "issues", BASE, { renamedFrom: "Ticket" })), ["rename_table:rename"]],
  ["path change keeps the rows", spec(resource("Ticket", "tickets", BASE)), spec(resource("Ticket", "support-tickets", BASE)), ["rename_table:rename"]],
  ["deprecate (expand)", ticket(BASE), ticket([field("title"), field("notes", "string", { optional: true, deprecated: true })]), ["deprecate:safe"]],
  ["deprecate a required field", ticket([field("title"), field("old")]), ticket([field("title"), field("old", "string", { deprecated: true })]), ["deprecate:safe"]],
  ["drop after deprecate (contract)", ticket([field("title"), field("notes", "string", { deprecated: true })]), ticket([field("title")]), ["drop_column:destructive"]],
  ["backfill into a new optional field", ticket([field("points", "integer")]), ticket([field("points", "integer", { deprecated: true }), field("score", "number", { optional: true, backfillFrom: "points" })]), ["add_column:safe", "backfill:safe", "deprecate:safe"]],
  // --- an existing database's names (Resource.table, Field.column, Resource.id): a changed name is a rename, never a drop and an add
  ["table key set: the table is renamed", spec(resource("Ticket", "tickets", BASE)), spec(resource("Ticket", "tickets", BASE, { table: "tbl_tickets" })), ["rename_table:rename"]],
  ["table key removed: the table is renamed back", spec(resource("Ticket", "tickets", BASE, { table: "tbl_tickets" })), spec(resource("Ticket", "tickets", BASE)), ["rename_table:rename"]],
  ["table key equal to the path's table: nothing", spec(resource("Ticket", "tickets", BASE)), spec(resource("Ticket", "tickets", BASE, { table: "tickets" })), []],
  ["column key set: the column is renamed", ticket(BASE), ticket([field("title", "string", { column: "ttl" }), BASE[1]!]), ["rename_column:rename"]],
  ["column key removed: renamed back", ticket([field("title", "string", { column: "ttl" }), BASE[1]!]), ticket(BASE), ["rename_column:rename"]],
  ["column key equal to the snake case: nothing", ticket([field("dueDate", "string")]), ticket([field("dueDate", "string", { column: "due_date" })]), []],
  ["a field renamed in the code only: its column keeps its name", ticket([field("title", "string", { column: "ttl" })]), ticket([field("subject", "string", { column: "ttl", renamedFrom: "title" })]), []],
  ["a ref's column key set", spec(resource("Tag", "tags", [field("label")]), resource("Ticket", "tickets", BASE, { refs: [{ resource: "Tag", field: "tagId", onDelete: "restrict" }] })), spec(resource("Tag", "tags", [field("label")]), resource("Ticket", "tickets", BASE, { refs: [{ resource: "Tag", field: "tagId", column: "TAG", onDelete: "restrict" }] })), ["rename_column:rename"]],
  ["id column renamed", ticket(BASE, { id: { type: "integer" } }), ticket(BASE, { id: { type: "integer", column: "ticket_no" } }), ["rename_column:rename"]],
  ["id column named on a text key", ticket(BASE), ticket(BASE, { id: { type: "text", column: "sku" } }), ["rename_column:rename"]],
  ["id type changed", ticket(BASE), ticket(BASE, { id: { type: "integer" } }), ["change_type:destructive"]],
  ["id uuid -> text keeping the column name is a type change too", ticket(BASE, { id: { type: "uuid" } }), ticket(BASE), ["change_type:destructive"]],
  ["a table and a column renamed together", spec(resource("Ticket", "tickets", BASE)), spec(resource("Ticket", "tickets", [field("title", "string", { column: "ttl" }), BASE[1]!], { table: "T" })), ["rename_column:rename", "rename_table:rename"]],
  // --- numeric bounds, including Phase 1's exclusive ones
  ["raise min", ticket([field("n", "integer", { min: 0 })]), ticket([field("n", "integer", { min: 5 })]), ["narrow_limit:destructive"]],
  ["lower min", ticket([field("n", "integer", { min: 5 })]), ticket([field("n", "integer", { min: 0 })]), ["widen_limit:safe"]],
  ["add min", ticket([field("n", "integer")]), ticket([field("n", "integer", { min: 0 })]), ["narrow_limit:destructive"]],
  ["remove min", ticket([field("n", "integer", { min: 0 })]), ticket([field("n", "integer")]), ["widen_limit:safe"]],
  ["lower max", ticket([field("n", "integer", { max: 10 })]), ticket([field("n", "integer", { max: 5 })]), ["narrow_limit:destructive"]],
  ["raise max", ticket([field("n", "integer", { max: 10 })]), ticket([field("n", "integer", { max: 50 })]), ["widen_limit:safe"]],
  ["min -> exclusiveMin at the same value", ticket([field("n", "number", { min: 0 })]), ticket([field("n", "number", { exclusiveMin: 0 })]), ["narrow_limit:destructive"]],
  ["exclusiveMin -> min at the same value", ticket([field("n", "number", { exclusiveMin: 0 })]), ticket([field("n", "number", { min: 0 })]), ["widen_limit:safe"]],
  ["exclusiveMin lowered", ticket([field("n", "number", { exclusiveMin: 5 })]), ticket([field("n", "number", { exclusiveMin: 1 })]), ["widen_limit:safe"]],
  ["exclusiveMax lowered", ticket([field("n", "number", { exclusiveMax: 10 })]), ticket([field("n", "number", { exclusiveMax: 5 })]), ["narrow_limit:destructive"]],
  ["exclusiveMax added", ticket([field("n", "number")]), ticket([field("n", "number", { exclusiveMax: 5 })]), ["narrow_limit:destructive"]],
  ["min and exclusiveMin: the tighter counts", ticket([field("n", "number", { min: 5, exclusiveMin: 0 })]), ticket([field("n", "number", { min: 5 })]), []],
  // --- string lengths
  ["minLength raised", ticket([field("s", "string", { minLength: 1 })]), ticket([field("s", "string", { minLength: 3 })]), ["narrow_limit:destructive"]],
  ["minLength added", ticket([field("s")]), ticket([field("s", "string", { minLength: 1 })]), ["narrow_limit:destructive"]],
  ["minLength lowered", ticket([field("s", "string", { minLength: 3 })]), ticket([field("s", "string", { minLength: 1 })]), ["widen_limit:safe"]],
  ["maxLength lowered", ticket([field("s", "string", { maxLength: 100 })]), ticket([field("s", "string", { maxLength: 50 })]), ["narrow_limit:destructive"]],
  ["maxLength raised", ticket([field("s", "string", { maxLength: 50 })]), ticket([field("s", "string", { maxLength: 100 })]), ["widen_limit:safe"]],
  ["maxLength removed", ticket([field("s", "string", { maxLength: 50 })]), ticket([field("s")]), ["widen_limit:safe"]],
  // --- compare rules
  ["new compare rule", ticket([field("a", "integer"), field("b", "integer")]), ticket([field("a", "integer"), field("b", "integer")], { compare: [{ left: "a", op: "lt", right: "b" }] }), ["add_compare:destructive"]],
  ["compare rule removed", ticket([field("a", "integer"), field("b", "integer")], { compare: [{ left: "a", op: "lt", right: "b" }] }), ticket([field("a", "integer"), field("b", "integer")]), ["drop_compare:safe"]],
  ["compare message edited", ticket([field("a", "integer"), field("b", "integer")], { compare: [{ left: "a", op: "lt", right: "b" }] }), ticket([field("a", "integer"), field("b", "integer")], { compare: [{ left: "a", op: "lt", right: "b", message: "a first" }] }), []],
  ["compare rule changed", ticket([field("a", "integer"), field("b", "integer")], { compare: [{ left: "a", op: "lt", right: "b" }] }), ticket([field("a", "integer"), field("b", "integer")], { compare: [{ left: "a", op: "lte", right: "b" }] }), ["add_compare:destructive", "drop_compare:safe"]],
  // --- values
  ["values added", ticket([field("s", "string", { values: ["a"] })]), ticket([field("s", "string", { values: ["a", "b"] })]), ["widen_values:safe"]],
  ["values removed", ticket([field("s", "string", { values: ["a", "b"] })]), ticket([field("s", "string", { values: ["a"] })]), ["narrow_values:destructive"]],
  ["values introduced", ticket([field("s")]), ticket([field("s", "string", { values: ["a"] })]), ["narrow_values:destructive"]],
  ["values dropped", ticket([field("s", "string", { values: ["a"] })]), ticket([field("s")]), ["widen_values:safe"]],
  ["values swapped", ticket([field("s", "string", { values: ["a", "b"] })]), ticket([field("s", "string", { values: ["a", "c"] })]), ["narrow_values:destructive", "widen_values:safe"]],
  // --- refs, computed, owner, webhooks
  ["new required ref", spec(resource("Tag", "tags", [field("label")]), resource("Ticket", "tickets", BASE)), spec(resource("Tag", "tags", [field("label")]), resource("Ticket", "tickets", BASE, { refs: [{ resource: "Tag", field: "tagId", onDelete: "restrict" }] })), ["add_column:needs-default"]],
  ["ref onDelete changed", spec(resource("Tag", "tags", [field("label")]), resource("Ticket", "tickets", BASE, { refs: [{ resource: "Tag", field: "tagId", onDelete: "restrict" }] })), spec(resource("Tag", "tags", [field("label")]), resource("Ticket", "tickets", BASE, { refs: [{ resource: "Tag", field: "tagId", onDelete: "cascade" }] })), ["change_ref:safe"]],
  ["ref target changed", spec(resource("Tag", "tags", [field("label")]), resource("Kind", "kinds", [field("label")]), resource("Ticket", "tickets", BASE, { refs: [{ resource: "Tag", field: "tagId", onDelete: "restrict" }] })), spec(resource("Tag", "tags", [field("label")]), resource("Kind", "kinds", [field("label")]), resource("Ticket", "tickets", BASE, { refs: [{ resource: "Kind", field: "tagId", onDelete: "restrict" }] })), ["change_ref:destructive"]],
  ["new computed field", ticket([field("a", "integer")]), ticket([field("a", "integer")], { computed: [{ name: "double", type: "integer", formula: "a * 2" }] }), ["add_column:safe"]],
  ["computed formula changed", ticket([field("a", "integer")], { computed: [{ name: "double", type: "integer", formula: "a * 2" }] }), ticket([field("a", "integer")], { computed: [{ name: "double", type: "integer", formula: "a * 3" }] }), ["change_formula:destructive"]],
  ["owner added", ticket(BASE), ticket(BASE, { owner: "createdBy" }), ["add_column:needs-default"]],
  ["webhooks add the outbox", ticket(BASE), { ...(ticket(BASE) as object), webhooks: [{ name: "w", urlEnv: "U", events: ["Ticket.created"] }] }, ["add_table:safe"]],
  // --- things that are not the database
  ["a label and a title are not schema", ticket(BASE), ticket([field("title", "string", { label: "Name" }), BASE[1]!], { title: "title" }), []],
  ["a tones map is not schema", ticket([field("s", "string", { values: ["a"] })]), ticket([field("s", "string", { values: ["a"], tones: { a: "success" } })]), []],
  ["hookSets are not schema", ticket(BASE), ticket(BASE, { hookSets: ["audit"] }), []],
];

for (const [name, previous, next, expected] of TABLE) {
  test(`plan: ${name}`, () => {
    const plan = planMigration(previous, next);
    assert.deepEqual(plan.errors, [], "no errors");
    assert.deepEqual(plan.ops.map((o) => `${o.kind}:${o.class}`).sort(), [...expected].sort());
    const refused = plan.ops.some((o) => o.class === "destructive" || o.class === "needs-default");
    assert.equal(plan.exitCode, refused ? EXIT_MIGRATION_REFUSED : 0);
    assert.equal(plan.refusals.length, plan.ops.filter((o) => o.refusal).length);
    assert.equal(plan.empty, expected.length === 0);
    // the flag lets every one of them through, with no refusal text left
    const allowed = planMigration(previous, next, { allowDestructive: true });
    assert.equal(allowed.exitCode, 0);
    assert.deepEqual(allowed.refusals, []);
  });
}

test("exit code 7", () => assert.equal(EXIT_MIGRATION_REFUSED, 7));

test("a drop is refused with the expand/contract advice", () => {
  const plan = planMigration(ticket(BASE), ticket([field("title")]));
  assert.equal(plan.exitCode, 7);
  assert.deepEqual(plan.refusals, [
    '- Ticket.notes would be dropped. To keep the data, set "deprecated": true on the field now (the column stays, hidden from the API) and drop it in a later change with --allow-destructive.',
  ]);
  assert.deepEqual(plan.allowed.dropColumns, []);
});

test("--allow-destructive allows the drop and tells the SQL scan so", () => {
  const plan = planMigration(ticket(BASE), ticket([field("title")]), { allowDestructive: true });
  assert.equal(plan.exitCode, 0);
  assert.deepEqual(plan.allowed.dropColumns, ["tickets.notes"]);
});

test("a drop of an already deprecated field is the contract step", () => {
  const plan = planMigration(ticket([field("title"), field("notes", "string", { deprecated: true })]), ticket([field("title")]));
  assert.match(plan.refusals[0]!, /deprecated and would now be dropped for good/);
  assert.equal(plan.ops[0]!.contract, true);
});

test("a dropped and an added field of one type suggest a rename", () => {
  const plan = planMigration(ticket([field("title"), field("notes")]), ticket([field("title"), field("details")]));
  assert.match(plan.refusals.join("\n"), /set "renamedFrom": "notes" on that field/);
  assert.deepEqual(plan.ops.map((o) => `${o.kind}:${o.class}`).sort(), ["add_column:needs-default", "drop_column:destructive"]);
});

test("a dropped table that matches an added one suggests a rename", () => {
  const plan = planMigration(spec(resource("Ticket", "tickets", BASE)), spec(resource("Issue", "issues", BASE)));
  assert.match(plan.refusals.join("\n"), /set "renamedFrom": "Ticket" on it/);
});

test("renamedFrom: column rename carries the SQL names", () => {
  const plan = planMigration(ticket([field("fullName")]), ticket([field("displayName", "string", { renamedFrom: "fullName" })]));
  assert.deepEqual(plan.renameColumns, [{ table: "tickets", from: "full_name", to: "display_name", resource: "Ticket", field: "displayName" }]);
  assert.equal(plan.ops[0]!.line, "~ rename column Ticket.fullName -> Ticket.displayName (keeps all values)");
});

test("renamedFrom: table rename carries the SQL names, and the columns of the renamed table are diffed", () => {
  const plan = planMigration(spec(resource("Ticket", "tickets", BASE)), spec(resource("Issue", "issues", [...BASE, field("sev", "integer", { default: 1 })], { renamedFrom: "Ticket" })));
  assert.deepEqual(plan.renameTables, [{ from: "tickets", to: "issues", resource: "Issue" }]);
  assert.deepEqual(plan.ops.map((o) => `${o.kind}:${o.table}`), ["rename_table:issues", "add_column:issues"]);
});

test("renamedFrom left in after it was applied is a note, not an op", () => {
  const plan = planMigration(ticket([field("details")]), ticket([field("details", "string", { renamedFrom: "notes" })]));
  assert.equal(plan.exitCode, 0);
  assert.equal(plan.empty, true);
  assert.match(plan.notes[0]!, /Ticket.details: "renamedFrom": "notes" was applied already/);
});

test("renamedFrom naming nothing is an error", () => {
  const plan = planMigration(ticket(BASE), ticket([field("title"), field("details", "string", { renamedFrom: "ghost" })]));
  assert.equal(plan.exitCode, 7);
  assert.match(plan.errors[0]!, /"renamedFrom": "ghost" matches no field of Ticket/);
  const r = planMigration(spec(resource("A", "as", BASE)), spec(resource("B", "bs", BASE, { renamedFrom: "Ghost" })));
  assert.match(r.errors[0]!, /matches no resource/);
});

test("two fields claiming one old name is an error", () => {
  const plan = planMigration(ticket([field("a")]), ticket([field("b", "string", { renamedFrom: "a" }), field("c", "string", { renamedFrom: "a" })]));
  assert.ok(plan.errors.length > 0);
});

test("backfillFrom: the column is filled with a cast, once", () => {
  const prev = ticket([field("points", "integer")]);
  const next = ticket([field("points", "integer", { deprecated: true }), field("score", "number", { optional: true, backfillFrom: "points" })]);
  const plan = planMigration(prev, next);
  assert.deepEqual(plan.backfills, [{ table: "tickets", column: "score", from: "points", sqlType: "double precision", resource: "Ticket", field: "score" }]);
  const again = planMigration(next, next);
  assert.deepEqual(again.backfills, []);
  assert.match(again.notes[0]!, /"backfillFrom" only runs when the column is added/);
});

test("backfillFrom naming a missing field is an error", () => {
  const plan = planMigration(ticket(BASE), ticket([...BASE, field("x", "string", { optional: true, backfillFrom: "ghost" })]));
  assert.match(plan.errors[0]!, /"backfillFrom": "ghost" matches no field/);
});

test("a rename in the same pair as a type change is refused as a type change", () => {
  const plan = planMigration(ticket([field("n", "integer")]), ticket([field("count", "string", { renamedFrom: "n" })]));
  assert.deepEqual(plan.ops.map((o) => o.kind).sort(), ["change_type", "rename_column"]);
});

test("allow-destructive puts each destructive kind where the SQL scan looks for it", () => {
  const plan = planMigration(
    spec(resource("Ticket", "tickets", [field("a", "integer"), field("b", "string", { optional: true }), field("c"), field("gone")]), resource("Old", "old", [field("x")])),
    spec(resource("Ticket", "tickets", [field("a", "string"), field("b"), field("c", "string", { unique: true })])),
    { allowDestructive: true },
  );
  assert.deepEqual(plan.allowed, {
    dropTables: ["old"],
    dropColumns: ["tickets.a", "tickets.gone"],
    alterTypes: ["tickets.a"],
    setNotNull: ["tickets.b"],
    addUnique: ["tickets.c"],
  });
});

test("formatPlan prints the class of every line and the refusals last", () => {
  const lines = formatPlan(planMigration(ticket(BASE), ticket([field("title"), field("code", "string", { optional: true })])));
  assert.deepEqual(lines.slice(0, 3), ["migration plan:", "  [safe] + add column Ticket.code (text, optional)", "  [destructive] ! drop column Ticket.notes"]);
  assert.equal(lines.at(-2), "refused (exit 7):");
  assert.deepEqual(formatPlan(planMigration(ticket(BASE), ticket(BASE))), ["migration plan: no database changes"]);
});

test("garbage in, nothing out: a spec without resources plans nothing", () => {
  assert.equal(planMigration(null, 7).empty, true);
  assert.equal(planMigration({}, { resources: "x" }).empty, true);
});

test("a renamed resource does not change the refs that point at it, and a renamed field does not change a formula that uses it", () => {
  const prev = spec(
    resource("Author", "authors", [field("handle", "string")]),
    resource("Post", "posts", [field("score", "integer")], { refs: [{ resource: "Author", field: "authorId", onDelete: "cascade" }], computed: [{ name: "double", type: "integer", formula: "score * 2" }] }),
  );
  const next = spec(
    resource("Person", "people", [field("nick", "string", { renamedFrom: "handle" })], { renamedFrom: "Author" }),
    resource("Post", "posts", [field("points", "integer", { renamedFrom: "score" })], { refs: [{ resource: "Person", field: "authorId", onDelete: "cascade" }], computed: [{ name: "double", type: "integer", formula: "points * 2" }] }),
  );
  const plan = planMigration(prev, next);
  assert.deepEqual(plan.errors, []);
  assert.deepEqual(plan.ops.map((o) => `${o.kind}:${o.class}`).sort(), ["rename_column:rename", "rename_column:rename", "rename_table:rename"]);
  assert.equal(plan.exitCode, 0);
});

test("a formula that changes for real is still refused next to a rename", () => {
  const prev = spec(resource("Post", "posts", [field("score", "integer")], { computed: [{ name: "double", type: "integer", formula: "score * 2" }] }));
  const next = spec(resource("Post", "posts", [field("points", "integer", { renamedFrom: "score" })], { computed: [{ name: "double", type: "integer", formula: "points * 3" }] }));
  assert.deepEqual(planMigration(prev, next).ops.map((o) => o.kind).sort(), ["change_formula", "rename_column"]);
});
