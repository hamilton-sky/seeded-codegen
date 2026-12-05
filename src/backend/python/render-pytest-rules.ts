// The pytest tests of the Phase 2 business rules (unique together, no overlap, record numbers, archive, capacity,
// monotonic): src/model/rule-scenarios.ts says what each test does, this file writes it as Python. The TypeScript app's
// tests are written from the same scenarios (src/backend/render-tests-constraints.ts), so both have the same titles.
import type { ApiModel, ModelResource } from "../../model/api-model";
import { ruleScenarios, type Expect, type Scenario, type Step, type V } from "../../model/rule-scenarios";
import { givenRef } from "../render-tests-rules";
import { columnName, moduleName, pyStr, tableVar, testName } from "./names";
import { pyValue } from "./render-rules";

/** One test: `def test_<title>(<fixtures>) -> None:` with the title as its docstring. */
export function pyTest(title: string, fixtures: string[], body: string[], used: Set<string>): string[] {
  const params = fixtures.map((f) => `${f}: ${f === "db" ? "Database" : "TestClient"}`).join(", ");
  return [``, ``, `def ${testName(title, used)}(${params}) -> None:`, `    ${pyStr(title)}`, ...body.map((l) => `    ${l}`)];
}

const tableRef = (r: ModelResource): string => `${moduleName(r)}_table.${tableVar(r)}`;

/** Whether any scenario of the model needs `re`, threads or the database fixture. */
export const scenarioNeeds = (model: ApiModel): { re: boolean; threads: boolean; db: boolean } => {
  const steps = model.resources.flatMap((r) => ruleScenarios(r, model).flatMap((s) => s.steps));
  return {
    re: steps.some((s) => (s.kind === "field" && typeof s.is === "object" && "matches" in s.is) || s.kind === "consecutive"),
    threads: steps.some((s) => s.kind === "race"),
    db: steps.some((s) => s.kind === "dbset"),
  };
};

const value = (v: V): string => ("lit" in v ? (v.lit === null ? "None" : pyValue(v.lit)) : v.upper ? `str(rows[${pyStr(v.of)}][${pyStr(v.field)}]).upper()` : `rows[${pyStr(v.of)}][${pyStr(v.field)}]`);

function expects(e: Expect): string[] {
  return [
    `assert r.status == ${e.status}, r.body`,
    ...(e.message !== undefined ? [`assert r.body["error"] == ${pyStr(e.message)}`] : []),
    ...(e.field !== undefined ? [`assert r.body.get("field") == ${pyStr(e.field)}`] : []),
  ];
}

/** The lines that build the body `out` of a create: input_<module>() with the step's values over it. */
function body(model: ApiModel, name: string, set: Record<string, V>, out: string): string[] {
  const res = model.resources.find((x) => x.name === name)!;
  const given = Object.entries(set).filter(([k]) => res.allFields.some((f) => f.name === k && f.isRef && givenRef(model, f)));
  const rest = Object.entries(set).filter(([k]) => !given.some(([g]) => g === k));
  return [
    `${out} = input_${moduleName(res)}(client${given.length ? `, {${given.map(([k, v]) => `${pyStr(k)}: ${value(v)}`).join(", ")}}` : ""})`,
    ...rest.map(([k, v]) => `${out}[${pyStr(k)}] = ${value(v)}`),
  ];
}

