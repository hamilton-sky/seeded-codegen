import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildApiModel } from "../http/generate";
import { validateHouseSpec, type ApiSpec } from "../http/spec";
import { hookMaySet, mayBeRefused } from "../model/hook-sets";
import { renderTests } from "./render-tests";
import { renderPytest } from "./python/render-pytest";
import { renderCustomStubs } from "./render-custom";
import { renderPythonCustomStubs } from "./python/render-custom";

const repo = join(__dirname, "..", "..");
const load = (path: string): ApiSpec => JSON.parse(readFileSync(join(repo, path), "utf8")) as ApiSpec;
const spec = load("src/fixtures/hook-sets.spec.json");
const model = buildApiModel(spec);
const ts = renderTests(model);
const py = renderPytest(model);
const resource = (name: string) => model.resources.find((r) => r.name === name)!;

test("the fixture is a valid house spec", () => {
  assert.deepEqual(validateHouseSpec(spec), []);
});

test("hookSets decides which fields a hook may set; without it every server-set and defaulted field is one", () => {
  const seat = resource("Seat");
  const status = seat.serverFields.find((f) => f.name === "status")!;
  assert.equal(hookMaySet(seat, status), true, "declared");
  assert.equal(hookMaySet(seat, seat.allFields.find((f) => f.name === "guest")!), false, "not declared, so not asserted loosely");
  const note = resource("Note");
  assert.equal(hookMaySet(note, note.allFields.find((f) => f.name === "priority")!), true, "defaulted, hookSets absent: conservative");
  assert.equal(hookMaySet(note, note.allFields.find((f) => f.name === "text")!), false, "required and sent by the client");
  assert.equal(hookMaySet(resource("Tag"), resource("Tag").allFields[0]!), false, "no hooks at all");
});

test("a resource, and a child of one, with a before-hook may have a create refused", () => {
  assert.equal(mayBeRefused(model, resource("Seat")), true);
  assert.equal(mayBeRefused(model, resource("Note")), true, "beforeUpdate");
  assert.equal(mayBeRefused(model, resource("Tag")), true, "its parent Seat is made first");
});

test("TypeScript: a before-hook's refusal is reported through t.skip in tests of HOOK_TOLERANT only", () => {
  assert.ok(ts.includes("const HOOK_TOLERANT = new Set<string>(["), ts);
  assert.ok(ts.includes(`  "Seat: create is 201 with a string id",`), "a create on a hooked resource is tolerated");
  assert.ok(ts.includes(`  "Tag: create is 201 with a string id",`), "so is one whose parent is hooked");
  assert.ok(ts.includes("t.skip(`hook refused: ${e.message}`);"), ts);
  assert.ok(ts.includes("HOOK_TOLERANT.has(current) && r.status >= 400 && r.status < 500 && typeof error === \"string\""), "only a 4xx with { error }");
  assert.ok(ts.includes(`hooked("Seat: create is 201 with a string id", async () => {`), ts);
  assert.ok(ts.includes("  accepted(r, 201);"), "post() goes through accepted");
  assert.ok(!ts.includes("assert.equal(r.status, 201, JSON.stringify(r.body));"), "no create asserts 201 bare");
});

test("TypeScript: a field a hook may set is asserted for presence and type only", () => {
  const sent = ts.slice(ts.indexOf(`hooked("Seat: status is set by the server`));
  assert.ok(sent.includes(`assert.ok("status" in row);`), sent);
  assert.ok(sent.includes(`assert.equal(typeof row.status, "string");`), sent);
  assert.ok(!sent.split("});")[0]!.includes(`row.status, "requested"`), "the default is not asserted");
  const note = ts.slice(ts.indexOf(`hooked("Note: pinned is set by the server`));
  assert.ok(note.split("});")[0]!.includes(`typeof row.pinned, "boolean"`), "absent hookSets: a defaulted server field is only typed");
});

test("TypeScript: a state test skips when a hook moved the row off its initial state", () => {
  const seat = ts.slice(ts.indexOf(`hooked("Seat: seat moves requested to seated"`));
  const test1 = seat.slice(0, seat.indexOf("\n});"));
  assert.ok(test1.includes(`if (row.status !== "requested") {`), test1);
  assert.ok(test1.includes("t.skip(`a hook set status to"), test1);
  assert.ok(test1.includes("async (t) =>"), test1);
  assert.ok(!ts.slice(ts.indexOf(`test("Seat: seat on an unknown id is 404"`)).split("});")[0]!.includes("t.skip"), "a test that never makes a row has no premise");
});

test("Python: the same tests are tolerant, with pytest.skip and the same titles", () => {
  assert.ok(py.includes("HOOK_TOLERANT = {"), py);
  assert.ok(py.includes(`pytest.skip(f"hook refused: {error}")`), py);
  assert.ok(py.includes("    accepted(r, 201)"), "post() goes through accepted");
  assert.ok(py.includes(`assert "status" in row`), py);
  assert.ok(py.includes(`pytest.skip(f"a hook set status to {row["status"]}, so this test's starting state does not hold")`), py);
  assert.ok(py.includes("import os"), py);
  const titles = [...ts.matchAll(/^(?:test|hooked)\(("(?:[^"\\]|\\.)*"),/gm)].map((m) => JSON.parse(m[1]!) as string).sort();
  const docs = [...py.matchAll(/^def test_\w+\([^)]*\) -> None:\n    ("(?:[^"\\]|\\.)*")$/gm)].map((m) => JSON.parse(m[1]!) as string).sort();
  assert.deepEqual(docs, titles);
});

test("a spec without hooks renders no hook machinery", () => {
  const todos = buildApiModel(load("examples/http/todos.spec.json"));
  for (const text of [renderTests(todos), renderPytest(todos)]) {
    assert.ok(!text.includes("HOOK_TOLERANT") && !text.includes("accepted(") && !text.includes("hooked("));
  }
});

test("a custom test stub is written for each resource with hooks, in both backends, naming hookSets", () => {
  const stubs = renderCustomStubs(model);
  assert.deepEqual([...stubs.keys()].filter((k) => k.startsWith("test/")).sort(), ["test/note.custom.test.ts", "test/seat.custom.test.ts"]);
  assert.ok(stubs.get("test/seat.custom.test.ts")!.includes("hookSets: status"));
  assert.ok(stubs.get("test/note.custom.test.ts")!.includes("hookSets is absent"));
  assert.ok(stubs.get("src/server/seat.custom.ts")!.includes("hookSets: status. The generated tests assert these fields for presence and type only."));
  const py = renderPythonCustomStubs(model);
  assert.deepEqual([...py.keys()].filter((k) => k.startsWith("tests/")).sort(), ["tests/test_note_custom.py", "tests/test_seat_custom.py"]);
  assert.ok(py.get("tests/test_seat_custom.py")!.includes("hookSets: status"));
  assert.ok(py.get("server/seat_custom.py")!.includes("hookSets: status."));
});

test("the test stubs are custom files, so the layout check and regeneration keep them", () => {
  const { TARGETS } = require("./targets") as typeof import("./targets");
  const ts = TARGETS.find((t) => t.id === "typescript")!;
  const python = TARGETS.find((t) => t.id === "python")!;
  assert.equal(ts.isCustomFile("test/seat.custom.test.ts"), true);
  assert.equal(ts.isCustomFile("test/app.test.ts"), false);
  assert.equal(python.isCustomFile("tests/test_seat_custom.py"), true);
  assert.equal(python.isCustomFile("tests/test_app.py"), false);
});
