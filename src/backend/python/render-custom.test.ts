import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildApiModel, type ApiModel } from "../../http/generate";
import { validateHouseSpec, type ApiSpec } from "../../http/spec";
import { actionFunctionName, pythonCustomPath, renderPythonCustomStubs } from "./render-custom";

const repo = join(__dirname, "..", "..", "..");

function load(path: string): ApiModel {
  const spec = JSON.parse(readFileSync(join(repo, path), "utf8")) as ApiSpec;
  assert.deepEqual(validateHouseSpec(spec), [], `${path} is valid`);
  return buildApiModel(spec);
}

function model(spec: ApiSpec): ApiModel {
  assert.deepEqual(validateHouseSpec(spec), [], "the spec is valid");
  return buildApiModel(spec);
}

const res = (over: Record<string, unknown>): ApiSpec["resources"][number] =>
  ({ fields: [{ name: "title", type: "string" }], refs: [], operations: ["create", "list", "get"], filters: [], counters: [], ...over }) as unknown as ApiSpec["resources"][number];

/** The `def` lines of a Python file: name and the full header. */
const defs = (text: string): Map<string, string> => new Map([...text.matchAll(/^def ([a-z_][a-z0-9_]*)\((.*)\) -> (.+):$/gm)].map((m) => [m[1]!, m[0]]));

/** The body of one top-level function, up to the next top-level statement. */
function body(text: string, name: string): string {
  const start = text.indexOf(`\ndef ${name}(`);
  assert.ok(start >= 0, `def ${name} is in the stub`);
  const rest = text.slice(start + 1);
  const end = rest.slice(1).search(/\n(?=[^\s])/);
  return `${(end < 0 ? rest : rest.slice(0, end + 2)).trimEnd()}\n`;
}

test("one stub per resource that declares hooks, actions or transition effects, at server/<module>_custom.py", () => {
  const stubs = renderPythonCustomStubs(load("src/fixtures/hooks.spec.json"));
  assert.deepEqual([...stubs.keys()], ["server/item_custom.py", "tests/test_item_custom.py"], "a resource with hooks also gets a test stub");
  const orders = renderPythonCustomStubs(load("targets/orders/spec.json"));
  assert.deepEqual([...orders.keys()].sort(), ["server/order_custom.py"], "Order's transitions have effects; Product and OrderLine declare none: no stub");
  assert.equal(renderPythonCustomStubs(load("targets/projects/spec.json")).size, 0, "a state machine without effects needs no custom file");
  assert.equal(renderPythonCustomStubs(load("examples/http/todos.spec.json")).size, 0, "a spec without hooks or actions has no stub");
  const m = model({ resources: [res({ name: "Class", path: "classes", hooks: ["beforeCreate"] })] });
  assert.equal(pythonCustomPath(m.resources[0]!), "server/class__custom.py", "the module name keeps its keyword _");
});

test("every declared hook is a function with the § Interfaces signature; an undeclared one is absent", () => {
  const stub = renderPythonCustomStubs(load("src/fixtures/hooks.spec.json")).get("server/item_custom.py")!;
  const d = defs(stub);
  assert.equal(d.get("before_create"), "def before_create(input: CreateItem, ctx: HookContext) -> CreateItem:");
  assert.equal(d.get("after_create"), "def after_create(row: Item, ctx: HookContext) -> None:");
  assert.equal(d.get("before_update"), "def before_update(row: Item, change: Change[ReplaceItem | UpdateItem], ctx: HookContext) -> None:");
  assert.equal(d.get("after_update"), "def after_update(row: Item, before: Item, ctx: HookContext) -> None:");
  assert.equal(d.get("before_delete"), "def before_delete(row: Item, ctx: HookContext) -> None:");
  assert.equal(d.get("archive"), "def archive(row: Item, body: object, ctx: HookContext) -> Item:");
  assert.deepEqual([...d.keys()], ["before_create", "after_create", "before_update", "after_update", "before_delete", "archive"]);

  const booking = renderPythonCustomStubs(load("targets/booking/spec.json")).get("server/booking_custom.py")!;
  assert.deepEqual([...defs(booking).keys()], ["before_create"], "cancel is a transition without an effect: the generated router moves the row");
});

