// The tests that hold each Phase 2 feature to the workspace boundary (TypeScript backend), appended to test/app.test.ts
// by render-tests-workspaces.ts for an app with `auth.workspaces`. Every one makes a row, moves it into another workspace
// the way a database edit would (moveAway), and checks that the feature never shows, counts, links or lets the open
// workspace touch it, while the other workspace still finds it through the same route:
//   search, range / any / contains filters, sort     the list's query string
//   CSV export and import                            the rows an export holds; where an import lands, a ref by title
//   many-to-many links                               ids of another workspace are refused; the linked rows listed
//   file uploads                                     another workspace's file id is refused, its bytes are not served
//   record numbers                                   each workspace counts from its own start
//   unique, no-overlap and capacity rules            another workspace's rows are no conflict (every refused create, rerun)
//   archive                                          archive, restore and the archived list never cross
//   audit                                            archive, restore, link changes and CSV imports are entries
import type { ApiModel, ModelResource } from "../model/api-model";
import { csvColumnsOf, csvRuleOf, sampleTypeOf, userFor } from "../model/files";
import type { Step } from "../model/rule-scenarios";
import type { WorkspaceCase } from "../model/workspace-cases";
import { tableConst } from "./names";

const q = (s: string): string => JSON.stringify(s);

function block(title: string, body: string[]): string[] {
  return [``, `test(${q(title)}, async () => {`, ...body.map((l) => `  ${l}`), `});`];
}

const enc = (expr: string): string => `\${encodeURIComponent(String(${expr}))}`;

/** The rows of `r` and `theirs`: one in the open workspace, one moved to the other. */
const twoRows = (T: string, table: string): string[] => [`const theirs = await make${T}();`, `await moveAway(${table}, theirs.id);`, `const mine = await make${T}();`];

/** A query the open workspace must answer without `theirs`, and the other workspace with it. */
function seen(path: string, query: string): string[] {
  return [
    `{`,
    `  const here = await call("GET", \`${path}?${query}\`);`,
    `  assert.equal(here.status, 200, JSON.stringify(here.body));`,
    `  assert.ok(!idsOf(here.body).includes(theirs.id), "a row of another workspace is not found");`,
    `  const there = await callElsewhere("GET", \`${path}?${query}\`);`,
    `  assert.ok(idsOf(there.body).includes(theirs.id), "and its own workspace finds it by the same query");`,
    `}`,
  ];
}

