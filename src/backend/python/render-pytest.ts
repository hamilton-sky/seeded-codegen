// Renders tests/test_app.py: pytest checks against the app through FastAPI's TestClient on an in-memory database.
// Each test is the counterpart of one test of the TypeScript app's test/app.test.ts (src/backend/render-tests.ts),
// its docstring that test's title word for word, so the CLI's gate proves the Python app keeps the same contract.
import type { ApiModel } from "../../http/generate";
import { moduleName, pyStr, tableVar, testName } from "./names";
import { HEADER } from "./render-pydantic";

type ModelResource = ApiModel["resources"][number];

const tableMod = (r: ModelResource): string => `${moduleName(r)}_table`;

/** One test: `def test_<title>(<fixtures>) -> None:` with the title as its docstring. */
export function pyTest(title: string, fixtures: string[], body: string[], used: Set<string>): string[] {
  const params = fixtures.map((f) => `${f}: ${f === "db" ? "Database" : "TestClient"}`).join(", ");
  return [``, ``, `def ${testName(title, used)}(${params}) -> None:`, `    ${pyStr(title)}`, ...body.map((l) => `    ${l}`)];
}

/** The file-level tests of render-tests.ts: the root, the body reader, the tables. */
function fileTests(model: ApiModel, used: Set<string>): string[] {
  return [
    ...pyTest("GET / is 404 with a JSON error", ["client"], [
      `r = client.get("/")`,
      `assert r.status_code == 404`,
      `assert isinstance(r.json().get("error"), str)`,
    ], used),
    ...pyTest("a body that is not JSON is 400 with a JSON error", ["client"], [
      `r = client.post("/", headers={"content-type": "application/json"}, content=b"{ nope")`,
      `assert r.status_code == 400`,
      `assert isinstance(r.json().get("error"), str)`,
    ], used),
    ...pyTest("a body that cannot be decompressed is 400 with a JSON error, not 500", ["client"], [
      `r = client.post("/", headers={"content-type": "application/json", "content-encoding": "gzip"}, content=b"not gzip")`,
      `assert r.status_code == 400`,
      `assert isinstance(r.json().get("error"), str)`,
    ], used),
    ...pyTest("every table exists and starts empty", ["db"], [
      `with db.transaction() as conn:`,
      ...model.resources.map((r) => `    assert conn.execute(sa.select(${tableMod(r)}.${tableVar(r)})).all() == []`),
    ], used),
  ];
}

export function renderPytest(model: ApiModel): string {
  const used = new Set<string>();
  const byModule = [...model.resources].sort((a, b) => (moduleName(a) < moduleName(b) ? -1 : 1));
  const out: string[] = [
    HEADER,
    ``,
    `The app's contract tests: one per test of the TypeScript app's test/app.test.ts, its docstring that test's title.`,
    `Every test runs against one in-memory database, through FastAPI's TestClient, and starts on empty tables.`,
    `"""`,
    ``,
    `from collections.abc import Iterator`,
    ``,
    `import pytest`,
    `import sqlalchemy as sa`,
    `from fastapi.testclient import TestClient`,
    ``,
    `from server.app import create_app`,
    `from server.db import Database, open_db`,
    ...byModule.map((r) => `from server.tables import ${moduleName(r)} as ${tableMod(r)}`),
    ``,
    ``,
    `@pytest.fixture(scope="module")`,
    `def db() -> Iterator[Database]:`,
    `    """One in-memory database, migrated, for the whole file."""`,
    `    database = open_db(None)`,
    `    yield database`,
    `    database.close()`,
    ``,
    ``,
    `@pytest.fixture(scope="module")`,
    `def client(db: Database) -> Iterator[TestClient]:`,
    `    """The app on that database; an unexpected error is its 500 answer, as for a real caller."""`,
    `    with TestClient(create_app(db), raise_server_exceptions=False) as test_client:`,
    `        yield test_client`,
    ``,
    ``,
    `@pytest.fixture(autouse=True)`,
    `def empty_tables(db: Database) -> None:`,
    `    """Every test starts on empty tables (children first, so no foreign key refuses the delete)."""`,
    `    with db.transaction() as conn:`,
    ...[...model.resources].reverse().map((r) => `        conn.execute(sa.delete(${tableMod(r)}.${tableVar(r)}))`),
    ...fileTests(model, used),
  ];
  return `${out.join("\n")}\n`;
}
