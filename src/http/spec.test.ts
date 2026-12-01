import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { actionExportName, type ApiSpec, HOOK_NAMES, type Resource, validateApiSpec, validateHouseSpec } from "./spec";

const examples = join(__dirname, "..", "..", "examples", "http");

const item = (extra: Record<string, unknown> = {}): Resource =>
  ({
    name: "Item",
    path: "items",
    fields: [{ name: "name", type: "string" }, { name: "quantity", type: "integer", default: 0 }],
    refs: [],
    operations: ["create", "list", "get", "update", "delete"],
    filters: [],
    counters: [{ action: "adjust", field: "quantity", input: "delta" }],
    ...extra,
  }) as Resource;
const spec = (...resources: Resource[]): ApiSpec => ({ resources });

/** The one message validateHouseSpec adds for `s`, which must name every part. */
function only(s: ApiSpec, ...parts: string[]): string {
  const messages = validateHouseSpec(s);
  assert.equal(messages.length, 1, `exactly one message: ${JSON.stringify(messages)}`);
  for (const p of parts) assert.ok(messages[0]!.includes(p), `"${messages[0]}" names ${p}`);
  return messages[0]!;
}

test("HOOK_NAMES are the five hooks, in order", () => {
  assert.deepEqual([...HOOK_NAMES], ["beforeCreate", "afterCreate", "beforeUpdate", "afterUpdate", "beforeDelete"]);
});

test("every example spec is valid for the house stack", () => {
  for (const f of readdirSync(examples).filter((n) => n.endsWith(".spec.json"))) {
    const s = JSON.parse(readFileSync(join(examples, f), "utf8")) as ApiSpec;
    assert.deepEqual(validateHouseSpec(s), [], f);
  }
});

test("a resource with every hook and valid actions is valid", () => {
  assert.deepEqual(validateHouseSpec(spec(item({ hooks: [...HOOK_NAMES], actions: [{ name: "archive" }, { name: "mark-done", label: "Done!" }] }))), []);
});

test("validateApiSpec ignores hooks and actions: [] for a spec carrying them, valid or not", () => {
  assert.deepEqual(validateApiSpec(spec(item({ hooks: ["beforeCreate"], actions: [{ name: "archive" }] }))), []);
  assert.deepEqual(validateApiSpec(spec(item({ hooks: ["beforeSave", "beforeSave"], actions: [{ name: "Adjust" }, { name: "adjust" }] }))), []);
  assert.deepEqual(validateApiSpec(spec(item({ hooks: "nope", actions: 7 }))), []);
});

test("validateHouseSpec includes every validateApiSpec message and adds its own", () => {
  const s = spec(item({ operations: ["list"], hooks: ["beforeSave"] }));
  const api = validateApiSpec(s);
  assert.ok(api.length > 0);
  const house = validateHouseSpec(s);
  for (const m of api) assert.ok(house.includes(m), m);
  assert.ok(house.some((m) => m.includes("beforeSave")), JSON.stringify(house));
});

test("an unknown hook names it and lists the five", () => {
  only(spec(item({ hooks: ["beforeSave"] })), "Item", "beforeSave", ...HOOK_NAMES);
});

test("a hook that is not a string is an unknown hook, not a crash", () => {
  only(spec(item({ hooks: [7] })), "Item", "7", ...HOOK_NAMES);
});

test("a hook listed twice names the resource and the hook", () => {
  only(spec(item({ hooks: ["beforeCreate", "beforeCreate"] })), "Item", "beforeCreate", "twice");
});

test("beforeUpdate/afterUpdate with no update, no replace and no counter would never run", () => {
  for (const h of ["beforeUpdate", "afterUpdate"]) only(spec(item({ operations: ["create", "get", "delete"], counters: [], hooks: [h] })), "Item", h, "never run");
});

