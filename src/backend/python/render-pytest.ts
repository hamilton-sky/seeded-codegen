// Renders tests/test_app.py: pytest checks against the app through FastAPI's TestClient on an in-memory database.
// Each test is the counterpart of one test of the TypeScript app's test/app.test.ts (src/backend/render-tests.ts),
// its docstring that test's title word for word, so the CLI's gate proves the Python app keeps the same contract.
// With --ui it also renders tests/test_web.py, the counterpart of web-runtime/test/web-serve.test.ts (renderPytestWeb).
import { hasWorkspaces, type ApiModel, type ModelResource, type ModelField, type ModelTransition } from "../../model/api-model";
import type { Formula } from "../../http/business";
import { hookMaySet, presenceType } from "../../model/hook-sets";
import { hookAwarePy, hookHelpersPy } from "./hook-pytest";
import { DATA_EXCEPTION, givenRef, heldState, heldStates, pathTo, unworkable } from "../render-tests-rules";
import { columnName, moduleName, pyNum, pyStr, safe, tableVar, testName } from "./names";
import { kindOf, pyJson, REJECTION_FAMILIES, rejectionPy } from "../../model/field-kinds";
import { decimalOf, scaleOf } from "../../model/formats";
import { permissionCases } from "../../model/auth-cases";
import { actionRule, ruleFor } from "../render-rules";
import { compareRules } from "../../model/compare";
import { counterBounds, dateFields, datetimeFields, holdsTwo, type Literal, stepRange, violation } from "../../model/sampling";
import { HEADER } from "./render-pydantic";
import { hasListTests, listTests } from "./render-pytest-lists";
import { pyValue } from "./render-rules";
import { filesHelpersPy, filesImports, filesSetup, filesTestsPy } from "./render-pytest-files";
import { constraintTests, pyTest, scenarioNeeds } from "./render-pytest-rules";
import { pyWorkspaceHelpers, pyWorkspaceResourceTests, usesQuote } from "./render-pytest-workspace-cases";

type Counter = ModelResource["counters"][number];

/** A transition a test may take: no guard (its children are unknown) and no effect (custom code), as render-tests-rules.ts. */
const plain = (t: ModelTransition): boolean => t.guards.length === 0 && !t.effect;

const tableMod = (r: ModelResource): string => `${moduleName(r)}_table`;
const tableRef = (r: ModelResource): string => `${tableMod(r)}.${tableVar(r)}`;
const col = (r: ModelResource, field: string): string => `${tableRef(r)}.c[${pyStr(columnName(field))}]`;
/** A key of a body or row: the field's name, as the JSON carries it. */
const key = (field: string): string => `[${pyStr(field)}]`;

/** The Python expression of a field's sample value in `input_<module>()`: render-tests.ts's, from the field's kind. */
const sampleValue = (f: ModelField, r: ModelResource): string => kindOf(f).samplePy(f, r);

const status = (call: string, code: number): string => `assert ${call}.status == ${code}`;

/** render-tests.ts's rootTests: `GET /` is the JSON 404, or with `ui` the redirect to `/ui/` and an unknown path's 404. */
function rootTests(ui: boolean, used: Set<string>): string[] {
  if (!ui) {
    return pyTest("GET / is 404 with a JSON error", ["client"], [
      `r = client.get("/")`,
      `assert r.status_code == 404`,
      `assert isinstance(r.json().get("error"), str)`,
    ], used);
  }
  return [
    ...pyTest("GET / redirects to /ui/", ["client"], [
      `r = client.get("/", follow_redirects=False)`,
      `assert r.status_code == 302`,
      `assert r.headers["location"] == "/ui/"`,
    ], used),
    ...pyTest("an unknown path is 404 with a JSON error", ["client"], [
      `r = client.get("/no-such-route")`,
      `assert r.status_code == 404`,
      `assert isinstance(r.json().get("error"), str)`,
    ], used),
  ];
}