/** The lines of one Phase 2 feature's test at the workspace boundary (a case of src/model/workspace-cases.ts). */
export function featureLines(c: WorkspaceCase, r: ModelResource, model: ApiModel): string[] {
  const T = r.name;
  const path = `/${r.path}`;
  const table = `schema.${tableConst(r.path)}`;
  switch (c.id) {
    case "search":
      return block(c.title, [
        ...twoRows(T, table),
        `for (const field of ${JSON.stringify(r.searchFields)}) {`,
        ...seen(path, `q=${enc("theirs[field]")}`).map((l) => `  ${l}`),
        `}`,
      ]);
    case "filter": {
      const f = c.filter;
      const query = f.match === "range" ? `${f.field}Min=${enc(`theirs.${f.field}`)}&${f.field}Max=${enc(`theirs.${f.field}`)}` : f.match === "contains" ? `${f.field}Contains=${enc(`theirs.${f.field}`)}` : `${f.field}=${enc(`theirs.${f.field}`)}`;
      return block(c.title, [...twoRows(T, table), ...seen(path, query)]);
    }
    case "sort":
      return block(c.title, [
        ...twoRows(T, table),
        `for (const sort of ${JSON.stringify(r.sortFields.flatMap((n) => [n, `-${n}`]))}) {`,
        `  const r = await call("GET", \`${path}?sort=\${sort}\`);`,
        `  assert.equal(r.status, 200, JSON.stringify(r.body));`,
        `  assert.ok(!idsOf(r.body).includes(theirs.id), sort);`,
        `  assert.ok(idsOf(r.body).includes(mine.id), sort);`,
        `}`,
      ]);
    case "csvExport": {
      const user = JSON.stringify(userFor(model, csvRuleOf(r, "export")));
      return block(c.title, [
        ...twoRows(T, table),
        `const user: Record<string, string> = ${user};`,
        `const lines = async (headers: Record<string, string>) => (await (await fetch(\`\${base}${path}.csv\`, { headers })).text()).trim().split(/\\r?\\n/);`,
        `const here = await lines(user);`,
        `assert.ok(here.some((l) => l.startsWith(\`\${mine.id},\`)));`,
        `assert.ok(!here.some((l) => l.startsWith(\`\${theirs.id},\`)), "a row of another workspace is not exported");`,
        `const there = await lines({ ...user, "x-user-id": "u2", "x-workspace": ELSEWHERE });`,
        `assert.ok(there.some((l) => l.startsWith(\`\${theirs.id},\`)) && !there.some((l) => l.startsWith(\`\${mine.id},\`)));`,
      ]);
    }
    case "csvImport": {
      const user = JSON.stringify(userFor(model, csvRuleOf(r, "import")));
      const names = csvColumnsOf(r, model).filter((x) => x.import).map((x) => x.name);
      return block(c.title, [
        `const user: Record<string, string> = ${user};`,
        `const text = csvText(${JSON.stringify(names)}, [await input${T}()]);`,
        `const done = await sendCsv(${q(`${path}/import`)}, text, user);`,
        `assert.equal(done.status, 201, JSON.stringify(done.body));`,
        `const rows = await db.select().from(${table});`,
        `assert.equal(rows.length, 1);`,
        `assert.equal(rows[0]!.workspaceId, "test-workspace");`,
        `assert.ok(!idsOf((await callElsewhere("GET", ${q(path)})).body).includes(rows[0]!.id), "the other workspace does not see it");`,
      ]);
    }
    case "csvImportRef": {
      const user = JSON.stringify(userFor(model, csvRuleOf(r, "import")));
      const names = csvColumnsOf(r, model).filter((x) => x.import).map((x) => x.name);
      const f = c.field;
      return block(c.title, [
        `const user: Record<string, string> = ${user};`,
        `const parent = await make${c.parent.name}();`,
        `await moveAway(schema.${tableConst(c.parent.path)}, parent.id);`,
        `const body = await input${T}();`,
        `body.${f.name} = parent.id;`,
        `const r = await sendCsv(${q(`${path}/import`)}, csvText(${JSON.stringify(names)}, [body]), user);`,
        `assert.equal(r.status, 400, JSON.stringify(r.body));`,
        `assert.equal((await db.select().from(${table})).length, 0, "nothing was imported");`,
      ]);
    }
    case "csvImportAudit": {
      const user = JSON.stringify(userFor(model, csvRuleOf(r, "import")));
      const names = csvColumnsOf(r, model).filter((x) => x.import).map((x) => x.name);
      return block(c.title, [
        `const user: Record<string, string> = ${user};`,
        `const text = csvText(${JSON.stringify(names)}, [await input${T}(), await input${T}()]);`,
        `assert.equal((await sendCsv(${q(`${path}/import`)}, text, user)).status, 201);`,
        `const rows = await db.select().from(${table});`,
        `assert.equal(rows.length, 2);`,
        `for (const row of rows) {`,
        `  const log = await entriesOf(${q(T)}, row.id);`,
        `  assert.equal(log.length, 1);`,
        `  assert.equal(log[0]!.action, "create");`,
        `  assert.equal(log[0]!.workspaceId, "test-workspace");`,
        `}`,
      ]);
    }
    case "linkRefused": {
      const target = c.target;
      const tTable = `schema.${tableConst(target.path)}`;
      const F = c.join.field;
      return block(c.title, [
        `const theirs = await make${target.name}();`,
        `await moveAway(${tTable}, theirs.id);`,
        `const created = await call("POST", ${q(path)}, { ...(await input${T}()), ${F}: [theirs.id] });`,
        `assert.equal(created.status, 400, JSON.stringify(created.body));`,
        `assert.equal((created.body as { field?: string }).field, ${q(F)});`,
        `const row = await make${T}();`,
        `const mine = await make${target.name}();`,
        `assert.equal((await call("PATCH", \`${path}/\${row.id}\`, { ${F}: [mine.id, theirs.id] })).status, 400);`,
        `assert.deepEqual(((await call("GET", \`${path}/\${row.id}\`)).body as Row).${F}, [], "nothing was linked");`,
      ]);
    }
    case "linkListed": {
      const target = c.target;
      const tTable = `schema.${tableConst(target.path)}`;
      const F = c.join.field;
      return block(c.title, [
        `const row = await make${T}();`,
        `const mine = await make${target.name}();`,
        `const theirs = await make${target.name}();`,
        `assert.equal((await call("PATCH", \`${path}/\${row.id}\`, { ${F}: [mine.id, theirs.id] })).status, 200);`,
        `await moveAway(${tTable}, theirs.id);`,
        `const listed = await call("GET", \`${path}/\${row.id}/${target.path}\`);`,
        `assert.equal(listed.status, 200, JSON.stringify(listed.body));`,
        `assert.deepEqual(idsOf(listed.body), [mine.id], "a linked row that is now in another workspace is not listed");`,
        `await moveAway(${table}, row.id);`,
        `assert.equal((await call("GET", \`${path}/\${row.id}/${target.path}\`)).status, 404);`,
      ]);
    }
    case "linkAudit": {
      const target = c.target;
      const F = c.join.field;
      return block(c.title, [
        `const row = await make${T}();`,
        `const a = await make${target.name}();`,
        `const b = await make${target.name}();`,
        `assert.equal((await call("PATCH", \`${path}/\${row.id}\`, { ${F}: [b.id, a.id] })).status, 200);`,
        `assert.equal((await call("PATCH", \`${path}/\${row.id}\`, { ${F}: [a.id] })).status, 200);`,
        `const log = (await entriesOf(${q(T)}, row.id)).filter((e) => e.changed.includes(${q(F)}));`,
        `assert.equal(log.length, 2);`,
        `assert.deepEqual(log[0]!.before?.${F}, [a.id, b.id].sort());`,
        `assert.deepEqual(log[0]!.after?.${F}, [a.id]);`,
        `assert.deepEqual(log[1]!.after?.${F}, [a.id, b.id].sort());`,
      ]);
    }
    case "file": {
      const f = c.field;
      return block(c.title, [
        `const other = { ...FILE_USER, "x-user-id": "u2", "x-workspace": ELSEWHERE };`,
        `const sample = SAMPLE_FILES[${q(sampleTypeOf(f))}] ?? { ext: "bin", base64: Buffer.from("sample").toString("base64") };`,
        `const up = await upload(Buffer.from(sample.base64, "base64"), \`sample.\${sample.ext}\`, ${q(sampleTypeOf(f))}, other);`,
        `assert.equal(up.status, 201, JSON.stringify(up.body));`,
        `const id = up.body.id as string;`,
        `assert.equal((await fetch(\`\${base}/files/\${id}\`, { headers: other })).status, 200, "its own workspace reads it");`,
        `assert.equal((await fetch(\`\${base}/files/\${id}\`, { headers: FILE_USER })).status, 404, "another workspace does not");`,
        `assert.equal((await fetch(\`\${base}/files/\${id}/info\`, { headers: FILE_USER })).status, 404);`,
        `const b = await input${T}();`,
        `b.${f.name} = id;`,
        `const r = await call("POST", ${q(path)}, b);`,
        `assert.equal(r.status, 400, JSON.stringify(r.body));`,
        `assert.equal((r.body as { field?: string }).field, ${q(f.name)});`,
        `b.${f.name} = await sampleFile(${q(sampleTypeOf(f))});`,
        `assert.equal((await call("POST", ${q(path)}, b)).status, 201, "a file of this workspace is fine");`,
      ]);
    }
    case "number": {
      const field = c.field.name;
      return block(c.title, [
        `const first = await post(${q(path)}, await input${T}());`,
        `const second = await post(${q(path)}, await input${T}());`,
        `const there = await callElsewhere("POST", ${q(path)}, await input${T}());`,
        `assert.equal(there.status, 201, JSON.stringify(there.body));`,
        `assert.equal((there.body as Row).${field}, first.${field}, "the other workspace starts again at the first number");`,
        `assert.notEqual(second.${field}, first.${field});`,
      ]);
    }
    case "rule": {
      const lines = [`const rows: Record<string, Row> = {};`];
      for (const s of c.scenario.steps.slice(0, c.index)) lines.push(...stepLines(s, model));
      for (const a of c.away) lines.push(`await moveAway(${table}, rows.${a}!.id);`);
      const refused = c.scenario.steps[c.index] as Extract<Step, { kind: "create" }>;
      lines.push(...stepLines({ ...refused, expect: { status: 201 } }, model));
      return block(c.title, lines);
    }
    case "archive":
      return block(c.title, [
        `const mine = await make${T}();`,
        `const theirs = await make${T}();`,
        `assert.equal((await call("POST", \`${path}/\${theirs.id}/archive\`)).status, 200);`,
        `assert.equal((await call("POST", \`${path}/\${mine.id}/archive\`)).status, 200);`,
        `await moveAway(${table}, theirs.id);`,
        `assert.equal((await call("POST", \`${path}/\${theirs.id}/restore\`)).status, 404);`,
        `assert.equal((await call("POST", \`${path}/\${theirs.id}/archive\`)).status, 404);`,
        `for (const query of ["archived=true", "archived=all"]) {`,
        `  const ids = idsOf((await call("GET", \`${path}?\${query}\`)).body);`,
        `  assert.ok(ids.includes(mine.id) && !ids.includes(theirs.id), query);`,
        `}`,
        `assert.ok(idsOf((await callElsewhere("GET", \`${path}?archived=true\`)).body).includes(theirs.id), "its own workspace still has it archived");`,
      ]);
    case "archiveAudit":
      return block(c.title, [
        `const row = await make${T}();`,
        `assert.equal((await call("POST", \`${path}/\${row.id}/archive\`)).status, 200);`,
        `assert.equal((await call("POST", \`${path}/\${row.id}/restore\`)).status, 200);`,
        `const log = await entriesOf(${q(T)}, row.id);`,
        `assert.deepEqual(log.map((e) => e.action), ["restore", "archive", "create"]);`,
        `assert.ok(log[1]!.changed.includes("archivedAt"));`,
        `assert.equal(log[0]!.after?.archivedAt ?? null, null);`,
      ]);
    default:
      throw new Error(`workspace tests: no variant for ${c.id}`);
  }
}

