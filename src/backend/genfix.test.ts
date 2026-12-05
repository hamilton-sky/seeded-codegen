// The generator bugs the Phase 2 bigger trial found (trial/REPORT-phase2.md, "Generator bugs"): each test renders one of the
// twelve held-out targets' reference specs and checks the piece that was wrong. The generator's own gate runs the rest.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildApiModel, type ApiModel } from "../http/generate";
import { validateHouseSpec, type ApiSpec } from "../http/spec";
import { renderBackend } from "./render";
import { renderPytest } from "./python/render-pytest";
import { renderPythonBackend } from "./python/render";
import { renderTests } from "./render-tests";

const repo = join(__dirname, "..", "..");

function target(name: string): ApiModel {
  const spec = JSON.parse(readFileSync(join(repo, "targets", name, "spec.json"), "utf8")) as ApiSpec;
  assert.deepEqual(validateHouseSpec(spec), [], `${name} is valid`);
  return buildApiModel(spec);
}

/** The text of the test titled `title`, up to its closing line. */
function block(text: string, title: string): string {
  const at = text.search(new RegExp(`^(?:test|hooked)\\(${JSON.stringify(title).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "m"));
  assert.ok(at >= 0, `no test titled ${title}`);
  return text.slice(at, text.indexOf("\n});\n", at));
}

test("a race for a room's time is two sessions of the same room, not of two rooms made on the way", () => {
  const b = block(renderTests(target("conference")), "Session: two overlapping creates at once, one wins");
  assert.ok(b.includes("b1.roomId = b0.roomId;"), b);
  const py = renderPytest(target("conference"));
  assert.ok(py.includes('b1["roomId"] = b0["roomId"]'), "the Python test copies the scope too");
});

test("a fixed capacity per parent counts rows of one parent, even when the resource's hook would give each row its own", () => {
  const b = block(renderTests(target("grants")), "Review: more than 3 reviews per proposalId is 409");
  assert.ok(b.includes("rows.first = r.body as Row;"), b);
  assert.ok(b.includes("proposalId: rows.first.proposalId"), b);
});

test("the app-level file tests upload a type some field takes: a PDF-only app uploads a PDF, never a PNG it would refuse", () => {
  const text = renderTests(target("contracts"));
  const b = block(text, "files: POST /files answers 201 with the id, name, size and type, and GET /files/:id gives the bytes back");
  assert.ok(b.includes('"application/pdf"') && b.includes("lunch.pdf") && !b.includes("png"), b);
  assert.ok(text.includes('"application/pdf": { ext: "pdf"'), "its sample is in the table");
});

test("a test that expects a refusal gives way to an earlier before-hook's refusal, as one that expects a 201 does", () => {
  const text = renderTests(target("rota"));
  assert.ok(text.includes("function refusedWith("), "the helper is written");
  const b = block(text, "Signup: a second row with the same shiftId and volunteerId is 409");
  assert.ok(b.includes("accepted(r, 409);") && b.includes('refusedWith(r, "error", '), b);
  const py = renderPytest(target("rota"));
  assert.ok(py.includes("def refused_with("), "the Python helper is written");
  assert.ok(py.includes('refused_with(r, "error", '), "and used");
});

test("the attachment and CSV tests are hook-tolerant too: a parent a hook refuses skips them, it does not fail them", () => {
  const text = renderTests(target("expenses"));
  const names = /const HOOK_TOLERANT = new Set<string>\(\[([^\]]*)\]\)/.exec(text)?.[1] ?? "";
  assert.ok(names.includes("Expense: receipt keeps the id of its upload, and the file downloads"), names);
  assert.ok(names.includes("Expense: GET /expenses.csv is a CSV with a header line and a line per row"), names);
});

test("Python: a router that imports rules beside its custom module still gets server/rules.py", () => {
  const files = renderPythonBackend(target("contracts"));
  const router = files.get("server/routers/contract.py") ?? "";
  assert.match(router, /^from server import .*\brules\b/m, "the router imports rules after its custom module");
  assert.ok(files.has("server/rules.py"), "server/rules.py is written");
});

test("Python: no variable a router binds and never reads (ruff F841), and one import line joins files and kinds beside http as rules", () => {
  const files = renderPythonBackend(target("workorders"));
  const location = files.get("server/routers/location.py") ?? "";
  assert.match(location, /^\s+read_scope\(user, \("anyone",\)\)$/m, "the scope of a read with no owner column is checked, not bound");
  assert.ok(!/^\s+parent = load\(conn, row_id\)\n\s+if not can_read\(user, \("anyone",\), None\)/m.test(location), "the parent of a read check that never looks at it is not bound");
  const model = files.get("server/models/work_order.py") ?? "";
  assert.ok(model.includes("from server import files, kinds\nfrom server import http as rules"), model.slice(0, 400));
});

test("Python: tests are not held to strict returns and generics; the server is", () => {
  const files = renderPythonBackend(target("lab"));
  const pyproject = files.get("pyproject.toml") ?? "";
  assert.match(pyproject, /\[\[tool\.mypy\.overrides\]\]\s+module = \["tests\.\*"\]\s+warn_return_any = false/);
  assert.ok(pyproject.includes("strict = true"));
});

test("a CSV import of a resource with a beforeCreate hook does not declare `input` twice (TS2300)", () => {
  const router = renderBackend(target("fleet")).get("src/server/reading-router.ts") ?? "";
  assert.ok(router.includes("const create = async (raw: unknown) => {"), "the line's value is `raw`");
  assert.ok(router.includes("const body = validate(createReadingSchema, raw);") && router.includes("const input = await beforeCreate(body, ctx);"));
});

test("a field the spec says a hook sets is not asserted to echo what was sent (clinic, haiku run 3: endsAt worked out from minutes)", () => {
  const spec = JSON.parse(readFileSync(join(repo, "trial", "results-phase2", "run3", "artifacts", "seeded-haiku-clinic", "spec.json"), "utf8")) as ApiSpec;
  const model = buildApiModel(spec);
  for (const text of [renderTests(model), renderPytest(model)]) {
    assert.ok(text.includes("Appointment: startsAt cuts a fraction to milliseconds"), "a field no hook sets still has its normalisation tests");
    assert.ok(!text.includes("Appointment: endsAt is answered in UTC to the millisecond"), "endsAt is in hookSets");
    assert.ok(!text.includes("Appointment: endsAt cuts a fraction to milliseconds"));
  }
});
