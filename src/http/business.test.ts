// The business rules of the house spec: validation messages, the formula parser, and what the backend renders for
// state machines, server-set fields, permissions, aggregates, jobs and webhooks.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { businessFeatures, everyMs, formulaFails, formulaSql, formulaType, parseFormula } from "./business";
import { buildApiModel } from "./generate";
import { validateHouseSpec, type ApiSpec } from "./spec";
import { renderBackend } from "../backend/render";
import { renderRouter } from "../backend/render-express";
import { renderZod } from "../backend/render-zod";
import { renderCustomStubs } from "../backend/render-custom";
import { renderTests } from "../backend/render-tests";

const root = join(__dirname, "..", "..");
const read = (path: string): ApiSpec => JSON.parse(readFileSync(join(root, path), "utf8")) as ApiSpec;
const helpdesk = (): ApiSpec => read("examples/business/helpdesk.spec.json");

for (const path of ["examples/business/helpdesk.spec.json", "targets/booking/spec.json", "targets/orders/spec.json", "targets/projects/spec.json"]) {
  test(`${path} is a valid house spec`, () => assert.deepEqual(validateHouseSpec(read(path)), []));
}

/** The helpdesk spec with one change, and the messages it gets. */
function errorsWith(change: (s: ApiSpec & Record<string, unknown>) => void): string[] {
  const s = helpdesk() as ApiSpec & Record<string, unknown>;
  change(s);
  return validateHouseSpec(s);
}
const ticket = (s: ApiSpec) => s.resources[0]!;

const BAD: [string, (s: ApiSpec & Record<string, unknown>) => void, RegExp][] = [
  ["a state that is not a value", (s) => (ticket(s).stateMachine!.transitions[0]!.to = "gone"), /transitions\[0\]\.to must be one state of status/],
  ["a from state that is not a value", (s) => (ticket(s).stateMachine!.transitions[0]!.from = ["nowhere"]), /"nowhere" is not a state of status/],
  ["a state field without values", (s) => delete ticket(s).fields.find((f) => f.name === "status")!.values, /must be a string field with "values"/],
  ["a transition named like a nested list", (s) => (ticket(s).stateMachine!.transitions[0]!.name = "comments"), /"comments" is already the nested list/],
  ["a guard on a resource with no ref back", (s) => (ticket(s).stateMachine!.transitions[1]!.guards![0]!.children = "Ticket"), /Ticket has no ref to Ticket/],
  ["a guard's where on an unknown field", (s) => (ticket(s).stateMachine!.transitions[1]!.guards![0]!.where = { nope: 1 }), /where names "nope", which is not a field of Comment/],
  ["an effect on an editable machine", (s) => (ticket(s).stateMachine!.editable = true), /cannot also be made by PATCH/],
  ["a readOnly field with no default", (s) => delete ticket(s).fields.find((f) => f.name === "escalations")!.default, /readOnly field needs a default/],
  ["a formula on a text field", (s) => (ticket(s).computed![0]!.formula = "title * 2"), /"title", a string field/],
  ["a broken formula", (s) => (ticket(s).computed![0]!.formula = "rate * (1 +"), /the formula ends too early/],
  ["an integer formula that divides", (s) => ticket(s).computed!.push({ name: "half", type: "integer", formula: "escalations / 2" }), /cannot divide/],
  ["a computed field named like a field", (s) => (ticket(s).computed![0]!.name = "rate"), /"rate" is already a field of Ticket/],
  ["a sum with no field", (s) => delete ticket(s).aggregates![1]!.field, /field must name a number field of Comment/],
  ["a role that is not declared", (s) => (ticket(s).permissions!.delete = ["root"]), /"root" is not "anyone", "user", "owner" or a role/],
  ["owner in create", (s) => (ticket(s).permissions!.create = ["owner"]), /cannot apply to create/],
  ["permissions without auth", (s) => delete s.auth, /permissions needs "auth"/],
  ["a permission for an unknown action", (s) => (ticket(s).permissions!.actions = { fly: ["admin"] }), /"fly" is not a transition, action or counter/],
  ["whileParent on a parent with no state machine", (s) => delete ticket(s).stateMachine, /Ticket has no stateMachine/],
  ["a job with a bad interval", (s) => ((s.jobs as { every: string }[])[0]!.every = "soon"), /every must be a duration/],
  ["a job with both kinds", (s) => ((s.jobs as { custom?: boolean }[])[0]!.custom = true), /exactly one of transition and "custom": true/],
  ["a webhook on an unknown event", (s) => ((s.webhooks as { events: string[] }[])[0]!.events = ["Ticket.flown"]), /Ticket has no event "flown"/],
  ["a webhook URL that is not an env name", (s) => ((s.webhooks as { urlEnv: string }[])[0]!.urlEnv = "https://x"), /urlEnv must name an environment variable/],
];
for (const [what, change, message] of BAD) {
  test(`validation: ${what}`, () => {
    const errors = errorsWith(change);
    assert.ok(errors.some((e) => message.test(e)), `expected ${message} in:\n${errors.join("\n")}`);
  });
}