// The scenario steps the rule variants need, written as constraintTests writes them (a copy of the few kinds a create
// conflict is built from: make, create, patch, dbset); a scenario with any other step before its conflict is left out.
function stepLines(s: Step, model: ApiModel): string[] {
  const value = (v: { lit: unknown } | { of: string; field: string; upper?: boolean }): string => ("lit" in v ? JSON.stringify(v.lit) : v.upper ? `String(rows.${v.of}!.${v.field}).toUpperCase()` : `rows.${v.of}!.${v.field}`);
  const res = (name: string): ModelResource => model.resources.find((x) => x.name === name)!;
  switch (s.kind) {
    case "make":
      return [`rows.${s.as} = await make${s.resource}();`];
    case "create": {
      const hookRef = (k: string): boolean => res(s.resource).allFields.some((f) => f.name === k && f.isRef && (model.resources.find((p) => p.name === f.isRef!.resource)?.hooks ?? []).includes("beforeCreate"));
      const given = Object.entries(s.set).filter(([k]) => hookRef(k));
      const rest = Object.entries(s.set).filter(([k]) => !hookRef(k));
      return [
        `{`,
        `  const b = await input${s.resource}(${given.length ? `{ ${given.map(([k, v]) => `${k}: ${value(v)}`).join(", ")} }` : ""});`,
        ...(rest.length ? [`  Object.assign(b, { ${rest.map(([k, v]) => `${k}: ${value(v)}`).join(", ")} });`] : []),
        `  const r = await call("POST", ${q(`/${res(s.resource).path}`)}, b);`,
        `  assert.equal(r.status, ${s.expect.status}, JSON.stringify(r.body));`,
        ...(s.as ? [`  rows.${s.as} = r.body as Row;`] : []),
        `}`,
      ];
    }
    case "dbset": {
      const t = `schema.${tableConst(res(s.resource).path)}`;
      return [`await db.update(${t}).set({ ${Object.entries(s.set).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join(", ")} }).where(eq(${t}.id, rows.${s.row}!.id));`];
    }
    default:
      throw new Error(`workspace rule tests: no variant for the step ${s.kind}`);
  }
}

