import { test } from "node:test";
import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildApiModel, type ApiModel } from "../../http/generate";
import { validateHouseSpec, type ApiSpec } from "../../http/spec";
import { renderTests } from "../render-tests";
import { renderPytest, renderPytestWeb } from "./render-pytest";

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

const titles = (text: string): string[] => [...text.matchAll(/^(?:test|hooked)\(("(?:[^"\\]|\\.)*"),/gm)].map((m) => JSON.parse(m[1]!) as string);

const FILE_LEVEL = [
  "GET / is 404 with a JSON error",
  "a body that is not JSON is 400 with a JSON error",
  "a body that cannot be decompressed is 400 with a JSON error, not 500",
  "every table exists and starts empty",
];

const PARITY = [
  "src/fixtures/python-kitchen.spec.json",
  "src/fixtures/python-computed.spec.json",
  "examples/http/blog.spec.json",
  "examples/http/books.spec.json",
  "examples/http/contacts.spec.json",
  "examples/http/inventory.spec.json",
  "examples/http/todos.spec.json",
];

for (const path of PARITY) {
  test(`${path}: tests/test_app.py has one test per test of test/app.test.ts, each docstring its TypeScript title word for word`, () => {
    const m = load(path);
    const py = renderPytest(m);
    const docs = docstrings(py);
    const ts = titles(renderTests(m));
    assert.ok(ts.length > FILE_LEVEL.length, "the TypeScript app has per-resource tests");
    assert.deepEqual([...docs].sort(), [...ts].sort(), "the docstrings are the TypeScript titles, as a multiset");
    for (const t of FILE_LEVEL) assert.ok(docs.includes(t), t);
    assert.equal(new Set(py.match(/^def (test_[a-z0-9_]+)/gm)).size, docs.length, "every test function has its own name");
    assert.equal((py.match(/^def test_/gm) ?? []).length, docs.length, "every test function has a docstring");
  });
}

test("the sample values follow render-tests.ts: dates in declaration order, unique values per call, within the counter's range", () => {
  const py = renderPytest(load("src/fixtures/python-kitchen.spec.json"));
  assert.ok(py.includes('"born": (datetime.date(2030, 1, 1) + datetime.timedelta(days=n * 1 + 0)).isoformat()'), "date i of row n is 2030-01-01 + n*K + i");
  assert.ok(py.includes('"email": "user" + str(n) + "@example.com"'), "a unique email per call");
  assert.ok(py.includes('"position": "forward"'), "a values field takes its default");
  assert.ok(py.includes('"goals": 1'), "a counter field starts at 1 inside its floor 0 and ceiling 50");
  assert.ok(py.includes('"teamId": shared_team(client)["id"]'), "a ref names the test's shared parent");
  const inventory = renderPytest(load("examples/http/inventory.spec.json"));
  assert.ok(inventory.includes('"sku": "sku-" + str(n)'), "a unique string differs per call");
});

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

const HOOKED = ["src/fixtures/hooks.spec.json", "targets/booking/spec.json", "targets/orders/spec.json", "targets/projects/spec.json", "targets/inventory/spec.json", "src/fixtures/python-rules.spec.json"];

for (const path of HOOKED) {
  test(`${path} (hooks or actions): the docstrings are the TypeScript titles too`, () => {
    const m = load(path);
    assert.deepEqual([...docstrings(renderPytest(m))].sort(), [...titles(renderTests(m))].sort());
  });
}

test("on a resource with hooks or actions a boolean with a default is sampled at its default, as render-tests.ts does", () => {
  const hooked = renderPytest(load("src/fixtures/hooks.spec.json"));
  assert.ok(hooked.includes('"archived": False'), "the archived flag the person's rules key on is the ordinary case");
  assert.ok(!hooked.includes('"archived": True'));
  const inventory = renderPytest(load("targets/inventory/spec.json"));
  assert.ok(inventory.includes('"archived": False'));
  const spec = JSON.parse(readFileSync(join(repo, "src/fixtures/hooks.spec.json"), "utf8")) as { resources: Record<string, unknown>[] };
  for (const r of spec.resources) {
    delete r.hooks;
    delete r.actions;
  }
  const plain = renderPytest(buildApiModel(spec as unknown as ApiSpec));
  assert.ok(plain.includes('"archived": True'), "without hooks or actions the sample is True, as before");
});

test("input_<module> binds n only when a sample value uses it, so ruff finds no unused variable", () => {
  const orders = renderPytest(load("targets/orders/spec.json"));
  assert.ok(orders.includes('    next_call("OrderLine")\n    return {"quantity": 1, '), "every OrderLine sample is a constant");
  assert.ok(orders.includes('    n = next_call("Product")\n'), "Product's name differs per call");
  const flags = { resources: [{ name: "Flag", path: "flags", fields: [{ name: "n", type: "boolean" }], refs: [], operations: ["create"], filters: [], counters: [] }] } as unknown as ApiSpec;
  const py = renderPytest(buildApiModel(flags));
  assert.ok(py.includes('    next_call("Flag")\n    return {"n": True}'), "a field named n is not a use of n");
});

test("the business-rule tests are ported: server-set fields, transitions, guards, editable moves, whileParent, computed, aggregates", () => {
  const m = load("src/fixtures/python-rules.spec.json");
  const docs = docstrings(renderPytest(m));
  const rules = titles(renderTests(m)).filter((t) => /set by the server|publish|archive|revive|start|finish|back|PATCH moving|PATCH may move|adding one to|worked out|with no children|counts its/.test(t));
  assert.ok(rules.length >= 20, `the TypeScript app has the rule tests: ${rules.length}`);
  for (const t of rules) assert.ok(docs.includes(t), t);
  const py = renderPytest(m);
  assert.ok(py.includes(`conn.execute(sa.update(board_table.boards).where(board_table.boards.c["id"] == parent["id"]).values({"status": "archived"}))`), "a state no plain transition reaches is set in the database");
  assert.ok(py.includes(`want = ((row["budget"] * 2) + 1)`), "a computed field's formula, over the row");
  assert.ok(py.includes(`assert call(client, "POST", "/cards/" + row["id"] + "/start").status == 200, "start on the way"`), "a state reached through plain transitions");
});

test("a computed field's test POSTs values the database cannot work it out from, as the TypeScript app's test does", () => {
  const ratios = renderPytest(load("src/fixtures/python-computed.spec.json"));
  const rules = renderPytest(load("src/fixtures/python-rules.spec.json"));
  const cases: [string, string, string, string, string[]][] = [
    [ratios, "Ratio: a POST whose q cannot be worked out is 400", "ratio", "/ratios", ['b["a"] = 1', 'b["b"] = 0']],
    [ratios, "Ratio: a POST whose big cannot be worked out is 400", "ratio", "/ratios", ['b["n"] = 2147483647']],
    [ratios, "Ratio: a POST whose twice cannot be worked out is 400", "ratio", "/ratios", ['b["a"] = 1.7976931348623157e+308']],
    [rules, "Board: a POST whose weight cannot be worked out is 400", "board", "/boards", ['b["budget"] = 1.7976931348623157e+308']],
    [rules, "Card: a POST whose double cannot be worked out is 400", "card", "/cards", ['b["points"] = 2147483647']],
  ];
  for (const [text, title, m, path, sets] of cases) {
    const body = [
      `    ${JSON.stringify(title)}`,
      `    b = input_${m}(client)`,
      ...sets.map((s) => `    ${s}`),
      `    r = call(client, "POST", ${JSON.stringify(path)}, b)`,
      `    assert r.status == 400, r.body`,
      `    assert r.body == {"error": "A value is not valid for the database"}`,
      ``,
    ].join("\n");
    assert.ok(text.includes(`(client: TestClient) -> None:\n${body}`), `${title}:\n${body}`);
  }
});

// ── --ui: the redirect as the root test, and tests/test_web.py for web-serve.test.ts ─────────────────────

const EXAMPLES = PARITY.filter((p) => p.startsWith("examples/http/"));

for (const path of EXAMPLES) {
  test(`${path} --ui: tests/test_app.py's docstrings are renderTests(model, { ui: true })'s titles, word for word`, () => {
    const m = load(path);
    const py = renderPytest(m, { ui: true });
    const docs = docstrings(py);
    const ts = titles(renderTests(m, { ui: true }));
    assert.deepEqual([...docs].sort(), [...ts].sort(), "the docstrings are the TypeScript --ui titles, as a multiset");
    for (const t of ["GET / redirects to /ui/", "an unknown path is 404 with a JSON error"]) assert.ok(docs.includes(t), t);
    assert.ok(!docs.includes("GET / is 404 with a JSON error"), "the backend-only root test is replaced");
    assert.equal(new Set(py.match(/^def (test_[a-z0-9_]+)/gm)).size, docs.length, "every test function has its own name");
    assert.equal(renderPytest(m, {}), renderPytest(m), "no options is no --ui");
  });
}

test("--ui: the redirect test asks for GET / without following it: 302 to /ui/", () => {
  const py = renderPytest(load("examples/http/todos.spec.json"), { ui: true });
  const at = py.indexOf(`    "GET / redirects to /ui/"\n`);
  assert.ok(at > 0, py);
  const body = py.slice(at, py.indexOf("\n\n\n", at));
  assert.ok(body.includes(`client.get("/", follow_redirects=False)`), body);
  assert.ok(body.includes("assert r.status_code == 302"), body);
  assert.ok(body.includes(`assert r.headers["location"] == "/ui/"`), body);
});

test("tests/test_web.py has one test per test(...) of web-runtime/test/web-serve.test.ts, its docstring that title word for word", () => {
  const serve = readFileSync(join(repo, "web-runtime", "test", "web-serve.test.ts"), "utf8");
  const ts = titles(serve);
  assert.ok(ts.length >= 8, "fixture sanity: web-serve.test.ts has its tests");
  const py = renderPytestWeb();
  const docs = docstrings(py);
  assert.deepEqual(docs, ts, "one test per title, in the same order");
  assert.equal(new Set(py.match(/^def (test_[a-z0-9_]+)/gm)).size, docs.length, "every test function has its own name");
  assert.equal((py.match(/^def test_/gm) ?? []).length, docs.length, "every test function has a docstring");
  assert.equal(renderPytestWeb(), py, "deterministic");
});

test("tests/test_web.py sends the paths that try to leave dist/web exactly as written, to a real server", () => {
  const py = renderPytestWeb();
  for (const path of ["/ui/..%2fpackage.json", "/ui/%2e%2e/package.json", "/ui/../package.json", "/ui/assets/..%2f..%2f..%2fpackage.json", "/ui/%2e%2e%2fpackage.json"]) {
    assert.ok(py.includes(JSON.stringify(path)), path);
  }
  assert.ok(py.includes("http.client"), "a raw HTTP client: a URL library would normalise the dots away");
  assert.ok(py.includes("uvicorn"), "the app served by uvicorn, as npm start serves it");
});

test("whileParent leaving out the parent's initial state: the pytest file moves the shared parent as the TypeScript tests do", () => {
  const m = load("src/fixtures/held-parent.spec.json");
  const py = renderPytest(m);
  assert.ok(py.includes("def make_claim_in(client: TestClient, state: str) -> Row:"));
  assert.ok(py.includes(`    if state == "in-review":\n        assert call(client, "POST", "/claims/" + row["id"] + "/submit").status == 200`));
  assert.ok(py.includes(`    if state == "closed":\n        with test_db[0].transaction() as conn:`));
  assert.ok(py.includes("test_db: list[Database] = []") && py.includes("    test_db.append(database)"));
  assert.ok(py.includes(`"claimId": shared_claim(client, "in-review")["id"]`) && py.includes(`"claimId": shared_claim(client, "closed")["id"]`));
  assert.ok(py.includes(`parent = make_claim_in(client, "in-review")`));
  assert.deepEqual(docstrings(py), titles(renderTests(m)));
  // A spec whose whileParent allows the initial state gets none of it.
  const orders = renderPytest(load("targets/orders/spec.json"));
  assert.ok(!orders.includes("make_order_in") && !orders.includes("test_db"));
});

test("a parent with a beforeCreate hook: the pytest file passes a test's own parent to input_<child>(), as the TypeScript tests do", () => {
  const m = load("src/fixtures/hooked-parent.spec.json");
  const py = renderPytest(m);
  assert.ok(py.includes("def input_interview(client: TestClient, given: Row | None = None) -> Row:"));
  assert.ok(py.includes(`"applicationId": given["applicationId"] if "applicationId" in given else shared_application(client)["id"]`));
  assert.ok(py.includes(`b = input_interview(client, {"applicationId": parent["id"]})`));
  assert.ok(py.includes("def input_application(client: TestClient) -> Row:"));
  assert.deepEqual(docstrings(py), titles(renderTests(m)));
});