test("beforeUpdate/afterUpdate are valid with any one of update, replace or a counter", () => {
  const hooks = ["beforeUpdate", "afterUpdate"];
  assert.deepEqual(validateHouseSpec(spec(item({ operations: ["create", "get"], hooks }))), [], "a counter");
  assert.deepEqual(validateHouseSpec(spec(item({ operations: ["create", "replace"], counters: [], hooks }))), [], "replace");
  assert.deepEqual(validateHouseSpec(spec(item({ operations: ["create", "update"], counters: [], hooks }))), [], "update");
});

test("beforeDelete without delete would never run", () => {
  only(spec(item({ operations: ["create", "list", "get", "update"], hooks: ["beforeDelete"] })), "Item", "beforeDelete", "never run");
});

test("an action name that is not ^[a-z][a-z0-9-]*$ names it", () => {
  for (const name of ["Archive", "1st", "mark_done", "", "a b"]) only(spec(item({ actions: [{ name }] })), "Item", JSON.stringify(name), "^[a-z][a-z0-9-]*$");
});

test("an action name with a double or trailing dash, which has no export name, names it", () => {
  for (const name of ["a--b", "archive-"]) only(spec(item({ actions: [{ name }] })), "Item", JSON.stringify(name), "dash");
});

test("an action that is not an object, or whose name or label is not a string, is a message", () => {
  only(spec(item({ actions: ["archive"] })), "Item", "actions[0]");
  only(spec(item({ actions: [{ name: 5 }] })), "Item", "actions[0]");
  only(spec(item({ actions: [{ name: "archive", label: 5 }] })), "Item", "archive", "label");
});

test("two actions sharing a name", () => {
  only(spec(item({ actions: [{ name: "archive" }, { name: "archive", label: "Again" }] })), "Item", "archive", "twice");
});

test("two actions exported under one name", () => {
  only(spec(item({ actions: [{ name: "a1" }, { name: "a-1" }] })), "Item", "a1", "a-1");
});

test("an action named like a counter names the route it clashes with", () => {
  only(spec(item({ actions: [{ name: "adjust" }] })), "Item", "adjust", "/items/:id/adjust");
});

test("an action named like a nestedList child's path names the route it clashes with", () => {
  const shelf = { name: "Shelf", path: "shelves", fields: [{ name: "label", type: "string" }], refs: [], operations: ["create", "list", "get"], filters: [], counters: [], actions: [{ name: "books" }] } as Resource;
  const book = { name: "Book", path: "books", fields: [{ name: "title", type: "string" }], refs: [{ resource: "Shelf", field: "shelfId", onDelete: "cascade", nestedList: true }], operations: ["create", "list"], filters: [], counters: [] } as Resource;
  only(spec(shelf, book), "Shelf", "books", "/shelves/:id/books");
  const plain = { ...book, refs: [{ resource: "Shelf", field: "shelfId", onDelete: "cascade" as const }] };
  assert.deepEqual(validateHouseSpec(spec(shelf, plain)), [], "a child without nestedList adds no route");
});

test("an action whose export name equals a hook name", () => {
  only(spec(item({ actions: [{ name: "before-create" }] })), "Item", "before-create", "beforeCreate");
});

test("an action whose export name is a reserved word", () => {
  only(spec(item({ actions: [{ name: "delete" }] })), "Item", "delete", "reserved");
});

test("hooks or actions that are not arrays are a message, not a crash", () => {
  only(spec(item({ hooks: "beforeCreate" })), "Item", "hooks", "array");
  only(spec(item({ actions: { name: "archive" } })), "Item", "actions", "array");
});

test("one message per problem across resources", () => {
  const box = item({ name: "Box", path: "boxes", hooks: ["afterSave"] });
  assert.equal(validateHouseSpec(spec(item({ actions: [{ name: "adjust" }] }), box)).length, 2);
});

test("actionExportName is the camel case of the action name", () => {
  assert.equal(actionExportName("archive"), "archive");
  assert.equal(actionExportName("mark-done"), "markDone");
  assert.equal(actionExportName("fail-http-2"), "failHttp2");
});