test("a spec of the wrong shape gets messages, never a crash", () => {
  for (const change of [
    (s: Record<string, unknown>) => (s.auth = "yes"),
    (s: Record<string, unknown>) => (s.jobs = [null, 3]),
    (s: Record<string, unknown>) => (s.webhooks = {}),
    (s: Record<string, unknown>) => (((s.resources as Record<string, unknown>[])[0]!).stateMachine = { field: 1, transitions: [1] }),
    (s: Record<string, unknown>) => (((s.resources as Record<string, unknown>[])[0]!).permissions = { read: "all" }),
  ]) {
    const errors = errorsWith(change as (s: ApiSpec & Record<string, unknown>) => void);
    assert.ok(errors.length > 0);
  }
});

test("formulas: precedence, unary minus and parentheses become SQL over quoted columns", () => {
  const f = parseFormula("a + b * -(c - 2)");
  assert.notEqual(typeof f, "string");
  assert.equal(formulaSql(f as Exclude<typeof f, string>, (n) => `"${n}"`), `("a" + ("b" * (-("c" - 2))))`);
  assert.match(parseFormula("a $ b") as string, /"\$"/);
  assert.match(parseFormula("a b") as string, /where an operator or the end belongs/);
});

/** A formula over integer fields i, j and number fields x, y. */
const formula = (text: string) => {
  const f = parseFormula(text);
  assert.notEqual(typeof f, "string", text);
  return f as Exclude<typeof f, string>;
};
const fieldType = (name: string): string => (name === "i" || name === "j" ? "integer" : "number");

test("formulas: the type Postgres gives each value, as it types the TypeScript app's generated column", () => {
  const types = (text: string): string => formulaType(formula(text), fieldType);
  assert.equal(types("i * j + 2"), "int4", "integers and small whole literals stay int4");
  assert.equal(types("i * 3000000000"), "int8", "a whole literal past 32 bits is int8, and so is the product");
  assert.equal(types("i * 1.5"), "numeric", "a decimal literal is numeric");
  assert.equal(types("i * 1.5 + x"), "float8", "a number field makes the value float8");
  assert.equal(types("-x"), "float8");
});

test("formulas: Postgres folds a minus into the literal it stands before, so a negated literal at the boundary is the narrower type", () => {
  const types = (text: string): string => formulaType(formula(text), fieldType);
  assert.equal(types("2147483648"), "int8", "2147483648 does not fit int4");
  assert.equal(types("-2147483648"), "int4", "but -2147483648 does");
  assert.equal(types("-(-2147483648)"), "int8", "every minus is folded in: back to 2147483648");
  assert.equal(types("-2147483649"), "int8");
  assert.equal(types("9223372036854775808"), "numeric", "past int8");
  assert.equal(formulaSql(formula("-9223372036854775808"), (n) => n), "(-9223372036854776000)", "formulaSql writes a number as JavaScript does");
  assert.equal(types("-9223372036854775808"), "numeric", "so Postgres reads -9223372036854776000: past int8's lowest value");
  assert.equal(types("-9007199254740991"), "int8", "a negated literal JavaScript writes exactly, inside int8");
  assert.equal(types("-1.5"), "numeric");
  assert.equal(types("i * -2147483648"), "int4", "so the product is int4, and can overflow");
  assert.equal(types("-i"), "int4", "a negated field is still its field's type");
  const fails = (text: string, values: Record<string, number | null>): boolean => formulaFails(formula(text), values, fieldType, "integer");
  assert.equal(fails("i * -2147483648", { i: 2 }), true, "int4 overflow, as the TypeScript app's database raises");
  assert.equal(fails("i * -2147483648", { i: 1 }), false);
  assert.equal(fails("i * -2147483648", { i: -1 }), true, "2147483648 is past int4");
});

