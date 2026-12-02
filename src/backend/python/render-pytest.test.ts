import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildApiModel, type ApiModel } from "../../http/generate";
import { validateHouseSpec, type ApiSpec } from "../../http/spec";
import { renderTests } from "../render-tests";
import { renderPytest } from "./render-pytest";

const repo = join(__dirname, "..", "..", "..");

function load(path: string): ApiModel {
  const spec = JSON.parse(readFileSync(join(repo, path), "utf8")) as ApiSpec;
  assert.deepEqual(validateHouseSpec(spec), [], `${path} is valid`);
  return buildApiModel(spec);
}

/** The docstrings of the `test_*` functions: the line after each `def test_...` header, read as a string literal. */
function docstrings(text: string): string[] {
  return [...text.matchAll(/^def (test_[a-z0-9_]+)\([^)]*\) -> None:\n {4}("(?:[^"\\]|\\.)*")$/gm)].map((m) => JSON.parse(m[2]!) as string);
}

const titles = (text: string): string[] => [...text.matchAll(/^test\(("(?:[^"\\]|\\.)*"),/gm)].map((m) => JSON.parse(m[1]!) as string);

const FILE_LEVEL = [
  "GET / is 404 with a JSON error",
  "a body that is not JSON is 400 with a JSON error",
  "a body that cannot be decompressed is 400 with a JSON error, not 500",
  "every table exists and starts empty",
];

for (const path of ["src/fixtures/python-kitchen.spec.json", "examples/http/todos.spec.json", "examples/http/blog.spec.json"]) {
  test(`${path}: the file-level tests of test/app.test.ts, each docstring its TypeScript title word for word`, () => {
    const m = load(path);
    const py = renderPytest(m);
    const docs = docstrings(py);
    assert.deepEqual(docs, FILE_LEVEL);
    const ts = new Set(titles(renderTests(m)));
    for (const d of docs) assert.ok(ts.has(d), `"${d}" is a title of the TypeScript app's test/app.test.ts`);
    assert.equal(new Set(py.match(/^def (test_[a-z0-9_]+)/gm)).size, docs.length, "every test function has its own name");
  });
}

test("the fixtures: one migrated in-memory database, the app through TestClient, every table emptied before each test", () => {
  const m = load("src/fixtures/python-kitchen.spec.json");
  const py = renderPytest(m);
  assert.ok(py.includes("database = open_db(None)"));
  assert.ok(py.includes("with TestClient(create_app(db), raise_server_exceptions=False) as test_client:"));
  assert.ok(py.includes("@pytest.fixture(autouse=True)\ndef empty_tables(db: Database) -> None:"));
  const deletes = [...py.matchAll(/conn\.execute\(sa\.delete\([a-z_]+_table\.([a-z_]+)\)\)/g)].map((x) => x[1]);
  assert.deepEqual(deletes, ["classes", "head_coaches", "players", "teams"], "children before parents, so no foreign key refuses the delete");
  assert.ok(py.includes('client.post("/", headers={"content-type": "application/json", "content-encoding": "gzip"}, content=b"not gzip")'));
  for (const t of ["classes", "head_coaches", "players", "teams"]) assert.ok(py.includes(`.${t})).all() == []`), t);
});

test("rendering is deterministic", () => {
  const m = load("examples/http/blog.spec.json");
  assert.equal(renderPytest(m), renderPytest(m));
});
