import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildApiModel, type ApiModel } from "../http/generate";
import { type ApiSpec, HOOK_NAMES, type Resource, validateHouseSpec } from "../http/spec";
import { customExportProblems, exportedFunctions, renderCustomStubs } from "./render-custom";

const examples = join(__dirname, "..", "..", "examples", "http");

const res = (r: Partial<Resource> & Pick<Resource, "name" | "path" | "fields" | "operations">): Resource => ({ refs: [], filters: [], counters: [], ...r });

function model(...resources: Resource[]): ApiModel {
  const spec: ApiSpec = { resources };
  assert.deepEqual(validateHouseSpec(spec), [], "the spec is valid");
  return buildApiModel(spec);
}

const item = (extra: Partial<Resource> = {}): Resource =>
  res({
    name: "StockItem",
    path: "stock-items",
    fields: [{ name: "name", type: "string" }, { name: "quantity", type: "integer", default: 0 }],
    operations: ["create", "list", "get", "replace", "update", "delete"],
    counters: [{ action: "adjust", field: "quantity", input: "delta" }],
    ...extra,
  });

/** The exported function declarations of a stub, as "name(params): Return". */
function exportsOf(text: string): string[] {
  return [...text.matchAll(/^export async function (\w+)\((.*)\): (.*) \{$/gm)].map((m) => `${m[1]}(${m[2]}): ${m[3]}`);
}

test("the example specs get no stub", () => {
  for (const stem of ["blog", "books", "contacts", "inventory", "todos"]) {
    const spec = JSON.parse(readFileSync(join(examples, `${stem}.spec.json`), "utf8")) as ApiSpec;
    assert.equal(renderCustomStubs(buildApiModel(spec)).size, 0, stem);
  }
});

test("one stub per resource with hooks or actions, at src/server/<kebab>.custom.ts", () => {
  const tag = res({ name: "Tag", path: "tags", fields: [{ name: "label", type: "string" }], operations: ["create", "list"] });
  const note = res({ name: "Note", path: "notes", fields: [{ name: "text", type: "string" }], operations: ["create"], actions: [{ name: "pin" }] });
  const stubs = renderCustomStubs(model(item({ hooks: ["beforeCreate"] }), tag, note));
  assert.deepEqual([...stubs.keys()].sort(), ["src/server/note.custom.ts", "src/server/stock-item.custom.ts", "test/stock-item.custom.test.ts"], "a resource with hooks also gets a test stub; one with only actions does not");
});

test("empty hooks and actions arrays declare nothing: no stub", () => {
  assert.equal(renderCustomStubs(model(item({ hooks: [], actions: [] }))).size, 0);
});

test("every hook and an action: typed per the interfaces, each with a comment", () => {
  const text = renderCustomStubs(model(item({ hooks: [...HOOK_NAMES], actions: [{ name: "mark-done", label: "Done" }] }))).get("src/server/stock-item.custom.ts");
  assert.ok(text !== undefined);
  assert.deepEqual(exportsOf(text), [
    "beforeCreate(input: CreateStockItem, _ctx: HookContext): Promise<CreateStockItem>",
    "afterCreate(_row: StockItem, _ctx: HookContext): Promise<void>",
    "beforeUpdate(_row: StockItem, _change: Change<ReplaceStockItem | UpdateStockItem>, _ctx: HookContext): Promise<void>",
    "afterUpdate(_row: StockItem, _before: StockItem, _ctx: HookContext): Promise<void>",
    "beforeDelete(_row: StockItem, _ctx: HookContext): Promise<void>",
    "markDone(_row: StockItem, _body: unknown, _ctx: HookContext): Promise<StockItem>",
  ]);
  assert.ok(text.includes(`import type { StockItem } from "../db/stock-item-schema.ts";`), text);
  assert.ok(text.includes(`import type { CreateStockItem, ReplaceStockItem, UpdateStockItem } from "../shared/stock-item.ts";`), text);
  assert.ok(text.includes(`import { HttpError } from "./http.ts";`), text);
  assert.ok(text.includes(`import type { Change, HookContext } from "./hooks.ts";`), text);
  assert.ok(!/Do not edit/i.test(text), "a stub is the person's file");
  // A comment right above each export says when it runs.
  for (const name of [...HOOK_NAMES, "markDone"]) {
    const at = text.indexOf(`export async function ${name}(`);
    const before = text.slice(0, at).trimEnd();
    assert.ok(before.endsWith("*/"), `${name} has a doc comment:\n${text}`);
    assert.match(before.slice(before.lastIndexOf("/**")), /[Rr]uns|POST/, `${name}'s comment says when it runs`);
  }
  for (const name of ["afterCreate", "afterUpdate"]) {
    const at = text.indexOf(`export async function ${name}(`);
    const comment = text.slice(text.lastIndexOf("/**", at), at);
    assert.match(comment, /undoes the (insert|write)/i, `${name}'s comment says an error undoes the write (the hook and the write share one transaction)`);
    assert.doesNotMatch(comment, /not undo/i, `${name}'s comment no longer says an error leaves the write`);
  }
});

test("hooks are no-ops: beforeCreate returns its input, the others return nothing", () => {
  const text = renderCustomStubs(model(item({ hooks: [...HOOK_NAMES] }))).get("src/server/stock-item.custom.ts")!;
  const bodies = [...text.matchAll(/^export async function (\w+)\(.*\{\n([\s\S]*?)^\}$/gm)].map((m) => [m[1], m[2]!.trim()]);
  assert.deepEqual(bodies, [["beforeCreate", "return input;"], ["afterCreate", ""], ["beforeUpdate", ""], ["afterUpdate", ""], ["beforeDelete", ""]]);
});

test("only after* hooks and no action: no HttpError import", () => {
  for (const hooks of [["afterCreate"], ["afterUpdate"], ["afterCreate", "afterUpdate"]] as Resource["hooks"][]) {
    const text = renderCustomStubs(model(item({ hooks }))).get("src/server/stock-item.custom.ts")!;
    assert.ok(!text.includes("HttpError }"), `${hooks!.join(", ")}: no HttpError import\n${text}`);
  }
});

test("a before* hook, with or without after* hooks, imports the HttpError its comment says to throw", () => {
  for (const hooks of [["beforeCreate"], ["beforeUpdate"], ["beforeDelete"], ["afterCreate", "beforeDelete"], [...HOOK_NAMES]] as Resource["hooks"][]) {
    const text = renderCustomStubs(model(item({ hooks }))).get("src/server/stock-item.custom.ts")!;
    assert.ok(text.includes("Throw new HttpError(status, message)"), `${hooks!.join(", ")}: the comment says to throw it`);
    assert.ok(text.includes(`import { HttpError } from "./http.ts";`), `${hooks!.join(", ")}: HttpError is imported\n${text}`);
  }
});

test("each action throws 501 naming the action and the file", () => {
  const text = renderCustomStubs(model(item({ actions: [{ name: "archive" }, { name: "fail-http" }] }))).get("src/server/stock-item.custom.ts")!;
  assert.ok(text.includes(`throw new HttpError(501, "archive is not implemented: write it in src/server/stock-item.custom.ts");`), text);
  assert.ok(text.includes(`throw new HttpError(501, "fail-http is not implemented: write it in src/server/stock-item.custom.ts");`), text);
  assert.deepEqual(exportsOf(text).map((e) => e.slice(0, e.indexOf("("))), ["archive", "failHttp"]);
  assert.ok(!text.includes("../shared/"), "no hook, no input types");
  assert.ok(text.includes(`import type { HookContext } from "./hooks.ts";`), "no update hook, no Change");
});

test("Change names only the input types of the operations the resource has", () => {
  const only = (operations: Resource["operations"], counters: Resource["counters"] = []) =>
    exportsOf(renderCustomStubs(model(item({ operations, counters, hooks: ["beforeUpdate"] }))).get("src/server/stock-item.custom.ts")!)[0];
  assert.match(only(["create", "update"])!, /Change<UpdateStockItem>/);
  assert.match(only(["create", "replace"])!, /Change<ReplaceStockItem>/);
  assert.match(only(["create"], [{ action: "adjust", field: "quantity", input: "delta" }])!, /Change<never>/);
});

test("rendering twice gives the same stubs", () => {
  const m = model(item({ hooks: [...HOOK_NAMES], actions: [{ name: "archive" }] }));
  assert.deepEqual([...renderCustomStubs(m)], [...renderCustomStubs(m)]);
});


test("exportedFunctions reads function declarations, arrow consts and export lists, not types or plain constants", () => {
  const text = [
    "export async function beforeCreate(input: X): Promise<X> { return input; }",
    "export function cancel(row: X) {}",
    "export const markPaid = async (row: X): Promise<X> => row;",
    "export const helper = x => x;",
    "export const ROLES: readonly string[] = [];",
    "export type Thing = { a: 1 };",
    "function internal() {}",
    "export { internal as renamed };",
  ].join("\n");
  assert.deepEqual(exportedFunctions(text).sort(), ["beforeCreate", "cancel", "helper", "markPaid", "renamed"]);
});

test("customExportProblems names a handler the spec does not declare, and accepts every stub as written", () => {
  const helpdesk = JSON.parse(readFileSync(join(__dirname, "..", "..", "examples", "business", "helpdesk.spec.json"), "utf8")) as ApiSpec;
  const m = buildApiModel(helpdesk);
  const stubs = renderCustomStubs(m);
  assert.deepEqual(customExportProblems(m, (p) => stubs.get(p) ?? null), [], "the generator's own stubs agree with the spec");
  const ticket = `${stubs.get("src/server/ticket.custom.ts")!}\nexport async function cancel(row: Ticket): Promise<Ticket> { return row; }\n`;
  const problems = customExportProblems(m, (p) => (p === "src/server/ticket.custom.ts" ? ticket : stubs.get(p) ?? null));
  assert.equal(problems.length, 1, JSON.stringify(problems));
  for (const part of ["src/server/ticket.custom.ts", "cancel", "Ticket", "never runs", "escalate"]) assert.ok(problems[0]!.includes(part), `${problems[0]} names ${part}`);
  const jobs = `${stubs.get("src/server/jobs.custom.ts")!}\nexport async function weeklyReport(): Promise<void> {}\n`;
  const jobProblems = customExportProblems(m, (p) => (p === "src/server/jobs.custom.ts" ? jobs : stubs.get(p) ?? null));
  assert.equal(jobProblems.length, 1);
  assert.match(jobProblems[0]!, /weeklyReport.*custom job/);
  assert.deepEqual(customExportProblems(m, () => null), [], "a custom file that is not there is not a mismatch");
});