test("the imports: the runtime's names, HttpError, and the models the signatures use", () => {
  const stub = renderPythonCustomStubs(load("src/fixtures/hooks.spec.json")).get("server/item_custom.py")!;
  assert.ok(stub.includes("from server.hooks import Change, HookContext\n"), stub);
  assert.ok(stub.includes("from server.http import HttpError\n"));
  assert.ok(stub.includes("from server.models.item import CreateItem, Item, ReplaceItem, UpdateItem\n"));
  const afterOnly = renderPythonCustomStubs(model({ resources: [res({ name: "Note", path: "notes", hooks: ["afterCreate"] })] })).get("server/note_custom.py")!;
  assert.ok(!afterOnly.includes("import HttpError"), "an after-only stub never uses HttpError, so it does not import it (ruff: no unused import)");
  assert.ok(afterOnly.includes("from server.hooks import HookContext\n"));
  // The courses trial (run 2): a stub of before_* hooks alone failed the generator's own ruff gate (F401) before the
  // model had written a line, because nothing in it raises HttpError yet.
  const beforeOnly = renderPythonCustomStubs(model({ resources: [res({ name: "Note", path: "notes", hooks: ["beforeCreate"] })] })).get("server/note_custom.py")!;
  assert.ok(beforeOnly.includes("from server.http import HttpError  # noqa: F401"), beforeOnly);
  assert.ok(!/raise HttpError/.test(beforeOnly.replace(/"""[\s\S]*?"""/g, "")), "no stub body raises it, hence the noqa");
  assert.ok(afterOnly.includes("from server.models.note import Note\n"));
  assert.ok(!afterOnly.includes("CreateNote"), "a model the stub does not use is not imported");
});

test("before_update takes Change[Never] when the resource has neither replace nor update", () => {
  const m = model({ resources: [res({ name: "Tally", path: "tallies", fields: [{ name: "n", type: "integer" }], counters: [{ action: "bump", field: "n", input: "by" }], hooks: ["beforeUpdate"] })] });
  const stub = renderPythonCustomStubs(m).get("server/tally_custom.py")!;
  assert.equal(defs(stub).get("before_update"), "def before_update(row: Tally, change: Change[Never], ctx: HookContext) -> None:");
  assert.ok(stub.includes("from typing import Never\n"));
  assert.ok(stub.includes("POST /tallies/:id/bump"), "the comment names the counter route it runs on");
});

