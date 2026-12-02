// Renders tests/test_app.py: pytest checks against the app through FastAPI's TestClient on an in-memory database.
// Each test is the counterpart of one test of the TypeScript app's test/app.test.ts (src/backend/render-tests.ts),
// its docstring that test's title word for word, so the CLI's gate proves the Python app keeps the same contract.
import type { ApiModel } from "../../http/generate";
import { declaresCustom } from "../render-custom";
import { columnName, moduleName, pyNum, pyStr, tableVar, testName } from "./names";
import { HEADER, INT_MAX, INT_MIN } from "./render-pydantic";

type ModelResource = ApiModel["resources"][number];
type ModelField = ModelResource["allFields"][number];
type Counter = ModelResource["counters"][number];

const tableMod = (r: ModelResource): string => `${moduleName(r)}_table`;
const tableRef = (r: ModelResource): string => `${tableMod(r)}.${tableVar(r)}`;
const col = (r: ModelResource, field: string): string => `${tableRef(r)}.c[${pyStr(columnName(field))}]`;
/** A key of a body or row: the field's name, as the JSON carries it. */
const key = (field: string): string => `[${pyStr(field)}]`;

// The sampling rules of render-tests.ts, ported as they are: the same values, so both apps meet the same rows.

/** The bounds the router's counter uses, as render-fastapi computes them. */
function counterBounds(c: Counter, f: ModelField): { floor: number; ceiling: number } {
  return { floor: Math.max(c.floor ?? f.min ?? INT_MIN, INT_MIN), ceiling: Math.min(c.ceiling ?? f.max ?? INT_MAX, INT_MAX) };
}

/** The values a number field accepts: its min/max, for integers whole numbers within int32. */
function fieldRange(f: ModelField): { lo: number; hi: number } {
  if (f.type === "integer") return { lo: Math.ceil(Math.max(f.min ?? INT_MIN, INT_MIN)), hi: Math.floor(Math.min(f.max ?? INT_MAX, INT_MAX)) };
  return { lo: f.min ?? -Infinity, hi: f.max ?? Infinity };
}

/** The values a counter step may land on: inside the counter's bounds and the field's own. */
function stepRange(c: Counter, f: ModelField): { lo: number; hi: number } {
  const { floor, ceiling } = counterBounds(c, f);
  const { lo, hi } = fieldRange(f);
  return { lo: Math.max(Math.ceil(floor), lo), hi: Math.min(Math.floor(ceiling), hi) };
}

/** The sample value range of a number field: the field's range, narrowed to its counters' ranges when they overlap. */
function sampleRange(f: ModelField, r: ModelResource): { lo: number; hi: number } {
  let { lo, hi } = fieldRange(f);
  for (const c of r.counters.filter((x) => x.field === f.name)) {
    const s = stepRange(c, f);
    const next = { lo: Math.max(lo, s.lo), hi: Math.min(hi, s.hi) };
    if (next.lo <= next.hi) ({ lo, hi } = next);
  }
  return { lo, hi };
}

/** Whether a unique field can hold two distinct values, so a test may create two rows of its resource. */
function holdsTwo(f: ModelField, r: ModelResource): boolean {
  if (f.values) return f.values.length >= 2;
  if (f.type !== "integer" && f.type !== "number") return true;
  const { lo, hi } = sampleRange(f, r);
  return f.type === "integer" ? hi - lo >= 1 : lo < hi;
}

/** The resource's `format: "date"` fields, in declaration order. */
const dateFields = (r: ModelResource): ModelField[] => r.allFields.filter((f) => f.type === "string" && f.format === "date");

/**
 * The Python expression of a field's sample value in `input_<module>()`, where `n` counts the calls for this resource
 * since the test began: render-tests.ts's sampleValue. Date field `i` of row `n` is 2030-01-01 plus `n × K + i` days.
 * On a resource with hand-written hooks or actions, a non-unique boolean with a default is sampled at its default.
 */