export function step(model: ApiModel, s: Step): string[] {
  const res = (name: string): ModelResource => model.resources.find((x) => x.name === name)!;
  const at = (name: string, row: string): string => `${pyStr(`/${res(name).path}/`)} + rows[${pyStr(row)}]["id"]`;
  const keep = (as: string | undefined): string[] => (as ? [`rows[${pyStr(as)}] = r.body`] : []);
  switch (s.kind) {
    case "make":
      return [`rows[${pyStr(s.as)}] = make_${moduleName(res(s.resource))}(client)`];
    case "create":
      return [...body(model, s.resource, s.set, "b"), `r = call(client, "POST", ${pyStr(`/${res(s.resource).path}`)}, b)`, ...expects(s.expect), ...keep(s.as)];
    case "race":
      return [
        ...s.sets.flatMap((set, k) => [...body(model, s.resource, set, `b${k}`), ...(k > 0 ? (s.shared ?? []).map((f) => `b${k}[${pyStr(f)}] = b0[${pyStr(f)}]`) : [])]),
        `with concurrent.futures.ThreadPoolExecutor(max_workers=${s.sets.length}) as pool:`,
        `    answers = list(pool.map(lambda sent: call(client, "POST", ${pyStr(`/${res(s.resource).path}`)}, sent), [${s.sets.map((_, k) => `b${k}`).join(", ")}]))`,
        `assert sorted(a.status for a in answers) == ${JSON.stringify(s.statuses)}, [a.body for a in answers]`,
      ];
    case "patch":
      return [
        `r = call(client, "PATCH", ${at(s.resource, s.row)}, {${Object.entries(s.set).map(([k, v]) => `${pyStr(k)}: ${value(v)}`).join(", ")}})`,
        ...expects(s.expect),
        ...(s.unchanged?.length ? [`back = call(client, "GET", ${at(s.resource, s.row)}).body`, ...s.unchanged.map((f) => `assert back[${pyStr(f)}] == rows[${pyStr(s.row)}][${pyStr(f)}]`)] : []),
        ...keep(s.as),
      ];
    case "action":
      return [`r = call(client, "POST", ${at(s.resource, s.row)} + ${pyStr(`/${s.action}`)})`, ...expects(s.expect), ...keep(s.as)];
    case "dbset": {
      const r = res(s.resource);
      return [
        `with db.transaction() as conn:`,
        `    conn.execute(sa.update(${tableRef(r)}).where(${tableRef(r)}.c["id"] == rows[${pyStr(s.row)}]["id"]).values({${Object.entries(s.set).map(([k, v]) => `${pyStr(columnName(k))}: ${pyValue(v)}`).join(", ")}}))`,
      ];
    }
    case "list":
      return [
        `r = call(client, "GET", ${pyStr(`/${res(s.resource).path}${s.query ? `?${s.query}` : ""}`)})`,
        `assert r.status == 200, r.body`,
        `ids = [x["id"] for x in (r.body if isinstance(r.body, list) else r.body["items"])]`,
        ...s.has.map((n) => `assert rows[${pyStr(n)}]["id"] in ids, ${pyStr(`${n} is listed`)}`),
        ...s.hasNot.map((n) => `assert rows[${pyStr(n)}]["id"] not in ids, ${pyStr(`${n} is not listed`)}`),
      ];
    case "field": {
      const v = `rows[${pyStr(s.row)}].get(${pyStr(s.field)})`;
      if (s.is === "null") return [`assert ${v} is None`];
      if (s.is === "notnull") return [`assert ${v} is not None`];
      if ("equals" in s.is) return [`assert ${v} == ${pyValue(s.is.equals)}`];
      return [`assert re.search(${pyStr(s.is.matches)}, str(${v})), ${v}`];
    }
    case "consecutive":
      return [
        `first = re.search(${pyStr(s.regex)}, str(rows[${pyStr(s.a)}][${pyStr(s.field)}]))`,
        `second = re.search(${pyStr(s.regex)}, str(rows[${pyStr(s.b)}][${pyStr(s.field)}]))`,
        `assert first is not None and second is not None`,
        `assert int(second.group(1)) == int(first.group(1)) + 1`,
      ];
    case "get":
      return [`r = call(client, "GET", ${pyStr(`/${res(s.resource).path}?${s.query}`)})`, ...expects(s.expect)];
  }
}

/** The tests of one resource's Phase 2 rules. */
export function constraintTests(r: ModelResource, model: ApiModel, used: Set<string>): string[] {
  return ruleScenarios(r, model).flatMap((sc: Scenario) => {
    const needsDb = sc.steps.some((s) => s.kind === "dbset");
    const lines = sc.steps.flatMap((s) => step(model, s));
    // A scenario with no named row (the plain checks) has no use for the dict ruff would call unused.
    return pyTest(sc.title, needsDb ? ["client", "db"] : ["client"], [...(lines.some((l) => l.includes("rows[")) ? [`rows: Row = {}`] : []), ...lines], used);
  });
}