/** The file-level tests of render-tests.ts: the root, the body reader, the tables. */
function fileTests(model: ApiModel, used: Set<string>, ui: boolean): string[] {
  return [
    ...rootTests(ui, used),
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

/** The lines that make the body `b` of a `child` whose ref field `ref` names `value`: render-tests-rules.ts bodyWith. */
function pyBodyWith(model: ApiModel, child: ModelResource, ref: string, value: string): string[] {
  const f = child.allFields.find((x) => x.name === ref)!;
  const cm = moduleName(child);
  return givenRef(model, f) ? [`b = input_${cm}(client, {${pyStr(ref)}: ${value}})`] : [`b = input_${cm}(client)`, `b${key(ref)} = ${value}`];
}

/** render-tests.ts freshParent: make_<parent>() for a ref of a resource with a beforeCreate hook, or None for the shared one. */
function freshParent(model: ApiModel, r: ModelResource, f: ModelField): string | null {
  const p = model.resources.find((x) => x.name === f.isRef!.resource)!;
  if (!(r.hooks ?? []).includes("beforeCreate") || p === r || !p.allFields.filter((x) => x.unique).every((x) => holdsTwo(x, p))) return null;
  const h = heldState(model, f);
  return h ? `make_${moduleName(p)}_in(client, ${pyStr(h.state)})` : `make_${moduleName(p)}(client)`;
}

/** shared_<module>(client) for a ref field, with the state its whileParent needs when a new parent would refuse the child. */
function sharedCall(model: ApiModel, f: ModelResource["allFields"][number]): string {
  const h = heldState(model, f);
  return `shared_${moduleName(model.resources.find((p) => p.name === f.isRef!.resource)!)}(client${h ? `, ${pyStr(h.state)}` : ""})`;
}

/** input_<module>, make_<module> and, for a parent, shared_<module>: render-tests.ts's helpers. */
function helpers(r: ModelResource, model: ApiModel): string[] {
  const m = moduleName(r);
  const samples = r.allFields.filter((f) => !f.isRef).map((f) => ({ f, value: sampleValue(f, r) }));
  // Every sample may be a constant (an OrderLine of only a quantity): then `n` would be unused, which ruff refuses.
  const usesN = samples.some(({ value }) => /\bn\b/.test(value.replace(/"(?:[^"\\]|\\.)*"/g, '""')));
  const values = [
    ...samples.map(({ f, value }) => `${pyStr(f.name)}: ${value}`),
    ...r.allFields
      .filter((f) => f.isRef)
      .map((f) => `${pyStr(f.name)}: ${givenRef(model, f) ? `given[${pyStr(f.name)}] if ${pyStr(f.name)} in given else ` : ""}${freshParent(model, r, f) ?? sharedCall(model, f)}["id"]`),
  ];
  const given = r.allFields.some((f) => f.isRef && givenRef(model, f));
  const isParent = model.resources.some((c) => c.allFields.some((f) => f.isRef?.resource === r.name));
  const held = heldStates(model, r);
  const shared = held.size
    ? [
        ``,
        ``,
        `def make_${m}_in(client: TestClient, state: str) -> Row:`,
        `    """A ${r.name} moved into \`state\`: a child's whileParent refuses one in its initial ${r.sm!.initial}."""`,
        `    row = make_${m}(client)`,
        ...[...held].flatMap(([state, path]) => [
          `    if state == ${pyStr(state)}:`,
          ...(path
            ? path.map((t) => `        assert call(client, "POST", ${pyStr(`/${r.path}/`)} + row["id"] + ${pyStr(`/${t.name}`)}).status == 200, ${pyStr(`${t.name} on the way`)}`)
            : [
                `        with test_db[0].transaction() as conn:`,
                `            conn.execute(sa.update(${tableRef(r)}).where(${col(r, "id")} == row["id"]).values({${pyStr(columnName(r.sm!.field))}: ${pyStr(state)}}))`,
              ]),
        ]),
        `    return row`,
        ``,
        ``,
        `def shared_${m}(client: TestClient, state: str | None = None) -> Row:`,
        `    """The ${r.name} this test's children refer to, one per state they need: made once per test, so its unique fields never run out of values."""`,
        `    k = ${pyStr(r.name)} if state is None else ${pyStr(`${r.name}:`)} + state`,
        `    row = parents.get(k)`,
        `    if row is None:`,
        `        row = make_${m}(client) if state is None else make_${m}_in(client, state)`,
        `        parents[k] = row`,
        `    return row`,
      ]
    : isParent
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
    `def input_${m}(client: TestClient${given ? ", given: Row | None = None" : ""}) -> Row:`,
    `    """A valid ${r.name} body with values counted per test (see seq); ${r.allFields.some((f) => f.isRef && freshParent(model, r, f)) ? "new parents, since its beforeCreate hook may refuse a second row under the same ones" : "its parents are the test's shared ones"}${given ? ", or the ones in \`given\`" : ""}."""`,
    ...(given ? [`    given = given or {}`] : []),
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
  // The values each field's kind says are refused, as render-tests.ts has them.
  for (const family of REJECTION_FAMILIES)
    for (const f of r.allFields)
      for (const rej of kindOf(f).rejections(f).filter((x) => x.family === family))
        t(`${T}: ${rej.title}`, [
          `b = input_${m}(client)`,
          ...rej.values.flatMap((v) => [`b${key(f.name)} = ${rejectionPy(v)}`, status(`call(client, "POST", ${P}, b)`, 400)]),
        ]);
  // What a kind stores and answers where that is not what was sent, as render-tests.ts has them.
  // A field a hook may set (the spec's hookSets) is not asserted: the hook may replace what was sent (an end time worked out from the start).
  for (const f of r.allFields.filter((x) => !hookMaySet(r, x)))
    for (const n of kindOf(f).normalizations?.(f, r) ?? [])
      t(`${T}: ${n.title}`, [
        `b = input_${m}(client)`,
        `b${key(f.name)} = ${pyJson(n.send)}`,
        `row = post(client, ${P}, b)`,
        `assert row${key(f.name)} == ${pyJson(n.expect)}`,
        ...(ops.has("get") ? [`r = call(client, "GET", ${at("row")})`, `assert r.body${key(f.name)} == ${pyJson(n.expect)}`] : []),
      ]);
  // Rules between two fields, as render-tests.ts has them.
  for (const rule of compareRules(r)) {
    const v = violation(rule, r);
    if (!v) continue;
    const literal = (l: Literal): string => (typeof l === "string" ? pyStr(l) : typeof l === "number" ? pyNum(l) : `row${key(l.copy)}`);
    const expected = `{"error": ${pyStr(rule.message)}, "field": ${pyStr(rule.left.name)}}`;
    const rulePhrase = `${rule.left.name} ${rule.op} ${rule.right.name}`;
    t(`${T}: a body that breaks "${rulePhrase}" is 400`, [
      `b = input_${m}(client)`,
      `b${key(rule.left.name)} = ${literal(v.create[0])}`,
      `b${key(rule.right.name)} = ${literal(v.create[1])}`,
      `r = call(client, "POST", ${P}, b)`,
      `assert r.status == 400, r.body`,
      `assert r.body == ${expected}`,
    ]);
    if (ops.has("update") && v.patch)
      t(`${T}: a PATCH that crosses "${rulePhrase}" is 400`, [
        `row = make_${m}(client)`,
        `r = call(client, "PATCH", ${at("row")}, {${pyStr(v.patch.field)}: ${literal(v.patch.value)}})`,
        `assert r.status == 400, r.body`,
        `assert r.body == ${expected}`,
      ]);
  }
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
    const withParent = [`parent = ${sharedCall(model, f)}`, ...pyBodyWith(model, c, f.name, `parent["id"]`), `child = post(client, ${pyStr(`/${c.path}`)}, b)`];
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
          ...withParent.slice(0, -1),
          ...restrictToSame.map((x) => `b${key(x.name)} = ${heldState(model, x) ? `make_${pm}_in(client, ${pyStr(heldState(model, x)!.state)})` : `make_${pm}(client)`}["id"]`),
          withParent.at(-1)!,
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

/** A formula over the row `row` (a JSON dict) as a Python expression. */
function formulaPy(f: Formula, row: string): string {
  switch (f.kind) {
    case "num":
      return pyNum(f.value);
    case "field":
      return `${row}[${pyStr(f.name)}]`;
    case "neg":
      return `(-${formulaPy(f.arg, row)})`;
    case "op":
      return `(${formulaPy(f.left, row)} ${f.op} ${formulaPy(f.right, row)})`;
  }
}

/** A money formula over the row `row` as a Python expression in minor units (an amount's text times 10^scale). */
function formulaMoneyPy(f: Formula, row: string, moneyFields: Map<string, number>): string {
  switch (f.kind) {
    case "num":
      return pyNum(f.value);
    case "field":
      return moneyFields.has(f.name) ? `round(float(${row}[${pyStr(f.name)}]) * ${10 ** moneyFields.get(f.name)!})` : `${row}[${pyStr(f.name)}]`;
    case "neg":
      return `(-${formulaMoneyPy(f.arg, row, moneyFields)})`;
    case "op":
      return `(${formulaMoneyPy(f.left, row, moneyFields)} ${f.op} ${formulaMoneyPy(f.right, row, moneyFields)})`;
  }
}

/**
 * render-tests-rules.ts's rulesTests, for the rules the Python backend renders (render.ts PYTHON_FEATURES): server-set
 * fields, the state machine, whileParent, computed fields and aggregates. Each test sets up only what the spec alone
 * guarantees: a state reached through transitions with no guard and no effect, rows the test created.
 */
function rulesTests(r: ModelResource, model: ApiModel, used: Set<string>): string[] {
  const T = r.name;
  const m = moduleName(r);
  const path = `/${r.path}`;
  const P = pyStr(path);
  const at = (row: string): string => `${pyStr(`${path}/`)} + ${row}["id"]`;
  const out: string[] = [];
  const t = (title: string, body: string[], fixtures: string[] = ["client"]): void => void out.push(...pyTest(title, fixtures, body, used));
  const sm = r.sm;
  /** The stored state of `row` (a JSON dict), read straight from the database inside `conn`'s transaction. */
  const stateOf = (row: string): string => `conn.execute(sa.select(${col(r, sm!.field)}).where(${col(r, "id")} == ${row}["id"])).scalar_one_or_none()`;
  /** POST /<path>/<id>/<name> for the JSON dict `row`. */
  const route = (res: ModelResource, row: string, name: string): string => `${pyStr(`/${res.path}/`)} + ${row}["id"] + ${pyStr(`/${name}`)}`;
  /** The lines that move `row` along `steps`, each answering 200. */
  const walk = (res: ModelResource, row: string, steps: ModelTransition[]): string[] =>
    steps.map((s) => `assert call(client, "POST", ${route(res, row, s.name)}).status == 200, ${pyStr(`${s.name} on the way`)}`);

  // Server-set fields: a valid value sent on create is ignored.
  for (const f of r.serverFields.filter((x) => x.server === "state" || x.server === "readOnly")) {
    const start = f.server === "state" ? sm!.initial : f.default;
    let other: unknown;
    if (f.values) other = f.values.find((v) => v !== start);
    else if (f.type === "boolean") other = !start;
    else if (f.type === "string") other = `${String(start ?? "")}-sent`;
    else if (typeof start === "number" && (f.max === undefined || start + 1 <= f.max)) other = start + 1;
    if (other === undefined) continue;
    t(`${T}: ${f.name} is set by the server: ${/^[aeiou]/i.test(f.name) ? "an" : "a"} ${f.name} sent on create is ignored`, [
      `b = input_${m}(client)`,
      `b${key(f.name)} = ${pyValue(other)}`,
      `row = post(client, ${P}, b)`,
      ...(hookMaySet(r, f)
        ? [
            `# A hook of ${r.name} may set ${f.name}, so only that it is there and its type are asserted.`,
            `assert ${pyStr(f.name)} in row`,
            `assert ${start === undefined || start === null ? `row${key(f.name)} is None or ` : ""}isinstance(row${key(f.name)}, ${presenceType(f) === "number" ? "int | float" : presenceType(f) === "boolean" ? "bool" : "str"})`,
          ]
        : [start === undefined ? `assert row${key(f.name)} is None` : `assert row${key(f.name)} == ${pyValue(start)}`]),
    ]);
  }

  if (sm && r.operations.includes("get")) {
    for (const tr of sm.transitions) {
      const outsideState = sm.states.filter((s) => !tr.from.includes(s)).map((s) => ({ s, p: pathTo(r, s) })).find((x) => x.p !== null);
      if (outsideState)
        t(
          `${T}: ${tr.name} from ${outsideState.s} is 409 and leaves the row as it was`,
          [
            `row = make_${m}(client)`,
            ...walk(r, "row", outsideState.p!),
            `r = call(client, "POST", ${route(r, "row", tr.name)})`,
            `assert r.status == 409, r.body`,
            `assert isinstance(r.body.get("error"), str)`,
            `with db.transaction() as conn:`,
            `    assert ${stateOf("row")} == ${pyStr(outsideState.s)}`,
          ],
          ["client", "db"],
        );
      const inside = tr.from.map((s) => ({ s, p: pathTo(r, s) })).find((x) => x.p !== null);
      if (inside && plain(tr))
        t(`${T}: ${tr.name} moves ${inside.s} to ${tr.to}`, [
          `row = make_${m}(client)`,
          ...walk(r, "row", inside.p!),
          `r = call(client, "POST", ${route(r, "row", tr.name)})`,
          `assert r.status == 200, r.body`,
          `assert r.body${key(sm.field)} == ${pyStr(tr.to)}`,
          `assert r.body["id"] == row["id"]`,
        ]);
      // A guard needing at least one child, on a row that has none.
      const needsChild = tr.guards.find((g) => (g.min ?? 0) >= 1);
      if (inside && needsChild)
        t(
          `${T}: ${tr.name} with no ${needsChild.child} is 409`,
          [
            `row = make_${m}(client)`,
            ...walk(r, "row", inside.p!),
            `r = call(client, "POST", ${route(r, "row", tr.name)})`,
            `assert r.status == 409, r.body`,
            `with db.transaction() as conn:`,
            `    assert ${stateOf("row")} == ${pyStr(inside.s)}`,
          ],
          ["client", "db"],
        );
      t(`${T}: ${tr.name} on an unknown id is 404`, [status(`call(client, "POST", ${pyStr(`${path}/missing/${tr.name}`)})`, 404)]);
    }
    if (sm.editable && r.operations.includes("update")) {
      const moves = new Set(sm.transitions.filter((x) => x.from.includes(sm.initial)).map((x) => x.to));
      const refused = sm.states.find((s) => s !== sm.initial && !moves.has(s));
      if (refused !== undefined)
        t(
          `${T}: PATCH moving ${sm.field} from ${sm.initial} to ${refused} is 409, and nothing changes`,
          [
            `row = make_${m}(client)`,
            `r = call(client, "PATCH", ${at("row")}, {${pyStr(sm.field)}: ${pyStr(refused)}})`,
            `assert r.status == 409, r.body`,
            `with db.transaction() as conn:`,
            `    assert ${stateOf("row")} == ${pyStr(sm.initial)}`,
          ],
          ["client", "db"],
        );
      const allowed = sm.transitions.find((x) => x.from.includes(sm.initial) && plain(x) && x.to !== sm.initial);
      if (allowed)
        t(`${T}: PATCH may move ${sm.field} along ${allowed.name}, or send the ${sm.field} it has`, [
          `row = make_${m}(client)`,
          status(`call(client, "PATCH", ${at("row")}, {${pyStr(sm.field)}: ${pyStr(sm.initial)}})`, 200),
          `r = call(client, "PATCH", ${at("row")}, {${pyStr(sm.field)}: ${pyStr(allowed.to)}})`,
          `assert r.status == 200, r.body`,
          `assert r.body${key(sm.field)} == ${pyStr(allowed.to)}`,
        ]);
    }
  }

  // whileParent: a parent moved out of the allowed states refuses new children.
  for (const f of r.allFields.filter((x) => x.isRef?.whileParent)) {
    const ref = f.isRef!;
    const wp = ref.whileParent!;
    if (!(wp.operations ?? ["create"]).includes("create")) continue;
    const parent = model.resources.find((p) => p.name === ref.resource)!;
    const outsideStates = parent.sm!.states.filter((s) => !wp.states.includes(s));
    if (!outsideStates.length) continue;
    // A plain path through the API when there is one; else the state is set in the database (a guard or an effect
    // stands in the way, and this test is about the child's rule, not the parent's).
    const blocked = outsideStates.map((s) => ({ s, p: pathTo(parent, s) })).find((x) => x.p !== null) ?? { s: outsideStates[0]!, p: null };
    t(
      `${T}: adding one to a ${parent.name} that is ${blocked.s} is 409, and nothing is stored`,
      [
        `parent = make_${moduleName(parent)}(client)`,
        ...(blocked.p
          ? walk(parent, "parent", blocked.p)
          : [
              `with db.transaction() as conn:`,
              `    conn.execute(sa.update(${tableRef(parent)}).where(${col(parent, "id")} == parent["id"]).values({${pyStr(columnName(parent.sm!.field))}: ${pyStr(blocked.s)}}))`,
            ]),
        ...pyBodyWith(model, r, f.name, `parent["id"]`),
        `with db.transaction() as conn:`,
        `    before = len(conn.execute(sa.select(${tableRef(r)})).all())`,
        `r = call(client, "POST", ${P}, b)`,
        `assert r.status == 409, r.body`,
        `with db.transaction() as conn:`,
        `    assert len(conn.execute(sa.select(${tableRef(r)})).all()) == before`,
      ],
      ["client", "db"],
    );
  }

  // Computed fields: the stored value is the formula over the row.
  for (const c of r.serverFields.filter((x) => x.formula)) {
    if (c.type === "money") {
      const scale = scaleOf(c.currency ?? "EUR");
      const amounts = new Map(r.allFields.filter((x) => x.type === "money").map((x) => [x.name, scaleOf(x.currency ?? "EUR")]));
      t(`${T}: ${c.name} is worked out from the row`, [
        `row = make_${m}(client)`,
        `want = ${formulaMoneyPy(c.formula!, "row", amounts)}`,
        `assert row${key(c.name)} == f"{want / ${10 ** scale}:.${scale}f}", (row${key(c.name)}, want)`,
      ]);
      continue;
    }
    t(`${T}: ${c.name} is worked out from the row`, [
      `row = make_${m}(client)`,
      `want = ${formulaPy(c.formula!, "row")}`,
      `assert isinstance(row${key(c.name)}, int | float), row`,
      `assert abs(row${key(c.name)} - want) < 1e-9, (row${key(c.name)}, want)`,
    ]);
    // Values the database cannot work the field out from (a division by zero, a value outside its type): 400.
    const bad = unworkable(r, c);
    if (bad)
      t(`${T}: a POST whose ${c.name} cannot be worked out is 400`, [
        `b = input_${m}(client)`,
        ...Object.entries(bad).map(([k, v]) => `b${key(k)} = ${pyNum(v)}`),
        `r = call(client, "POST", ${P}, b)`,
        `assert r.status == 400, r.body`,
        `assert r.body == {"error": ${pyStr(DATA_EXCEPTION)}}`,
      ]);
  }

  // Aggregates: a row with no children has count and sum 0, min, max and avg null.
  const empty = (a: ModelResource["aggs"][number], v: string): string => (a.op === "count" || a.op === "sum" ? `assert ${v}${key(a.name)} == ${a.currency !== undefined ? pyStr(decimalOf(0, scaleOf(a.currency))) : "0"}` : `assert ${v}${key(a.name)} is None`);
  if (r.aggs.length && r.operations.includes("get"))
    t(`${T}: with no children, ${r.aggs.map((a) => a.name).join(", ")} ${r.aggs.length > 1 ? "are" : "is"} empty`, [
      `row = make_${m}(client)`,
      ...r.aggs.map((a) => empty(a, "row")),
      `r = call(client, "GET", ${at("row")})`,
      ...r.aggs.map((a) => empty(a, "r.body")),
    ]);
  // Aggregates over every child: one child with the sample values counts.
  for (const a of r.aggs.filter((x) => x.op === "count" && !x.where)) {
    const child = model.resources.find((x) => x.name === a.child)!;
    if (!r.operations.includes("get")) continue;
    t(`${T}: ${a.name} counts its ${child.path}`, [
      `parent = ${heldState(model, child.allFields.find((x) => x.name === a.ref)!) ? `make_${m}_in(client, ${pyStr(heldState(model, child.allFields.find((x) => x.name === a.ref)!)!.state)})` : `make_${m}(client)`}`,
      ...pyBodyWith(model, child, a.ref, `parent["id"]`),
      `post(client, ${pyStr(`/${child.path}`)}, b)`,
      `r = call(client, "GET", ${at("parent")})`,
      `assert r.body${key(a.name)} == 1`,
    ]);
  }

  // Ownership and permissions: the cases src/model/auth-cases.ts decides, written for this backend.
  const stranger = `{"x-user-id": "u2"}`;
  for (const c of permissionCases(r, model)) {
    switch (c.id) {
      case "createNoUser":
        t(c.title, [`r = call_as(client, {}, "POST", ${P}, input_${m}(client))`, `assert r.status == 401, r.body`]);
        break;
      case "ownerIsCaller":
        t(c.title, [`b = input_${m}(client)`, `b${key(r.owner!)} = "someone-else"`, `row = post(client, ${P}, b)`, `assert row${key(r.owner!)} == "u1"`]);
        break;
      case "strangerCannotSee":
        t(c.title, [
          `row = make_${m}(client)`,
          `assert call_as(client, ${stranger}, "GET", ${at("row")}).status == 404`,
          ...(c.scopedList
            ? [
                `listed = call_as(client, ${stranger}, "GET", ${P})`,
                `assert listed.status == 200`,
                `items = listed.body if isinstance(listed.body, list) else listed.body["items"]`,
                `assert not any(x["id"] == row["id"] for x in items)`,
              ]
            : []),
        ]);
        break;
      case "strangerCannotDelete":
        t(c.title, [`row = make_${m}(client)`, `assert call_as(client, ${stranger}, "DELETE", ${at("row")}).status == 403`]);
        break;
      case "listNoUser":
        t(c.title, [`assert call_as(client, {}, "GET", ${P}).status == 401`]);
        break;
    }
  }

  // Webhooks: a created row's event is delivered, signed; a failed attempt waits before the next.
  const listening = model.webhooks.filter((w) => w.events.includes(`${T}.created`));
  if (listening.length) {
    const env = model.webhooks.map((w) => `${pyStr(w.urlEnv)}: hook.url`).join(", ");
    t(
      `${T}: ${T}.created reaches ${listening.map((w) => w.name).join(", ")}, signed with WEBHOOK_SECRET; a failed attempt is retried later`,
      [
        `hook = receiver()`,
        `try:`,
        `    row = make_${m}(client)`,
        `    env = {${env}, "WEBHOOK_SECRET": "s3cret"}`,
        `    assert deliver_webhooks(db, env=env).failed == 0`,
        `    sent = [x for x in hook.got if json.loads(x.body)["event"] == ${pyStr(`${T}.created`)} and json.loads(x.body)["row"]["id"] == row["id"]]`,
        `    assert len(sent) == ${listening.length}`,
        `    assert sent[0].headers["x-webhook-signature"] == "sha256=" + hmac.new(b"s3cret", sent[0].body.encode(), hashlib.sha256).hexdigest()`,
        `    assert deliver_webhooks(db, env=env) == (0, 0), "a delivered event is not sent again"`,
        `    make_${m}(client)`,
        `    assert deliver_webhooks(db, env={}).failed >= 1, "no URL set counts a failed attempt"`,
        `    assert deliver_webhooks(db, env=env).delivered == 0, "and waits before the next"`,
        `    later = datetime.datetime.now(datetime.UTC) + datetime.timedelta(seconds=60)`,
        `    assert deliver_webhooks(db, env=env, now=later).delivered >= 1`,
        `finally:`,
        `    hook.close()`,
      ],
      ["client", "db"],
    );
  }
  return out;
}

/** The tests of the scheduled transition jobs: with nothing due, a run moves nothing. */
function jobTests(model: ApiModel, used: Set<string>): string[] {
  return model.jobs
    .filter((j) => j.transition)
    .flatMap((j) =>
      pyTest(`job ${j.name}: with no row due, a run moves nothing`, ["db"], [`job = next(x for x in JOBS if x.name == ${pyStr(j.name)})`, `assert job.run(db) == 0`], used),
    );
}

/** A local webhook receiver: every POST it got, with its headers and body. */
const RECEIVER = [
  `class Got(typing.NamedTuple):`,
  `    """One POST the receiver got."""`,
  ``,
  `    headers: dict[str, str]`,
  `    body: str`,
  ``,
  ``,
  `class Receiver:`,
  `    """A local webhook receiver: its URL, and every POST it got."""`,
  ``,
  `    def __init__(self) -> None:`,
  `        got: list[Got] = []`,
  ``,
  `        class Handler(BaseHTTPRequestHandler):`,
  `            def do_POST(self) -> None:`,
  `                body = self.rfile.read(int(self.headers.get("content-length") or 0)).decode("utf-8")`,
  `                got.append(Got({k.lower(): v for k, v in self.headers.items()}, body))`,
  `                self.send_response(204)`,
  `                self.end_headers()`,
  ``,
  `            def log_message(self, format: str, *args: typing.Any) -> None:`,
  `                """Silent."""`,
  ``,
  `        self.got = got`,
  `        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)`,
  `        self.server.daemon_threads = True`,
  `        self.url = f"http://127.0.0.1:{self.server.server_address[1]}/hook"`,
  `        threading.Thread(target=self.server.serve_forever, daemon=True).start()`,
  ``,
  `    def close(self) -> None:`,
  `        """Stops the receiver."""`,
  `        self.server.shutdown()`,
  `        self.server.server_close()`,
  ``,
  ``,
  `def receiver() -> Receiver:`,
  `    """Starts a webhook receiver."""`,
  `    return Receiver()`,
];

/** The rule tables the tests' user_for() reads: per resource path, the rule of each operation (from the spec's permissions). */
function rulesTable(model: ApiModel): Record<string, Record<string, string[]>> {
  const rules: Record<string, Record<string, string[]>> = {};
  for (const r of model.resources) {
    const ops: Record<string, string[]> = {};
    for (const op of ["create", "read", "update", "delete"] as const) {
      const rule = ruleFor(r, op);
      if (rule) ops[op] = [...rule];
    }
    for (const name of [...(r.sm?.transitions ?? []).map((x) => x.name), ...(r.actions ?? []).map((x) => x.name), ...r.counters.map((x) => x.action)]) {
      const rule = actionRule(r, name);
      if (rule) ops[`action:${name}`] = [...rule];
    }
    rules[r.path] = ops;
  }
  return rules;
}

/** The helpers that call as a user: call_as(), user_for() and call(), which acts as the test's user for the operation. */
function callHelpers(model: ApiModel): string[] {
  const login = model.auth?.providers !== undefined;
  const auth = model.auth;
  if (!auth)
    return [
      `def call(client: TestClient, method: str, path: str, body: Row | None = None) -> Reply:`,
      `    """Sends \`body\` as JSON (when given) and reads the answer's JSON (when it has any)."""`,
      `    r = client.request(method, path) if body is None else client.request(method, path, json=body)`,
      `    return Reply(r.status_code, r.json() if r.content else None)`,
    ];
  return [
    `#: Per resource path, the rule of each operation (from the spec's permissions).`,
    `RULES: dict[str, dict[str, list[str]]] = ${JSON.stringify(rulesTable(model))}`,
    `ROLES: list[str] = ${JSON.stringify(auth.roles)}`,
    ``,
    ``,
    `def user_for(method: str, path: str) -> dict[str, str]:`,
    `    """The test's user for a request: "u1", with the first role the operation's rule names (none when it names none)."""`,
    `    parts = [p for p in path.split("?")[0].split("/") if p]`,
    `    rules = RULES.get(parts[0] if parts else "", {})`,
    `    action = parts[2] if len(parts) > 2 else None`,
    `    if method == "POST":`,
    `        op = "create" if len(parts) < 2 else f"action:{action}"`,
    `    else:`,
    `        op = "read" if method == "GET" else "delete" if method == "DELETE" else "update"`,
    `    role = next((w for w in rules.get(op, []) if w in ROLES), None)`,
    `    return {"x-user-id": "u1"} if role is None else {"x-user-id": "u1", "x-user-role": role}`,
    ``,
    ``,
    `def call(client: TestClient, method: str, path: str, body: Row | None = None) -> Reply:`,
    `    """Calls as the test's user for that operation (see user_for)."""`,
    `    return call_as(client, user_for(method, path), method, path, body)`,
    ``,
    ``,
    ...(login
      ? [
          `def headers_of(client: TestClient, user: dict[str, str]) -> dict[str, str]:`,
          `    """The headers that identify \`user\`: signed in through test sign-in, the session cookie is what identifies them ({} for nobody)."""`,
          `    client.cookies.clear()`,
          `    if "x-user-id" not in user:`,
          `        return {}`,
          `    payload: dict[str, str] = {"id": user["x-user-id"], "role": user.get("x-user-role", "")}`,
          `    if "x-workspace" in user:`,
          `        payload["workspace"] = user["x-workspace"]`,
          `    signed_in = client.post("/api/auth/test/sign-in", json=payload)`,
          `    assert signed_in.status_code == 200, signed_in.text`,
          `    cookie = "; ".join(c.split(";")[0] for c in signed_in.headers.get_list("set-cookie"))`,
          `    client.cookies.clear()`,
          `    return {"cookie": cookie}`,
          ``,
          ``,
          `def call_as(client: TestClient, user: dict[str, str], method: str, path: str, body: Row | None = None) -> Reply:`,
          `    """Calls as the user the headers name ({} for nobody): signed in through test sign-in, the session cookie is what identifies them."""`,
          `    headers = headers_of(client, user)`,
          `    r = client.request(method, path, headers=headers) if body is None else client.request(method, path, headers=headers, json=body)`,
          `    return Reply(r.status_code, r.json() if r.content else None)`,
        ]
      : [
          `def call_as(client: TestClient, user: dict[str, str], method: str, path: str, body: Row | None = None) -> Reply:`,
          `    """Calls with exactly these user headers ({} for nobody)."""`,
          `    r = client.request(method, path, headers=user) if body is None else client.request(method, path, headers=user, json=body)`,
          `    return Reply(r.status_code, r.json() if r.content else None)`,
        ]),
  ];
}

/** With `ui` (the CLI's `--ui`), the root test checks the redirect to `/ui/`, as renderTests(model, { ui: true }); every other test is the same. */
export function renderPytest(model: ApiModel, options: { ui?: boolean } = {}): string {
  const used = new Set<string>();
  const fileHead = fileTests(model, used, options.ui === true);
  const resourceLines = hookAwarePy(model.resources.flatMap((r) => [...resourceTests(r, used), ...refTests(r, model, used), ...counterTests(r, used), ...rulesTests(r, model, used), ...listTests(r, model, used, pyTest), ...constraintTests(r, model, used)]), model);
  // The attachment and CSV tests make the same rows, so a before-hook may refuse them the same way.
  const fileLines = hookAwarePy(filesTestsPy(model, used, pyTest), model);
  const tolerant = [...resourceLines.tolerant, ...fileLines.tolerant];
  const hooked = tolerant.length > 0;
  const byModule = [...model.resources].sort((a, b) => (moduleName(a) < moduleName(b) ? -1 : 1));
  const dates = model.resources.some((r) => dateFields(r).length > 0 || datetimeFields(r).length > 0);
  const needs = scenarioNeeds(model);
  const webhooks = model.webhooks.length > 0;
  // The receiver and what it takes (hashlib, hmac, json, threading, http.server) only for a resource whose created event is heard.
  const receives = model.resources.some((r) => model.webhooks.some((w) => w.events.includes(`${r.name}.created`)));
  const plainTables = [...(model.audit ? ["metadata"] : []), ...(model.resources.some((r) => r.number !== undefined) ? ["number_sequences"] : [])];
  const setsInDb = model.resources.some((r) => [...heldStates(model, r).values()].some((p) => p === null));
  const out: string[] = [
    HEADER,
    ``,
    `The app's contract tests: one per test of the TypeScript app's test/app.test.ts, its docstring that test's title.`,
    `Every test runs against one in-memory database, through FastAPI's TestClient, and starts on empty tables.`,
    `"""`,
    ``,
    ...[...new Set([...(needs.threads ? ["concurrent.futures"] : []), ...(dates || receives ? ["datetime"] : []), ...(receives ? ["hashlib", "hmac", "json"] : []), ...(hooked ? ["os"] : []), ...(needs.re ? ["re"] : []), ...(receives ? ["threading"] : []), ...filesImports(model)])].sort().map((m) => `import ${m}`),
    `import typing`,
    `from collections.abc import Iterator`,
    ...(receives ? [`from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer`] : []),
    ...(hasListTests(model) || usesQuote(model) ? [`from urllib.parse import ${[...(usesQuote(model) ? ["quote"] : []), ...(hasListTests(model) ? ["urlencode"] : [])].join(", ")}`] : []),
    ``,
    `import pytest`,
    `import sqlalchemy as sa`,
    `from fastapi.testclient import TestClient`,
    ``,
    `from server.app import create_app`,
    `from server.db import Database, open_db`,
    ...(receives ? [`from server.events import deliver_webhooks`] : []),
    ...(model.jobs.some((j) => j.transition) ? [`from server.jobs import JOBS`] : []),
    ...[
      ...byModule.map((r) => [moduleName(r), `from server.tables import ${moduleName(r)} as ${tableMod(r)}`] as const),
      // The modules imported as themselves are one statement (isort's rule), put where its first name sorts.
      ...(plainTables.length ? [[plainTables[0]!, `from server.tables import ${plainTables.join(", ")}`] as const] : []),
    ]
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([, line]) => line),
    ...(model.audit ? [`from server.tables.audit import audit_log`] : []),
    ...(webhooks ? [`from server.tables.webhook_outbox import outbox`] : []),
    ...(hasWorkspaces(model) ? [`from server.tables.workspaces import active_workspace, membership, workspace`] : []),
    ...filesSetup(model),
    ...(model.auth?.providers ? [`from tests.support.env import app_env`] : []),
    ``,
    `type Row = dict[str, typing.Any]`,
    ``,
    `#: Per resource, the input_<module>() calls since the test began: unique sample values come from it.`,
    `seq: dict[str, int] = {}`,
    `#: Per parent resource, the one row this test's children refer to (see shared_<module>()).`,
    `parents: dict[str, Row] = {}`,
    ...(setsInDb
      ? [`#: The test database, for make_<module>_in() when no transition without a guard or an effect reaches the state.`, `test_db: list[Database] = []`]
      : []),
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
    ...(setsInDb ? [`    test_db.append(database)`] : []),
    `    yield database`,
    `    database.close()`,
    ``,
    ``,
    `@pytest.fixture(scope="module")`,
    `def client(db: Database) -> Iterator[TestClient]:`,
    `    """The app on that database; an unexpected error is its 500 answer, as for a real caller."""`,
    `    with TestClient(create_app(db${model.auth?.providers ? ", app_env()" : ""}), raise_server_exceptions=False) as test_client:`,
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
    ...(model.audit
      ? [
          `        # The audit log is append-only: its triggers go while the tables are emptied, and come back.`,
          `        conn.exec_driver_sql("DROP TRIGGER IF EXISTS codegen_audit_log_no_update")`,
          `        conn.exec_driver_sql("DROP TRIGGER IF EXISTS codegen_audit_log_no_delete")`,
          `        conn.execute(sa.delete(audit_log))`,
          `        for statement in metadata.info["after_migrate"]:`,
          `            conn.exec_driver_sql(statement)`,
        ]
      : []),
    ...(webhooks ? [`        conn.execute(sa.delete(outbox))`] : []),
    ...model.resources.flatMap((r) => r.joins.map((j) => `        conn.execute(sa.delete(${tableMod(r)}.${safe(j.table)}))`)),
    ...[...model.resources].reverse().map((r) => `        conn.execute(sa.delete(${tableMod(r)}.${tableVar(r)}))`),
    ...(model.resources.some((r) => r.number !== undefined) ? [`        conn.execute(sa.delete(number_sequences.number_sequences))`] : []),
    ...(hasWorkspaces(model) ? [`        conn.execute(sa.delete(active_workspace))`, `        conn.execute(sa.delete(membership))`, `        conn.execute(sa.delete(workspace))`] : []),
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
    ...callHelpers(model),
    ``,
    ``,
    ...(receives ? [...RECEIVER, ``, ``] : []),
    `def post(client: TestClient, path: str, body: Row) -> Row:`,
    `    """POSTs a body that must be created: 201 with a string id."""`,
    `    r = call(client, "POST", path, body)`,
    hooked ? `    accepted(r, 201)` : `    assert r.status == 201, r.body`,
    `    row: Row = r.body`,
    `    assert isinstance(row["id"], str)`,
    `    return row`,
    ...(hooked ? hookHelpersPy(tolerant) : []),
    ...model.resources.flatMap((r) => helpers(r, model)),
    ...filesHelpersPy(model),
    ...pyWorkspaceHelpers(model),
    ...fileHead,
    ...resourceLines.lines,
    ...fileLines.lines,
    ...pyWorkspaceResourceTests(model, used),
    ...jobTests(model, used),
  ];
  return `${out.join("\n")}\n`;
}

/** One test of tests/test_web.py: it takes the `port` the app is served on; the title is its docstring. */
function webTest(title: string, body: string[], used: Set<string>): string[] {
  return [``, ``, `def ${testName(title, used)}(port: int) -> None:`, `    ${pyStr(title)}`, ...body.map((l) => `    ${l}`)];
}

/** The paths web-serve.test.ts sends to try to leave dist/web, as written there. */
const LEAVING = ["/ui/..%2fpackage.json", "/ui/%2e%2e/package.json", "/ui/../package.json", "/ui/assets/..%2f..%2f..%2fpackage.json", "/ui/%2e%2e%2fpackage.json"];

/**
 * tests/test_web.py, only in a `--ui` app: the counterpart of web-runtime/test/web-serve.test.ts, one test per test
 * there, its docstring that test's title. The app is served by uvicorn on a loopback port, as `npm start` serves it,
 * and every path goes out exactly as written through http.client: a URL library would normalise `..` away.
 */
export function renderPytestWeb(model?: ApiModel): string {
  const login = model?.auth?.providers !== undefined;
  const used = new Set<string>();
  const t = (title: string, body: string[]): string[] => webTest(title, body, used);
  const out: string[] = [
    HEADER,
    ``,
    `The UI on the app's port, the counterpart of the TypeScript app's test/web-serve.test.ts: one test per test there, its`,
    `docstring that test's title. /ui/ serves the built dist/web (vite build runs before pytest in the CLI gate), client`,
    `routes get index.html, a missing asset or a path that tries to leave dist/web is the JSON 404. The app runs under`,
    `uvicorn on a loopback port, as npm start runs it, and each path is sent exactly as written.`,
    `"""`,
    ``,
    `import http.client`,
    `import json`,
    `import socket`,
    `import threading`,
    `import time`,
    `import typing`,
    `from collections.abc import Iterator`,
    `from pathlib import Path`,
    ``,
    `import pytest`,
    `import uvicorn`,
    ``,
    `from server.app import create_app`,
    `from server.db import open_db`,
    ...(login ? [`from tests.support.env import app_env`] : []),
    ``,
    `APP_DIR = Path(__file__).resolve().parent.parent`,
    `WEB_DIR = APP_DIR / "dist" / "web"`,
    `PACKAGE_JSON = (APP_DIR / "package.json").read_text(encoding="utf-8")`,
    ``,
    ``,
    `class Answer(typing.NamedTuple):`,
    `    """An answer: its status, content type, location header and body text."""`,
    ``,
    `    status: int`,
    `    type: str`,
    `    location: str | None`,
    `    text: str`,
    ``,
    ``,
    `@pytest.fixture(scope="module")`,
    `def port() -> Iterator[int]:`,
    `    """The app on an in-memory database, served by uvicorn on a free loopback port for the whole file."""`,
    `    db = open_db(None)`,
    `    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)`,
    `    sock.bind(("127.0.0.1", 0))`,
    `    server = uvicorn.Server(uvicorn.Config(create_app(db${login ? ", app_env()" : ""}), log_level="warning"))`,
    `    thread = threading.Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)`,
    `    thread.start()`,
    `    deadline = time.monotonic() + 30`,
    `    while not server.started:`,
    `        if not thread.is_alive() or time.monotonic() > deadline:`,
    `            raise RuntimeError("the app did not start serving")`,
    `        time.sleep(0.01)`,
    `    yield int(sock.getsockname()[1])`,
    `    server.should_exit = True`,
    `    thread.join(timeout=30)`,
    `    sock.close()`,
    `    db.close()`,
    ``,
    ``,
    `def request(port: int, method: str, path: str) -> Answer:`,
    `    """One request with \`path\` sent exactly as written: no normalising of \`%2e%2e\` or \`..\`."""`,
    `    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=30)`,
    `    try:`,
    `        conn.request(method, path)`,
    `        r = conn.getresponse()`,
    `        return Answer(r.status, r.getheader("content-type") or "", r.getheader("location"), r.read().decode("utf-8"))`,
    `    finally:`,
    `        conn.close()`,
    ``,
    ``,
    `def get(port: int, path: str) -> Answer:`,
    `    """A GET of \`path\`, as written."""`,
    `    return request(port, "GET", path)`,
    ``,
    ``,
    `def assert_json_404(r: Answer, what: str) -> None:`,
    `    """The app's JSON 404: status 404, a JSON body with a string error."""`,
    `    assert r.status == 404, f"{what}: {r.status} {r.text[:200]}"`,
    `    assert "application/json" in r.type, what`,
    `    assert isinstance(json.loads(r.text).get("error"), str), what`,
    ...t("GET / redirects to /ui/", [
      `r = get(port, "/")`,
      `assert r.status == 302`,
      `assert r.location == "/ui/"`,
    ]),
    ...t("GET /ui/ is the built index.html", [
      `r = get(port, "/ui/")`,
      `assert r.status == 200`,
      `assert "text/html" in r.type`,
      `assert r.text == (WEB_DIR / "index.html").read_text(encoding="utf-8")`,
    ]),
    ...t("a client route answers the same index.html", [
      `index = get(port, "/ui/").text`,
      `for path in ["/ui/things", "/ui/things/new", "/ui/things/some-id", "/ui/things/some-id/edit"]:`,
      `    r = get(port, path)`,
      `    assert r.status == 200, path`,
      `    assert "text/html" in r.type, path`,
      `    assert r.text == index, path`,
    ]),
    ...t("a built asset is served as is", [
      `assets = sorted(p.name for p in (WEB_DIR / "assets").iterdir())`,
      `js = next((a for a in assets if a.endswith(".js")), None)`,
      `assert js is not None, f"dist/web/assets holds a .js file: {', '.join(assets)}"`,
      `r = get(port, f"/ui/assets/{js}")`,
      `assert r.status == 200`,
      `assert r.text == (WEB_DIR / "assets" / js).read_text(encoding="utf-8")`,
    ]),
    ...t("a missing asset is the JSON 404", [
      `assert_json_404(get(port, "/ui/assets/nope.js"), "/ui/assets/nope.js")`,
    ]),
    ...t("a path that tries to leave dist/web never returns a file outside it", [
      `for path in [`,
      ...LEAVING.map((path) => `    ${pyStr(path)},`),
      `]:`,
      `    r = get(port, path)`,
      `    assert r.text != PACKAGE_JSON, path`,
      `    assert '"dependencies"' not in r.text, f"{path}: {r.status} {r.text[:200]}"`,
      `    assert r.status != 200, path`,
    ]),
    ...t("a POST under /ui/ is not answered with the page", [
      `assert_json_404(request(port, "POST", "/ui/things"), "POST /ui/things")`,
    ]),
    ...t("an API route still answers JSON beside the UI", [
      `assert_json_404(get(port, "/no-such-route"), "/no-such-route")`,
    ]),
  ];
  return `${out.join("\n")}\n`;
}