function sampleValue(f: ModelField, r: ModelResource): string {
  switch (f.type) {
    case "string":
      if (f.format === "date") {
        const dates = dateFields(r);
        return `(datetime.date(2030, 1, 1) + datetime.timedelta(days=n * ${dates.length} + ${dates.indexOf(f)})).isoformat()`;
      }
      if (f.values) {
        if (f.unique) return `[${f.values.map(pyStr).join(", ")}][n % ${f.values.length}]`;
        return pyStr(typeof f.default === "string" ? f.default : f.values[0]!);
      }
      return f.format === "email" ? `"user" + str(n) + "@example.com"` : `${pyStr(`${f.name}-`)} + str(n)`;
    case "boolean":
      if (f.unique) return "n % 2 == 0";
      return declaresCustom(r) && typeof f.default === "boolean" ? (f.default ? "True" : "False") : "True";
    default: {
      const { lo, hi } = sampleRange(f, r);
      const start = Math.min(Math.max(f.min ?? 1, lo), hi);
      if (!f.unique) return pyNum(start);
      if (f.type === "integer") return `${pyNum(lo)} + ((${pyNum(start - lo)} + n) % ${pyNum(hi - lo + 1)})`;
      if (Number.isFinite(lo) && Number.isFinite(hi)) return `${pyNum(lo)} + ${pyNum(hi - lo)} * (n / (n + 1))`;
      if (Number.isFinite(hi)) return `${pyNum(hi)} - n`;
      return `${pyNum(start)} + n`;
    }
  }
}

/** "a" or "an" before a field name. */
const article = (name: string): string => (/^[aeiou]/i.test(name) ? "an" : "a");

/** A string that is not one of `values`. */
function outside(values: string[]): string {
  let v = "not-one-of-them";
  while (values.includes(v)) v += "-x";
  return v;
}

const status = (call: string, code: number): string => `assert ${call}.status == ${code}`;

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