test("formulas: the values whose computed field Postgres refuses to work out (the TypeScript app answers 400)", () => {
  const fails = (text: string, values: Record<string, number | null>, column: "integer" | "number" = "number"): boolean =>
    formulaFails(formula(text), values, fieldType, column);
  // Division by zero, for float8, integers and numeric alike; but not when the numerator is null.
  assert.equal(fails("x / y", { x: 1, y: 0 }), true);
  assert.equal(fails("x / y", { x: 0, y: 0 }), true);
  assert.equal(fails("i / j", { i: 1, j: 0 }), true);
  assert.equal(fails("i / 1.5 / j", { i: 1, j: 0 }), true);
  assert.equal(fails("x / y", { x: null, y: 0 }), false, "a null numerator is a null value, no error");
  assert.equal(fails("y + x / i", { x: 1, i: 0, y: null }), true, "both sides of + are worked out before the null is seen");
  assert.equal(fails("x / y", { x: 1, y: 2 }), false);
  // 32-bit integers, at every step, and in the integer column the value goes to.
  assert.equal(fails("i * i", { i: 46340 }, "integer"), false);
  assert.equal(fails("i * i", { i: 46341 }, "integer"), true);
  assert.equal(fails("i * 2 - i * 2", { i: 2000000000 }, "integer"), true, "a step past 32 bits fails though the end is 0");
  assert.equal(fails("-i", { i: -2147483648 }, "integer"), true);
  assert.equal(fails("i * 3000000000 - i * 3000000000", { i: 2 }, "integer"), false, "int8 steps may pass 32 bits");
  assert.equal(fails("i * 3000000000", { i: 1 }, "integer"), true, "but the integer column cannot hold the value");
  assert.equal(fails("i / j", { i: -2147483648, j: -1 }, "number"), true, "int4 division overflows too");
  // float8: overflow to infinity, and a product or quotient that underflows to 0.
  assert.equal(fails("x * 2 + 1", { x: 1.7976931348623157e308 }), true);
  assert.equal(fails("x * 2 + 1", { x: 8e307 }), false);
  assert.equal(fails("x * y", { x: 1e-200, y: 1e-200 }), true);
  assert.equal(fails("x / y", { x: 1e-200, y: 1e200 }), true);
  assert.equal(fails("x * y", { x: 0, y: 1e-200 }), false, "0 times anything is a real 0");
  assert.equal(fails("x - y", { x: 1e-300, y: 1e-300 }), false, "a difference of 0 is no underflow");
  assert.equal(fails("i * 1.5", { i: 2147483647 }), false, "numeric holds it, and the number column too");
});

test("job intervals", () => {
  assert.equal(everyMs("30s"), 30_000);
  assert.equal(everyMs("2h"), 7_200_000);
  assert.equal(everyMs("1w"), null);
});

test("businessFeatures names what a spec uses, for a backend that cannot render them yet", () => {
  assert.deepEqual(businessFeatures(helpdesk()), ["aggregates", "auth", "computed", "jobs", "owner", "permissions", "readOnly", "stateMachine", "webhooks", "whileParent"]);
  assert.deepEqual(businessFeatures(read("examples/http/todos.spec.json")), []);
});

test("the model keeps server-set fields out of the client's fields", () => {
  const t = buildApiModel(helpdesk()).resources.find((r) => r.name === "Ticket")!;
  assert.deepEqual(t.allFields.map((f) => f.name), ["title", "priority", "dueDate", "estimateHours", "rate"]);
  assert.deepEqual(t.serverFields.map((f) => [f.name, f.server]), [["status", "state"], ["escalations", "readOnly"], ["reporterId", "owner"], ["cost", "computed"]]);
  assert.equal(t.sm!.initial, "open");
});

test("the router: one route per transition, the transitions exported for jobs, permission checks before writes", () => {
  const model = buildApiModel(helpdesk());
  const text = renderRouter(model.resources.find((r) => r.name === "Ticket")!, model);
  for (const t of ["start", "resolve", "close", "reopen", "escalate"]) assert.ok(text.includes(`router.post("/:id/${t}"`), t);
  assert.ok(text.includes("export const ticketTransitions = {"));
  assert.ok(text.includes(`allow(user, ["agent", "admin"], row.reporterId);`), "start needs an agent or admin");
  assert.ok(text.includes(`const scope = readScope(user, ["owner", "agent", "admin"]);`), "the list is owner-scoped");
  assert.ok(text.includes(`await enqueue(tx, "Ticket.resolve", "Ticket", done);`));
  assert.ok(text.includes(`const done = await custom.escalate(moved, row, body, { db: tx });`));
  assert.ok(text.includes("async function presentAll("));
});

test("zod: a server-set field is checked when sent, then dropped", () => {
  const model = buildApiModel(helpdesk());
  const text = renderZod(model.resources.find((r) => r.name === "Ticket")!, model);
  assert.ok(text.includes(".transform(({ status: _status, escalations: _escalations, ...rest }) => rest);"));
  assert.ok(!text.includes("reporterId"), "the owner is in no schema");
});

