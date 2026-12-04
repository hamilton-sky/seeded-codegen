// Attachments and CSV: the spec checks (validate-files.ts), the model helpers (model/files.ts) and what both backends
// render for them (the runtime copied only when used, the routes, the refusal of nothing).
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { renderBackend } from "../backend/render";
import { renderPythonBackend } from "../backend/python/render";
import { buildApiModel } from "../model/api-model";
import { acceptOf, appAccept, appMaxBytes, csvColumnsOf, maxBytesOf, usesFiles } from "../model/files";
import { type ApiSpec, validateHouseSpec } from "./spec";

const OPS = ["create", "list", "get", "update", "delete"];
const res = (extra: Record<string, unknown> = {}, fields: unknown[] = [{ name: "title", type: "string" }]) =>
  ({ name: "Doc", path: "docs", fields, refs: [], filters: [], counters: [], operations: OPS, ...extra });
const spec = (r: unknown, top: Record<string, unknown> = {}) => ({ resources: [r], ...top }) as unknown as ApiSpec;
const errors = (s: ApiSpec) => validateHouseSpec(s);

test("a file or image field with accept and maxBytes is valid; its defaults are the app's", () => {
  const s = spec(res({}, [{ name: "title", type: "string" }, { name: "scan", type: "file", accept: ["application/pdf", "image/*"], maxBytes: 5000 }, { name: "pic", type: "image", optional: true }]));
  assert.deepEqual(errors(s), []);
  const m = buildApiModel(s);
  assert.ok(usesFiles(m));
  const [scan, pic] = [m.resources[0]!.allFields[1]!, m.resources[0]!.allFields[2]!];
  assert.deepEqual(acceptOf(scan), ["application/pdf", "image/*"]);
  assert.equal(maxBytesOf(scan), 5000);
  assert.ok(acceptOf(pic).every((t) => t.startsWith("image/")));
  assert.ok(appMaxBytes(m) >= 5000);
  assert.ok(appAccept(m).includes("application/pdf"));
});

test("file fields refuse what they cannot hold, and csv checks its shape", () => {
  const bad = (f: Record<string, unknown>) => errors(spec(res({}, [{ name: "title", type: "string" }, { name: "scan", ...f }])));
  assert.match(bad({ type: "file", accept: [] }).join("\n"), /accept must be a list/);
  assert.match(bad({ type: "file", accept: ["nonsense"] }).join("\n"), /not a content type/);
  assert.match(bad({ type: "image", accept: ["application/pdf"] }).join("\n"), /image field takes only image types/);
  assert.match(bad({ type: "file", maxBytes: 0 }).join("\n"), /maxBytes must be a whole number/);
  assert.match(bad({ type: "file", unique: true }).join("\n"), /unique does not apply to a file field/);
  assert.match(bad({ type: "string", accept: ["application/pdf"] }).join("\n"), /only applies to file and image fields/);
  assert.match(errors(spec(res({ csv: {} }))).join("\n"), /csv turns nothing on/);
  assert.match(errors(spec(res({ csv: { export: true }, operations: ["create"] }))).join("\n"), /csv\.export needs the "list" operation/);
  assert.match(errors(spec(res({ csv: { import: true }, operations: ["list"] }))).join("\n"), /csv\.import needs the "create" operation/);
  assert.match(errors(spec(res({ csv: { export: true, exportRule: ["user"] } }))).join("\n"), /needs "auth"/);
  assert.match(errors(spec(res({ path: "files" }, [{ name: "scan", type: "file" }]))).join("\n"), /the path "files"/);
  assert.match(errors(spec(res({ filters: ["scan"] }, [{ name: "scan", type: "file" }]))).join("\n"), /a file is not found by its id/);
});

test("csv columns: id, the fields a client sends, server fields, createdAt; only the client's are imported", () => {
  const m = buildApiModel(spec(res({ csv: { export: true, import: true } }, [{ name: "title", type: "string" }, { name: "pages", type: "integer", optional: true }])));
  const cols = csvColumnsOf(m.resources[0]!, m);
  assert.deepEqual(cols.map((c) => c.name), ["id", "title", "pages", "createdAt"]);
  assert.deepEqual(cols.filter((c) => c.import).map((c) => [c.name, c.required]), [["title", true], ["pages", false]]);
});

test("a spec with no files or csv renders neither runtime, in either backend; one with them renders both", () => {
  const plain = buildApiModel(spec(res()));
  const used = buildApiModel(spec(res({ csv: { export: true, import: true } }, [{ name: "title", type: "string" }, { name: "scan", type: "file", optional: true }])));
  const ts = (m: ReturnType<typeof buildApiModel>) => [...renderBackend(m).keys()];
  const py = (m: ReturnType<typeof buildApiModel>) => [...renderPythonBackend(m).keys()];
  for (const names of [ts(plain), py(plain)]) assert.ok(!names.some((n) => /(^|\/)(files|csv|csvio)\.(ts|py)$/.test(n)), names.join(","));
  assert.ok(ts(used).includes("src/server/files.ts") && ts(used).includes("src/server/csv.ts"));
  assert.ok(py(used).includes("server/files.py") && py(used).includes("server/csvio.py"));
  const app = renderBackend(used).get("src/server/app.ts")!;
  assert.match(app, /"\/files"/);
  assert.match(app, /"\/docs\.csv"/);
  assert.match(renderPythonBackend(used).get("server/app.py")!, /files_router\(/);
  assert.match(renderPythonBackend(used).get("server/routers/doc.py")!, /\/docs\.csv/);
  assert.match(renderPythonBackend(used).get("server/routers/doc.py")!, /\/docs\/import/);
});
