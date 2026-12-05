// The generated tests of the Phase 2 business rules for the TypeScript app: src/model/rule-scenarios.ts says what each
// test does, this file writes it as node:test code appended to test/app.test.ts. The Python app's tests are written from
// the same scenarios (python/render-pytest-rules.ts), so both have the same titles.
import type { ApiModel, ModelResource } from "../model/api-model";
import { ruleScenarios, type Expect, type Scenario, type Step, type V } from "../model/rule-scenarios";
import { tableConst } from "./names";

const q = (s: string): string => JSON.stringify(s);

/** render-tests-rules.ts givenRef: the parent runs a beforeCreate hook, so its id goes through input<Child>(). */
const givenRef = (model: ApiModel, f: { isRef?: { resource: string } }): boolean => (model.resources.find((p) => p.name === f.isRef?.resource)?.hooks ?? []).includes("beforeCreate");

/** Whether any scenario of the model sets a column straight in the database (so the tests import `eq`). */
export const scenariosSetDb = (model: ApiModel): boolean => model.resources.some((r) => ruleScenarios(r, model).some((s) => s.steps.some((x) => x.kind === "dbset")));

const value = (v: V): string => ("lit" in v ? JSON.stringify(v.lit) : v.upper ? `String(rows.${v.of}.${v.field}).toUpperCase()` : `rows.${v.of}.${v.field}`);

function expects(e: Expect, r: string): string[] {
  return [
    `assert.equal(${r}.status, ${e.status}, JSON.stringify(${r}.body));`,
    ...(e.message !== undefined ? [`assert.equal((${r}.body as { error?: unknown }).error, ${q(e.message)});`] : []),
    ...(e.field !== undefined ? [`assert.equal((${r}.body as { field?: unknown }).field, ${q(e.field)});`] : []),
  ];
}

/** The lines that build the body of a create: input<R>() with the step's values over it. */
function body(model: ApiModel, name: string, set: Record<string, V>, out: string): string[] {
  const res = model.resources.find((x) => x.name === name)!;
  const given = Object.entries(set).filter(([k]) => res.allFields.some((f) => f.name === k && f.isRef && givenRef(model, f)));
  const rest = Object.entries(set).filter(([k]) => !given.some(([g]) => g === k));
  return [
    `const ${out} = await input${name}(${given.length ? `{ ${given.map(([k, v]) => `${k}: ${value(v)}`).join(", ")} }` : ""});`,
    ...(rest.length ? [`Object.assign(${out}, { ${rest.map(([k, v]) => `${k}: ${value(v)}`).join(", ")} });`] : []),
  ];
}

function step(model: ApiModel, s: Step, i: number): string[] {
  const res = (name: string): ModelResource => model.resources.find((x) => x.name === name)!;
  const at = (name: string, row: string): string => `\`/${res(name).path}/\${rows.${row}.id}\``;
  switch (s.kind) {
    case "make":
      return [`rows.${s.as} = await make${s.resource}();`];
    case "create":
      return [`{`, ...body(model, s.resource, s.set, "b").map((l) => `  ${l}`), `  const r = await call("POST", ${q(`/${res(s.resource).path}`)}, b);`, ...expects(s.expect, "r").map((l) => `  ${l}`), ...(s.as ? [`  rows.${s.as} = r.body as Row;`] : []), `}`];
    case "race":
      return [
        `{`,
        ...s.sets.flatMap((set, k) => [...body(model, s.resource, set, `b${k}`), ...(k > 0 ? (s.shared ?? []).map((f) => `b${k}.${f} = b0.${f};`) : [])].map((l) => `  ${l}`)),
        `  const rs = await Promise.all([${s.sets.map((_, k) => `call("POST", ${q(`/${res(s.resource).path}`)}, b${k})`).join(", ")}]);`,
        `  assert.deepEqual(rs.map((x) => x.status).sort((a, b) => a - b), ${JSON.stringify(s.statuses)}, JSON.stringify(rs.map((x) => x.body)));`,
        `}`,
      ];
    case "patch":
      return [
        `{`,
        `  const r = await call("PATCH", ${at(s.resource, s.row)}, { ${Object.entries(s.set).map(([k, v]) => `${k}: ${value(v)}`).join(", ")} });`,
        ...expects(s.expect, "r").map((l) => `  ${l}`),
        ...(s.unchanged?.length
          ? [`  const back = (await call("GET", ${at(s.resource, s.row)})).body as Row;`, ...s.unchanged.map((f) => `  assert.deepEqual(back.${f}, rows.${s.row}.${f});`)]
          : []),
        ...(s.as ? [`  rows.${s.as} = r.body as Row;`] : []),
        `}`,
      ];
    case "action":
      return [`{`, `  const r = await call("POST", \`\${${at(s.resource, s.row)}}/${s.action}\`);`, ...expects(s.expect, "r").map((l) => `  ${l}`), ...(s.as ? [`  rows.${s.as} = r.body as Row;`] : []), `}`];
    case "dbset": {
      const t = `schema.${tableConst(res(s.resource).path)}`;
      return [`await db.update(${t}).set({ ${Object.entries(s.set).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join(", ")} }).where(eq(${t}.id, rows.${s.row}.id));`];
    }
    case "list":
      return [
        `{`,
        `  const r = await call("GET", ${q(`/${res(s.resource).path}${s.query ? `?${s.query}` : ""}`)});`,
        `  assert.equal(r.status, 200, JSON.stringify(r.body));`,
        `  const ids = (Array.isArray(r.body) ? (r.body as Row[]) : (r.body as { items: Row[] }).items).map((x) => x.id);`,
        ...s.has.map((n) => `  assert.ok(ids.includes(rows.${n}.id), ${q(`${n} is listed`)});`),
        ...s.hasNot.map((n) => `  assert.ok(!ids.includes(rows.${n}.id), ${q(`${n} is not listed`)});`),
        `}`,
      ];
    case "field": {
      const v = `rows.${s.row}.${s.field}`;
      if (s.is === "null") return [`assert.equal(${v} ?? null, null);`];
      if (s.is === "notnull") return [`assert.notEqual(${v} ?? null, null);`];
      if ("equals" in s.is) return [`assert.deepEqual(${v}, ${JSON.stringify(s.is.equals)});`];
      return [`assert.match(String(${v}), new RegExp(${q(s.is.matches)}));`];
    }
    case "consecutive":
      return [
        `{`,
        `  const [, a] = new RegExp(${q(s.regex)}).exec(String(rows.${s.a}.${s.field})) ?? [];`,
        `  const [, b] = new RegExp(${q(s.regex)}).exec(String(rows.${s.b}.${s.field})) ?? [];`,
        `  assert.equal(Number(b), Number(a) + 1);`,
        `}`,
      ];
    case "get":
      return [`{`, `  const r = await call("GET", ${q(`/${res(s.resource).path}?${s.query}`)});`, ...expects(s.expect, "r").map((l) => `  ${l}`), `}`];
  }
  void i;
}

/** The tests of one resource's Phase 2 rules. */
export function constraintTests(r: ModelResource, model: ApiModel): string[] {
  return ruleScenarios(r, model).flatMap((sc: Scenario) => [
    ``,
    `test(${q(sc.title)}, async () => {`,
    `  const rows: Record<string, Row> = {};`,
    ...sc.steps.flatMap((s, i) => step(model, s, i)).map((l) => `  ${l}`),
    `});`,
  ]);
}