test("an editable state stays in update and replace", () => {
  const model = buildApiModel(read("targets/projects/spec.json"));
  const text = renderZod(model.resources.find((r) => r.name === "Task")!, model);
  assert.match(text, /export const createTaskSchema[\s\S]*transform\(\(\{ status: _status, \.\.\.rest \}\) => rest\);\n\nexport const replaceTaskSchema = z\n  \.object\(\{[^}]*status: fields\.status\.optional\(\),\n  \}\);/);
});

test("the app files: auth, events, jobs and the stubs for effects and custom jobs", () => {
  const model = buildApiModel(helpdesk());
  const files = renderBackend(model);
  for (const path of ["src/server/auth.ts", "src/server/events.ts", "src/server/webhooks.ts", "src/server/jobs.ts", "src/server/scheduler.ts", "src/db/webhook-outbox-schema.ts"])
    assert.ok(files.has(path), path);
  assert.match(files.get("src/server/main.ts")!, /startJobs\(db, JOBS\);\n$/);
  assert.match(files.get("src/server/app.ts")!, /app\.use\(authenticate\(\(req\) => headerUser\(req, \["agent","admin"\]\)\)\);/);
  assert.match(files.get("src/db/ticket-schema.ts")!, /cost: doublePrecision\("cost"\)\.generatedAlwaysAs\(sql`\("estimate_hours" \* "rate"\)`\)/);
  const stubs = renderCustomStubs(model);
  assert.deepEqual([...stubs.keys()].sort(), ["src/server/jobs.custom.ts", "src/server/ticket.custom.ts"]);
  assert.match(stubs.get("src/server/ticket.custom.ts")!, /export async function escalate\(_row: Ticket, _before: Ticket, _body: unknown, _ctx: HookContext\): Promise<Ticket>/);
  assert.match(stubs.get("src/server/jobs.custom.ts")!, /export async function dailyDigest\(_ctx: JobContext\): Promise<void>/);
});

test("a spec without business rules renders none of their files", () => {
  const files = renderBackend(buildApiModel(read("examples/http/blog.spec.json")));
  for (const path of ["src/server/auth.ts", "src/server/events.ts", "src/server/jobs.ts", "src/server/hooks.ts"]) assert.ok(!files.has(path), path);
});

test("the generated tests cover the rules", () => {
  const text = renderTests(buildApiModel(helpdesk()));
  for (const title of [
    "Ticket: status is set by the server: a status sent on create is ignored",
    "Ticket: start moves open to in-progress",
    "Ticket: resolve with no Comment is 409",
    "Ticket: cost is worked out from the row",
    "Ticket: another user without a role cannot see the row: 404, and it is not in their list",
    "Comment: another user without a role cannot delete the row: 403",
    "job close-overdue: with no row due, a run moves nothing",
  ])
    assert.ok(text.includes(`test(${JSON.stringify(title)}`), title);
  const projects = renderTests(buildApiModel(read("targets/projects/spec.json")));
  assert.ok(projects.includes(`test("Task: adding one to a Project that is closed is 409, and nothing is stored"`));
  assert.ok(projects.includes(`test("Task: PATCH moving status from todo to done is 409, and nothing changes"`));
});

test("a transition, an action or a custom job named like a reserved word is exported with a suffix, not refused", () => {
  const s = helpdesk();
  const t = ticket(s);
  t.stateMachine!.transitions.push({ name: "return", from: ["closed"], to: "open", effect: true });
  t.actions = [{ name: "delete" }];
  s.jobs!.push({ name: "delete", every: "1d", custom: true } as never);
  assert.deepEqual(validateHouseSpec(s), []);
  const model = buildApiModel(s);
  const stubs = renderCustomStubs(model);
  assert.match(stubs.get("src/server/ticket.custom.ts")!, /export async function returnAction\(_row: Ticket, _before: Ticket/);
  assert.match(stubs.get("src/server/ticket.custom.ts")!, /export async function deleteAction\(_row: Ticket, _body: unknown/);
  assert.match(stubs.get("src/server/jobs.custom.ts")!, /export async function deleteJob\(_ctx: JobContext\)/);
  const router = renderRouter(model.resources.find((r) => r.name === "Ticket")!, model);
  assert.match(router, /custom\.returnAction\(moved, row, body/);
  assert.match(router, /custom\.deleteAction/);
  assert.match(renderBackend(model).get("src/server/jobs.ts")!, /custom\.deleteJob\(\{ db \}\)/);
});