test("a stub hook does nothing: before_create returns its input, the others only have a docstring", () => {
  const stub = renderPythonCustomStubs(load("src/fixtures/hooks.spec.json")).get("server/item_custom.py")!;
  assert.match(body(stub, "before_create"), /"""\n {4}return input\n/);
  for (const h of ["after_create", "before_update", "after_update", "before_delete"]) {
    const b = body(stub, h);
    assert.match(b, /^def [^\n]+\n {4}"""[\s\S]*"""\n$/, `${h} is a docstring and nothing else:\n${b}`);
  }
});

test("each hook's docstring says when it runs; before_update and after_update name every route that writes the row", () => {
  const stub = renderPythonCustomStubs(load("src/fixtures/hooks.spec.json")).get("server/item_custom.py")!;
  assert.match(body(stub, "before_create"), /POST \/items/);
  assert.match(body(stub, "before_create"), /before the insert/);
  assert.match(body(stub, "after_create"), /after the insert/);
  for (const h of ["before_update", "after_update"]) {
    const b = body(stub, h);
    for (const route of ["PUT /items/:id", "PATCH /items/:id", "POST /items/:id/adjust"]) assert.ok(b.includes(route), `${h} names ${route}`);
  }
  assert.match(body(stub, "before_delete"), /DELETE \/items\/:id/);
});

test("a stub action raises HttpError(501) naming the action and the file", () => {
  const stub = renderPythonCustomStubs(load("src/fixtures/hooks.spec.json")).get("server/item_custom.py")!;
  assert.ok(body(stub, "archive").includes(`    raise HttpError(501, "archive is not implemented: write it in server/item_custom.py")\n`));
  assert.ok(body(stub, "archive").includes(`POST /items/:id/archive ("Archive")`), "the label is in the docstring");
});

test("an action's function name is its name in snake case, with a trailing _ after a Python keyword", () => {
  assert.equal(actionFunctionName("cancel"), "cancel");
  assert.equal(actionFunctionName("mark-done"), "mark_done");
  assert.equal(actionFunctionName("pass"), "pass_");
  assert.equal(actionFunctionName("import"), "import_");
  const m = model({ resources: [res({ name: "Book", path: "books", actions: [{ name: "mark-done" }, { name: "pass" }] })] });
  const stub = renderPythonCustomStubs(m).get("server/book_custom.py")!;
  assert.ok(defs(stub).has("mark_done"));
  assert.ok(defs(stub).has("pass_"));
  assert.ok(stub.includes(`raise HttpError(501, "pass is not implemented: write it in server/book_custom.py")`), "the message keeps the action's own name");
});

test("a resource whose model names clash with a runtime name imports its model module qualified", () => {
  const m = model({ resources: [res({ name: "Change", path: "changes", operations: ["create", "list", "get", "update"], hooks: ["beforeCreate", "beforeUpdate"], actions: [{ name: "undo" }] })] });
  const stub = renderPythonCustomStubs(m).get("server/change_custom.py")!;
  assert.ok(stub.includes("from server.models import change as change_model\n"), stub);
  assert.equal(defs(stub).get("before_update"), "def before_update(row: change_model.Change, change: Change[change_model.UpdateChange], ctx: HookContext) -> None:");
  assert.equal(defs(stub).get("undo"), "def undo(row: change_model.Change, body: object, ctx: HookContext) -> change_model.Change:");
});

test("a docstring cannot be closed early by an action label", () => {
  const m = model({ resources: [res({ name: "Book", path: "books", actions: [{ name: "go", label: 'say """hi""" \\' }] })] });
  const stub = renderPythonCustomStubs(m).get("server/book_custom.py")!;
  const doc = body(stub, "go");
  assert.equal((doc.match(/"""/g) ?? []).length, 2, `only the docstring's own quotes:\n${doc}`);
});

test("rendering is deterministic", () => {
  const m = load("src/fixtures/hooks.spec.json");
  assert.deepEqual([...renderPythonCustomStubs(m)], [...renderPythonCustomStubs(m)]);
});

test("a transition's effect is a function (row, before, body, ctx) -> row that raises HttpError(501) naming the effect and the file", () => {
  const stub = renderPythonCustomStubs(load("targets/orders/spec.json")).get("server/order_custom.py")!;
  const d = defs(stub);
  assert.equal(d.get("place"), "def place(row: Order, before: Order, body: object, ctx: HookContext) -> Order:");
  assert.equal(d.get("cancel"), "def cancel(row: Order, before: Order, body: object, ctx: HookContext) -> Order:");
  assert.deepEqual([...d.keys()], ["place", "cancel"]);
  assert.ok(body(stub, "place").includes(`    raise HttpError(501, "the place effect is not implemented: write it in server/order_custom.py")\n`), stub);
  assert.ok(body(stub, "place").includes("POST /orders/:id/place (draft -> placed)"), "the docstring names the route and the move");
  assert.ok(body(stub, "cancel").includes("(draft or placed -> cancelled)"));
  assert.ok(stub.includes("from server.hooks import HookContext\n"));
  assert.ok(stub.includes("from server.http import HttpError\n"));
  assert.ok(stub.includes("from server.models.order import Order\n"));
  const m = model({
    resources: [
      res({
        name: "Doc", path: "docs", fields: [{ name: "state", type: "string", values: ["a", "b"], default: "a" }],
        stateMachine: { field: "state", transitions: [{ name: "mark-done", from: ["a"], to: "b", effect: true }, { name: "pass", from: ["b"], to: "a", effect: true }] },
      }),
    ],
  });
  const names = [...defs(renderPythonCustomStubs(m).get("server/doc_custom.py")!).keys()];
  assert.deepEqual(names, ["mark_done", "pass_"], "the effect's function is its name in snake case, a keyword with a trailing _");
});