/** input_<module>, make_<module> and, for a parent, shared_<module>: render-tests.ts's helpers. */
function helpers(r: ModelResource, model: ApiModel): string[] {
  const m = moduleName(r);
  const samples = r.allFields.filter((f) => !f.isRef).map((f) => ({ f, value: sampleValue(f, r) }));
  // Every sample may be a constant (an OrderLine of only a quantity): then `n` would be unused, which ruff refuses.
  const usesN = samples.some(({ value }) => /\bn\b/.test(value.replace(/"(?:[^"\\]|\\.)*"/g, '""')));
  const values = [
    ...samples.map(({ f, value }) => `${pyStr(f.name)}: ${value}`),
    ...r.allFields.filter((f) => f.isRef).map((f) => `${pyStr(f.name)}: shared_${moduleName(model.resources.find((p) => p.name === f.isRef!.resource)!)}(client)["id"]`),
  ];
  const isParent = model.resources.some((c) => c.allFields.some((f) => f.isRef?.resource === r.name));
  const shared = isParent
    ? [
        ``,
        ``,
        `def shared_${m}(client: TestClient) -> Row:`,
        `    """The ${r.name} this test's children refer to: made once per test, so its unique fields never run out of values."""`,
        `    row = parents.get(${pyStr(r.name)})`,
        `    if row is None:`,
        `        row = make_${m}(client)`,
        `        parents[${pyStr(r.name)}] = row`,
        `    return row`,
      ]
    : [];
  return [
    ``,
    ``,
    `def input_${m}(client: TestClient) -> Row:`,
    `    """A valid ${r.name} body with values counted per test (see seq); its parents are the test's shared ones."""`,
    `    ${usesN ? "n = " : ""}next_call(${pyStr(r.name)})`,
    `    return {${values.join(", ")}}`,
    ``,
    ``,
    `def make_${m}(client: TestClient) -> Row:`,
    `    """POSTs a valid ${r.name}: the created row."""`,
    `    return post(client, ${pyStr(`/${r.path}`)}, input_${m}(client))`,
    ...shared,
  ];
}

/** render-tests.ts's resourceTests: each test the TypeScript app has for this resource, with its title. */
function resourceTests(r: ModelResource, used: Set<string>): string[] {
  const T = r.name;
  const m = moduleName(r);
  const path = `/${r.path}`;
  const P = pyStr(path);
  const at = (row: string): string => `${pyStr(`${path}/`)} + ${row}["id"]`;
  const ops = new Set(r.operations);
  const out: string[] = [];
  const t = (title: string, body: string[], fixtures: string[] = ["client"]): void => void out.push(...pyTest(title, fixtures, body, used));

  t(`${T}: create is 201 with a string id`, [`row = make_${m}(client)`, `assert isinstance(row["id"], str)`]);
  if (ops.has("get"))
    t(`${T}: GET /:id returns the created row; an unknown id is 404`, [
      `row = make_${m}(client)`,
      `r = call(client, "GET", ${at("row")})`,
      `assert r.status == 200`,
      `assert r.body == row`,
      status(`call(client, "GET", ${pyStr(`${path}/missing`)})`, 404),
    ]);
  if (ops.has("list")) {
    const lines = [`row = make_${m}(client)`];
    if (r.paginate) {
      const max = r.paginate.maxLimit;
      lines.push(
        `seen = False`,
        `offset = 0`,
        `while not seen:`,
        `    r = call(client, "GET", ${pyStr(`${path}?limit=${max}&offset=`)} + str(offset))`,
        `    assert r.status == 200`,
        `    seen = any(x["id"] == row["id"] for x in r.body["items"])`,
        `    if offset + ${max} >= r.body["total"]:`,
        `        break`,
        `    offset += ${max}`,
        `assert seen`,
      );
    } else {
      lines.push(`r = call(client, "GET", ${P})`, `assert r.status == 200`, `assert any(x["id"] == row["id"] for x in r.body)`);
    }
    t(`${T}: the list contains the created row`, lines);
  }
  for (const f of r.allFields.filter((x) => x.required))
    t(`${T}: leaving out ${f.name} is 400`, [`b = input_${m}(client)`, `del b${key(f.name)}`, status(`call(client, "POST", ${P}, b)`, 400)]);
  for (const f of r.allFields.filter((x) => x.required && x.type === "string"))
    t(`${T}: a blank ${f.name} is 400`, [`b = input_${m}(client)`, `b${key(f.name)} = "   "`, status(`call(client, "POST", ${P}, b)`, 400)]);
  for (const f of dateFields(r))
    t(`${T}: ${article(f.name)} ${f.name} that is not a date is 400`, [
      `b = input_${m}(client)`,
      `b${key(f.name)} = "not-a-date"`,
      status(`call(client, "POST", ${P}, b)`, 400),
      `b${key(f.name)} = "2031-02-30"`,
      status(`call(client, "POST", ${P}, b)`, 400),
    ]);
  for (const f of r.allFields.filter((x) => x.type === "string" && x.values))
    t(`${T}: ${article(f.name)} ${f.name} outside its values is 400`, [
      `b = input_${m}(client)`,
      `b${key(f.name)} = ${pyStr(outside(f.values!))}`,
      status(`call(client, "POST", ${P}, b)`, 400),
    ]);
  for (const f of r.allFields.filter((x) => x.unique))
    t(`${T}: a duplicate ${f.name} is 409`, [
      `row = make_${m}(client)`,
      `b = input_${m}(client)`,
      `b${key(f.name)} = row${key(f.name)}`,
      status(`call(client, "POST", ${P}, b)`, 409),
    ]);
  const twoRows = r.allFields.filter((x) => x.unique).every((x) => holdsTwo(x, r));
  const dropImmutable = r.allFields.filter((x) => x.immutable).map((x) => `del b${key(x.name)}`);
  for (const f of r.allFields.filter((x) => x.unique && !x.immutable)) {
    if (ops.has("update") && twoRows)
      t(`${T}: a duplicate ${f.name} in PATCH is 409; a row may keep its own ${f.name}`, [
        `row = make_${m}(client)`,
        `other = make_${m}(client)`,
        status(`call(client, "PATCH", ${at("other")}, {${pyStr(f.name)}: row${key(f.name)}})`, 409),
        `r = call(client, "PATCH", ${at("row")}, {${pyStr(f.name)}: row${key(f.name)}})`,
        `assert r.status == 200, r.body`,
        `assert r.body${key(f.name)} == row${key(f.name)}`,
      ]);
    if (ops.has("replace") && twoRows)
      t(`${T}: a duplicate ${f.name} in PUT is 409`, [
        `row = make_${m}(client)`,
        `other = make_${m}(client)`,
        `b = input_${m}(client)`,
        ...r.allFields.filter((x) => x.unique && x !== f).map((x) => `b${key(x.name)} = other${key(x.name)}`),
        `b${key(f.name)} = row${key(f.name)}`,
        ...dropImmutable,
        status(`call(client, "PUT", ${at("other")}, b)`, 409),
      ]);
    if (ops.has("replace"))
      t(`${T}: PUT may keep the row's own ${f.name}`, [
        `row = make_${m}(client)`,
        `b = input_${m}(client)`,
        `b${key(f.name)} = row${key(f.name)}`,
        ...dropImmutable,
        `r = call(client, "PUT", ${at("row")}, b)`,
        `assert r.status == 200, r.body`,
        `assert r.body${key(f.name)} == row${key(f.name)}`,
      ]);
  }
  for (const f of r.allFields.filter((x) => x.immutable)) {
    if (ops.has("update"))
      t(`${T}: sending the immutable ${f.name} to PATCH is 400`, [
        `row = make_${m}(client)`,
        status(`call(client, "PATCH", ${at("row")}, {${pyStr(f.name)}: row${key(f.name)}})`, 400),
      ]);
    if (ops.has("replace"))
      t(`${T}: sending the immutable ${f.name} to PUT is 400`, [
        `row = make_${m}(client)`,
        `b = input_${m}(client)`,
        `b${key(f.name)} = row${key(f.name)}`,
        status(`call(client, "PUT", ${at("row")}, b)`, 400),
      ]);
  }
  if (ops.has("delete"))
    t(`${T}: delete is 204, then 404`, [
      `row = make_${m}(client)`,
      status(`call(client, "DELETE", ${at("row")})`, 204),
      status(`call(client, ${pyStr(ops.has("get") ? "GET" : "DELETE")}, ${at("row")})`, 404),
    ]);
  if (r.paginate) t(`${T}: limit above ${r.paginate.maxLimit} is 400`, [status(`call(client, "GET", ${pyStr(`${path}?limit=${r.paginate.maxLimit + 1}`)})`, 400)]);
  return out;
}

/** The ids in a table, read straight from the database. */
const ids = (r: ModelResource): string => `conn.execute(sa.select(${col(r, "id")})).scalars().all()`;

/** render-tests.ts's refTests: per ref, the missing parent, restrict, cascade and the nested list. */
function refTests(c: ModelResource, model: ApiModel, used: Set<string>): string[] {
  const out: string[] = [];
  const cm = moduleName(c);
  for (const f of c.allFields.filter((x) => x.isRef)) {
    const ref = f.isRef!;
    const p = model.resources.find((x) => x.name === ref.resource)!;
    const P = p.name;
    const pm = moduleName(p);
    const withParent = [`parent = shared_${pm}(client)`, `b = input_${cm}(client)`, `b${key(f.name)} = parent["id"]`, `child = post(client, ${pyStr(`/${c.path}`)}, b)`];
    const parentAt = `${pyStr(`/${p.path}/`)} + parent["id"]`;
    out.push(
      ...pyTest(`${c.name}: a${/^[aeiou]/.test(f.name) ? "n" : ""} ${f.name} naming a missing ${P} is 400`, ["client"], [
        `b = input_${cm}(client)`,
        `b${key(f.name)} = "missing"`,
        status(`call(client, "POST", ${pyStr(`/${c.path}`)}, b)`, 400),
      ], used),
    );
    if (p.operations.includes("delete") && ref.onDelete === "restrict")
      out.push(
        ...pyTest(`${c.name}: deleting a${/^[AEIOU]/.test(P) ? "n" : ""} ${P} that still has a ${c.name} (restrict) is 409`, ["client", "db"], [
          ...withParent,
          status(`call(client, "DELETE", ${parentAt})`, 409),
          `with db.transaction() as conn:`,
          `    assert parent["id"] in ${ids(p)}`,
          `    assert child["id"] in ${ids(c)}`,
        ], used),
      );
    // As in render-tests.ts: another restrict ref to the same parent resource names a second parent; when the parent
    // cannot hold two rows, there is no cascade test.
    const restrictToSame = c.allFields.filter((x) => x !== f && x.isRef?.resource === P && x.isRef.onDelete === "restrict");
    const twoParents = p.allFields.filter((x) => x.unique).every((x) => holdsTwo(x, p));
    if (p.operations.includes("delete") && ref.onDelete === "cascade" && (restrictToSame.length === 0 || twoParents))
      out.push(
        ...pyTest(`${c.name}: deleting a${/^[AEIOU]/.test(P) ? "n" : ""} ${P} deletes its ${c.path} (cascade)`, ["client", "db"], [
          ...withParent.slice(0, 3),
          ...restrictToSame.map((x) => `b${key(x.name)} = make_${pm}(client)["id"]`),
          withParent[3]!,
          status(`call(client, "DELETE", ${parentAt})`, 204),
          `with db.transaction() as conn:`,
          `    assert child["id"] not in ${ids(c)}`,
        ], used),
      );
    if (ref.nestedList)
      out.push(
        ...pyTest(`${c.name}: GET /${p.path}/:id/${c.path} lists the ${P}'s ${c.path}; an unknown ${P} is 404`, ["client"], [
          ...withParent,
          `r = call(client, "GET", ${pyStr(`/${p.path}/`)} + parent["id"] + ${pyStr(`/${c.path}`)})`,
          `assert r.status == 200`,
          `assert any(x["id"] == child["id"] for x in r.body)`,
          status(`call(client, "GET", ${pyStr(`/${p.path}/missing/${c.path}`)})`, 404),
        ], used),
      );
  }
  return out;
}

/** render-tests.ts's counterTests: within bounds, below the floor, above the ceiling, a non-integer input. */
function counterTests(r: ModelResource, used: Set<string>): string[] {
  const out: string[] = [];
  const T = r.name;
  const m = moduleName(r);
  for (const c of r.counters) {
    const f = r.allFields.find((x) => x.name === c.field)!;
    const { floor, ceiling } = counterBounds(c, f);
    const step = stepRange(c, f);
    const url = `${pyStr(`/${r.path}/`)} + row["id"] + ${pyStr(`/${c.action}`)}`;
    const start = [`row = make_${m}(client)`, `v = row${key(f.name)}`];
    const unchanged = [
      `with db.transaction() as conn:`,
      `    assert conn.execute(sa.select(${col(r, f.name)}).where(${col(r, "id")} == row["id"])).scalar_one_or_none() == v`,
    ];
    if (step.lo <= step.hi)
      out.push(
        ...pyTest(`${T}: ${c.action} within bounds returns the new ${f.name}`, ["client"], [
          ...start,
          `delta = 1 if v + 1 <= ${pyNum(step.hi)} else -1 if v - 1 >= ${pyNum(step.lo)} else 0`,
          `r = call(client, "POST", ${url}, {${pyStr(c.input)}: delta})`,
          `assert r.status == 200, r.body`,
          `assert r.body${key(f.name)} == v + delta`,
        ], used),
      );
    out.push(
      ...pyTest(`${T}: ${c.action} below the floor ${pyNum(floor)} is 409 and leaves ${f.name} unchanged`, ["client", "db"], [
        ...start,
        status(`call(client, "POST", ${url}, {${pyStr(c.input)}: ${pyNum(Math.ceil(floor) - 1)} - v})`, 409),
        ...unchanged,
      ], used),
      ...pyTest(`${T}: ${c.action} above the ceiling ${pyNum(ceiling)} is 409 and leaves ${f.name} unchanged`, ["client", "db"], [
        ...start,
        status(`call(client, "POST", ${url}, {${pyStr(c.input)}: ${pyNum(Math.floor(ceiling) + 1)} - v})`, 409),
        ...unchanged,
      ], used),
      ...pyTest(`${T}: ${c.action} with a non-integer ${c.input} is 400`, ["client"], [
        `row = make_${m}(client)`,
        status(`call(client, "POST", ${url}, {${pyStr(c.input)}: 1.5})`, 400),
      ], used),
    );
  }
  return out;
}

export function renderPytest(model: ApiModel): string {
  const used = new Set<string>();
  const byModule = [...model.resources].sort((a, b) => (moduleName(a) < moduleName(b) ? -1 : 1));
  const dates = model.resources.some((r) => dateFields(r).length > 0);
  const out: string[] = [
    HEADER,
    ``,
    `The app's contract tests: one per test of the TypeScript app's test/app.test.ts, its docstring that test's title.`,
    `Every test runs against one in-memory database, through FastAPI's TestClient, and starts on empty tables.`,
    `"""`,
    ``,
    ...(dates ? [`import datetime`] : []),
    `import typing`,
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
    `type Row = dict[str, typing.Any]`,
    ``,
    `#: Per resource, the input_<module>() calls since the test began: unique sample values come from it.`,
    `seq: dict[str, int] = {}`,
    `#: Per parent resource, the one row this test's children refer to (see shared_<module>()).`,
    `parents: dict[str, Row] = {}`,
    ``,
    ``,
    `class Reply(typing.NamedTuple):`,
    `    """An answer: its status and its JSON body (None when it has none)."""`,
    ``,
    `    status: int`,
    `    body: typing.Any`,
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
    `    """`,
    `    Every test starts on empty tables (children first, so no foreign key refuses the delete), so a unique field with`,
    `    few values (a boolean, a small integer range) never meets a row an earlier test left behind.`,
    `    """`,
    `    with db.transaction() as conn:`,
    ...[...model.resources].reverse().map((r) => `        conn.execute(sa.delete(${tableMod(r)}.${tableVar(r)}))`),
    `    seq.clear()`,
    `    parents.clear()`,
    ``,
    ``,
    `def next_call(name: str) -> int:`,
    `    """The number of this input_<module>() call for \`name\` since the test began, from 1."""`,
    `    n = seq.get(name, 0) + 1`,
    `    seq[name] = n`,
    `    return n`,
    ``,
    ``,
    `def call(client: TestClient, method: str, path: str, body: Row | None = None) -> Reply:`,
    `    """Sends \`body\` as JSON (when given) and reads the answer's JSON (when it has any)."""`,
    `    r = client.request(method, path) if body is None else client.request(method, path, json=body)`,
    `    return Reply(r.status_code, r.json() if r.content else None)`,
    ``,
    ``,
    `def post(client: TestClient, path: str, body: Row) -> Row:`,
    `    """POSTs a body that must be created: 201 with a string id."""`,
    `    r = call(client, "POST", path, body)`,
    `    assert r.status == 201, r.body`,
    `    row: Row = r.body`,
    `    assert isinstance(row["id"], str)`,
    `    return row`,
    ...model.resources.flatMap((r) => helpers(r, model)),
    ...fileTests(model, used),
    ...model.resources.flatMap((r) => [...resourceTests(r, used), ...refTests(r, model, used), ...counterTests(r, used)]),
  ];
  return `${out.join("\n")}\n`;
}
