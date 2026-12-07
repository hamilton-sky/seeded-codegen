// Renders test/app.test.ts: node:test checks against the app on an in-memory database and a free port. Besides the
// runtime checks, every resource gets v2's HTTP contract (spec.md § Story 4 and 5) for the operations it declares,
// so the CLI's gate proves each generated app matches its spec, as v2's renderTests does for v2.
import { hasWorkspaces, type ApiModel, type ModelResource, type ModelField } from "../model/api-model";
import { kindOf, REJECTION_FAMILIES, rejectionTs } from "../model/field-kinds";
import { compareRules } from "../model/compare";
import { counterBounds, holdsTwo, type Literal, stepRange, violation } from "../model/sampling";
import { TS_BACKEND_HEADER as HEADER } from "../shared/headers";
import { hookMaySet } from "../model/hook-sets";
import { usesFiles } from "../model/files";
import { tableConst, tableNameOf } from "./names";
import { filesHelpers, filesTests } from "./render-tests-files";
import { workspaceHelpers, workspaceResourceTests } from "./render-tests-workspaces";
import { hookAwareTs, hookHelpersTs } from "./hook-tests";
import { declaresCustom } from "./render-custom";
import { listTests } from "./render-tests-lists";
import { constraintTests } from "./render-tests-constraints";
import { bodyWith, extraTables, givenRef, heldState, heldStates, jobTests, moveLines, rulesHelpers, rulesImports, rulesTests } from "./render-tests-rules";

type Counter = ModelResource["counters"][number];

const q = (s: string): string => JSON.stringify(s);
const num = (n: number): string => (Object.is(n, -0) ? "0" : String(n));

/**
 * The expression of a field's sample value in `input<Name>()`, where `n` counts the calls for this resource since
 * the test began (every test starts on empty tables): strings and unique values differ per call; numbers stay within
 * min/max (and the counters' bounds); emails look like emails; date field `i` of row `n` is 2030-01-01 plus
 * `n × K + i` days. Each kind says its own (src/model/kinds/).
 */
const sampleValue = (f: ModelField, r: ModelResource): string => kindOf(f).sampleTs(f, r);

function block(title: string, body: string[]): string[] {
  return [``, `test(${q(title)}, async () => {`, ...body.map((l) => `  ${l}`), `});`];
}

const status = (call: string, code: number, why?: string): string =>
  why === undefined ? `assert.equal((await ${call}).status, ${code});` : `assert.equal((await ${call}).status, ${code}, ${q(why)});`;

function helpers(r: ModelResource, model: ApiModel): string[] {
  const values = [
    ...r.allFields.filter((f) => !f.isRef).map((f) => `${f.name}: ${sampleValue(f, r)}`),
    ...r.allFields.filter((f) => f.isRef).map((f) => `${f.name}: ${givenRef(model, f) ? `given.${f.name} ?? ` : ""}(await ${freshParent(model, r, f) ?? sharedCall(model, f)}).id`),
  ];
  const given = r.allFields.some((f) => f.isRef && givenRef(model, f));
  const isParent = model.resources.some((c) => c.allFields.some((f) => f.isRef?.resource === r.name));
  const held = heldStates(model, r);
  const shared = held.size
    ? [
        ``,
        `/** A ${r.name} moved into \`state\`: a child's whileParent refuses one in its initial ${r.sm!.initial}. */`,
        `async function make${r.name}In(state: string): Promise<Row> {`,
        `  const row = await make${r.name}();`,
        ...[...held].flatMap(([state, path]) => [`  if (state === ${q(state)}) {`, ...moveLines(r, "row", state, path).map((l) => `    ${l}`), `  }`]),
        `  return row;`,
        `}`,
        ``,
        `/** The ${r.name} this test's children refer to, one per state they need: made once per test, so its unique fields never run out of values. */`,
        `async function shared${r.name}(state?: string): Promise<Row> {`,
        `  const key = state === undefined ? ${q(r.name)} : \`${r.name}:\${state}\`;`,
        `  let row = parents.get(key);`,
        `  if (row === undefined) {`,
        `    row = state === undefined ? await make${r.name}() : await make${r.name}In(state);`,
        `    parents.set(key, row);`,
        `  }`,
        `  return row;`,
        `}`,
      ]
    : isParent
    ? [
        ``,
        `/** The ${r.name} this test's children refer to: made once per test, so its unique fields never run out of values. */`,
        `async function shared${r.name}(): Promise<Row> {`,
        `  let row = parents.get(${q(r.name)});`,
        `  if (row === undefined) {`,
        `    row = await make${r.name}();`,
        `    parents.set(${q(r.name)}, row);`,
        `  }`,
        `  return row;`,
        `}`,
      ]
    : [];
  return [
    ``,
    (r.allFields.some((f) => f.isRef && freshParent(model, r, f))
      ? `/** A valid ${r.name} body with values counted per test (see seq); new parents, since its beforeCreate hook may refuse a second row under the same ones. */`
      : `/** A valid ${r.name} body with values counted per test (see seq); its parents are the test's shared ones. */`),
    `async function input${r.name}(${given ? "given: Record<string, unknown> = {}" : ""}): Promise<Record<string, unknown>> {`,
    `  const n = next(${q(r.name)});`,
    `  return { ${values.join(", ")} };`,
    `}`,
    ``,
    `async function make${r.name}(): Promise<Row> {`,
    `  return post(${q(`/${r.path}`)}, await input${r.name}());`,
    `}`,
    ...shared,
  ];
}

/**
 * make<Parent>() (or make<Parent>In(state)) for a ref field of a resource with a beforeCreate hook: such a hook may
 * refuse a second row under the same parents (one live application per candidate per opening), and a test may make
 * two rows. Null, so the shared parent is used, when the parent is the resource itself or its unique fields could
 * not hold the extra rows.
 */
function freshParent(model: ApiModel, r: ModelResource, f: ModelField): string | null {
  const p = model.resources.find((x) => x.name === f.isRef!.resource)!;
  if (!(r.hooks ?? []).includes("beforeCreate") || p === r || !p.allFields.filter((x) => x.unique).every((x) => holdsTwo(x, p))) return null;
  const h = heldState(model, f);
  return h ? `make${p.name}In(${q(h.state)})` : `make${p.name}()`;
}

/** shared<Parent>() for a ref field, with the state its whileParent needs when a new parent would refuse the child. */
function sharedCall(model: ApiModel, f: ModelResource["allFields"][number]): string {
  const h = heldState(model, f);
  return `shared${f.isRef!.resource}(${h ? q(h.state) : ""})`;
}

function resourceTests(r: ModelResource): string[] {
  const T = r.name;
  const path = `/${r.path}`;
  const at = (id: string): string => `\`${path}/\${${id}}\``;
  const ops = new Set(r.operations);
  const out: string[] = [];

  out.push(
    ...block(`${T}: create is 201 with a string id`, [`const row = await make${T}();`, `assert.equal(typeof row.id, "string");`]),
  );
  if (ops.has("get"))
    out.push(
      ...block(`${T}: GET /:id returns the created row; an unknown id is 404`, [
        `const row = await make${T}();`,
        `const r = await call("GET", ${at("row.id")});`,
        `assert.equal(r.status, 200);`,
        `assert.deepEqual(r.body, row);`,
        status(`call("GET", ${q(`${path}/missing`)})`, 404),
      ]),
    );
  if (ops.has("list")) {
    const lines = [`const row = await make${T}();`];
    if (r.paginate) {
      const max = r.paginate.maxLimit;
      lines.push(
        `let seen = false;`,
        `for (let offset = 0; !seen; offset += ${max}) {`,
        `  const r = await call("GET", \`${path}?limit=${max}&offset=\${offset}\`);`,
        `  assert.equal(r.status, 200);`,
        `  const page = r.body as { items: Row[]; total: number };`,
        `  seen = page.items.some((x) => x.id === row.id);`,
        `  if (offset + ${max} >= page.total) break;`,
        `}`,
        `assert.ok(seen);`,
      );
    } else {
      lines.push(
        `const r = await call("GET", ${q(path)});`,
        `assert.equal(r.status, 200);`,
        `assert.ok((r.body as Row[]).some((x) => x.id === row.id));`,
      );
    }
    out.push(...block(`${T}: the list contains the created row`, lines));
  }
  for (const f of r.allFields.filter((x) => x.required))
    out.push(
      ...block(`${T}: leaving out ${f.name} is 400`, [
        `const b = await input${T}();`,
        `delete b.${f.name};`,
        status(`call("POST", ${q(path)}, b)`, 400),
      ]),
    );
  // The values each field's kind says are refused (a blank string, a date that is not one, a value outside `values`).
  for (const family of REJECTION_FAMILIES)
    for (const f of r.allFields)
      for (const rej of kindOf(f).rejections(f).filter((x) => x.family === family))
        out.push(
          ...block(`${T}: ${rej.title}`, [
            `const b = await input${T}();`,
            ...rej.values.flatMap((v) => [`b.${f.name} = ${rejectionTs(v)};`, status(`call("POST", ${q(path)}, b)`, 400)]),
          ]),
        );
  // What a kind stores and answers where that is not what was sent (an amount at its scale, an instant in UTC, tags once each).
  // A field a hook may set (the spec's hookSets) is not asserted: the hook may replace what was sent (an end time worked out from the start).
  for (const f of r.allFields.filter((x) => !hookMaySet(r, x)))
    for (const n of kindOf(f).normalizations?.(f, r) ?? [])
      out.push(
        ...block(`${T}: ${n.title}`, [
          `const b = await input${T}();`,
          `b.${f.name} = ${JSON.stringify(n.send)};`,
          `const row = await post(${q(path)}, b);`,
          `assert.deepEqual(row.${f.name}, ${JSON.stringify(n.expect)});`,
          ...(ops.has("get") ? [`const r = await call("GET", ${at("row.id")});`, `assert.deepEqual((r.body as Row).${f.name}, ${JSON.stringify(n.expect)});`] : []),
        ]),
      );
  // Rules between two fields: a body that breaks each is 400 with the rule's message, and so is a PATCH that crosses it
  // against the stored row (the schema alone cannot see that one).
  for (const rule of compareRules(r)) {
    const v = violation(rule, r);
    if (!v) continue;
    const literal = (l: Literal): string => (typeof l === "string" ? q(l) : typeof l === "number" ? num(l) : `row.${l.copy}`);
    const expected = `{ error: ${q(rule.message)}, field: ${q(rule.left.name)} }`;
    const rulePhrase = `${rule.left.name} ${rule.op} ${rule.right.name}`;
    out.push(
      ...block(`${T}: a body that breaks "${rulePhrase}" is 400`, [
        `const b = await input${T}();`,
        `b.${rule.left.name} = ${literal(v.create[0])};`,
        `b.${rule.right.name} = ${literal(v.create[1])};`,
        `const r = await call("POST", ${q(path)}, b);`,
        `assert.equal(r.status, 400, JSON.stringify(r.body));`,
        `assert.deepEqual(r.body, ${expected});`,
      ]),
    );
    if (ops.has("update") && v.patch)
      out.push(
        ...block(`${T}: a PATCH that crosses "${rulePhrase}" is 400`, [
          `const row = await make${T}();`,
          `const r = await call("PATCH", ${at("row.id")}, { ${v.patch.field}: ${literal(v.patch.value)} });`,
          `assert.equal(r.status, 400, JSON.stringify(r.body));`,
          `assert.deepEqual(r.body, ${expected});`,
        ]),
      );
  }
  for (const f of r.allFields.filter((x) => x.unique))
    out.push(
      ...block(`${T}: a duplicate ${f.name} is 409`, [
        `const row = await make${T}();`,
        `const b = await input${T}();`,
        `b.${f.name} = row.${f.name};`,
        status(`call("POST", ${q(path)}, b)`, 409),
      ]),
    );
  const twoRows = r.allFields.filter((x) => x.unique).every((x) => holdsTwo(x, r));
  const dropImmutable = r.allFields.filter((x) => x.immutable).map((x) => `delete b.${x.name};`);
  for (const f of r.allFields.filter((x) => x.unique && !x.immutable)) {
    if (ops.has("update") && twoRows)
      out.push(
        ...block(`${T}: a duplicate ${f.name} in PATCH is 409; a row may keep its own ${f.name}`, [
          `const row = await make${T}();`,
          `const other = await make${T}();`,
          status(`call("PATCH", ${at("other.id")}, { ${f.name}: row.${f.name} })`, 409),
          `const r = await call("PATCH", ${at("row.id")}, { ${f.name}: row.${f.name} });`,
          `assert.equal(r.status, 200, JSON.stringify(r.body));`,
          `assert.equal((r.body as Row).${f.name}, row.${f.name});`,
        ]),
      );
    if (ops.has("replace") && twoRows)
      out.push(
        ...block(`${T}: a duplicate ${f.name} in PUT is 409`, [
          `const row = await make${T}();`,
          `const other = await make${T}();`,
          `const b = await input${T}();`,
          ...r.allFields.filter((x) => x.unique && x !== f).map((x) => `b.${x.name} = other.${x.name};`),
          `b.${f.name} = row.${f.name};`,
          ...dropImmutable,
          status(`call("PUT", ${at("other.id")}, b)`, 409),
        ]),
      );
    if (ops.has("replace"))
      out.push(
        ...block(`${T}: PUT may keep the row's own ${f.name}`, [
          `const row = await make${T}();`,
          `const b = await input${T}();`,
          `b.${f.name} = row.${f.name};`,
          ...dropImmutable,
          `const r = await call("PUT", ${at("row.id")}, b);`,
          `assert.equal(r.status, 200, JSON.stringify(r.body));`,
          `assert.equal((r.body as Row).${f.name}, row.${f.name});`,
        ]),
      );
  }
  for (const f of r.allFields.filter((x) => x.immutable)) {
    if (ops.has("update"))
      out.push(
        ...block(`${T}: sending the immutable ${f.name} to PATCH is 400`, [
          `const row = await make${T}();`,
          status(`call("PATCH", ${at("row.id")}, { ${f.name}: row.${f.name} })`, 400),
        ]),
      );
    if (ops.has("replace"))
      out.push(
        ...block(`${T}: sending the immutable ${f.name} to PUT is 400`, [
          `const row = await make${T}();`,
          `const b = await input${T}();`,
          `b.${f.name} = row.${f.name};`,
          status(`call("PUT", ${at("row.id")}, b)`, 400),
        ]),
      );
  }
  if (ops.has("delete"))
    out.push(
      ...block(`${T}: delete is 204, then 404`, [
        `const row = await make${T}();`,
        status(`call("DELETE", ${at("row.id")})`, 204),
        status(`call(${q(ops.has("get") ? "GET" : "DELETE")}, ${at("row.id")})`, 404),
      ]),
    );
  if (r.paginate)
    out.push(...block(`${T}: limit above ${r.paginate.maxLimit} is 400`, [status(`call("GET", ${q(`${path}?limit=${r.paginate.maxLimit + 1}`)})`, 400)]));
  return out;
}

function refTests(c: ModelResource, model: ApiModel): string[] {
  const out: string[] = [];
  const childTable = `schema.${tableConst(c.path)}`;
  for (const f of c.allFields.filter((x) => x.isRef)) {
    const ref = f.isRef!;
    const p = model.resources.find((x) => x.name === ref.resource)!;
    const P = p.name;
    const withParent = [`const parent = await ${sharedCall(model, f)};`, ...bodyWith(model, c, f.name, "parent.id"), `const child = await post(${q(`/${c.path}`)}, b);`];
    const parentAt = `\`/${p.path}/\${parent.id}\``;
    out.push(
      ...block(`${c.name}: a${/^[aeiou]/.test(f.name) ? "n" : ""} ${f.name} naming a missing ${P} is 400`, [
        `const b = await input${c.name}();`,
        `b.${f.name} = "missing";`,
        status(`call("POST", ${q(`/${c.path}`)}, b)`, 400),
      ]),
    );
    if (p.operations.includes("delete") && ref.onDelete === "restrict")
      out.push(
        ...block(`${c.name}: deleting a${/^[AEIOU]/.test(P) ? "n" : ""} ${P} that still has a ${c.name} (restrict) is 409`, [
          ...withParent,
          status(`call("DELETE", ${parentAt})`, 409),
          `assert.ok((await db.select().from(schema.${tableConst(p.path)})).some((x) => x.id === parent.id));`,
          `assert.ok((await db.select().from(${childTable})).some((x) => x.id === child.id));`,
        ]),
      );
    // Another restrict ref from this child to the same parent resource must name a second parent: if it named the
    // deleted one, the router would rightly answer 409. When the parent cannot hold two rows, no such child can be
    // cascaded at all, so there is no cascade test.
    const restrictToSame = c.allFields.filter((x) => x !== f && x.isRef?.resource === P && x.isRef.onDelete === "restrict");
    const twoParents = p.allFields.filter((x) => x.unique).every((x) => holdsTwo(x, p));
    if (p.operations.includes("delete") && ref.onDelete === "cascade" && (restrictToSame.length === 0 || twoParents))
      out.push(
        ...block(`${c.name}: deleting a${/^[AEIOU]/.test(P) ? "n" : ""} ${P} deletes its ${c.path} (cascade)`, [
          ...withParent.slice(0, -1),
          ...restrictToSame.map((x) => `b.${x.name} = (await ${heldState(model, x) ? `make${P}In(${q(heldState(model, x)!.state)})` : `make${P}()`}).id;`),
          withParent.at(-1)!,
          status(`call("DELETE", ${parentAt})`, 204),
          `assert.equal((await db.select().from(${childTable})).some((x) => x.id === child.id), false);`,
        ]),
      );
    if (ref.nestedList)
      out.push(
        ...block(`${c.name}: GET /${p.path}/:id/${c.path} lists the ${P}'s ${c.path}; an unknown ${P} is 404`, [
          ...withParent,
          `const r = await call("GET", \`/${p.path}/\${parent.id}/${c.path}\`);`,
          `assert.equal(r.status, 200);`,
          `assert.ok((r.body as Row[]).some((x) => x.id === child.id));`,
          status(`call("GET", ${q(`/${p.path}/missing/${c.path}`)})`, 404),
        ]),
      );
  }
  return out;
}

function counterTests(r: ModelResource): string[] {
  const out: string[] = [];
  const T = r.name;
  const table = `schema.${tableConst(r.path)}`;
  for (const c of r.counters) {
    const f = r.allFields.find((x) => x.name === c.field)!;
    const { floor, ceiling } = counterBounds(c, f);
    const step = stepRange(c, f);
    const url = `\`/${r.path}/\${row.id}/${c.action}\``;
    const start = [`const row = await make${T}();`, `const v = row.${f.name} as number;`];
    const unchanged = `assert.equal((await db.select().from(${table})).find((x) => x.id === row.id)?.${f.name}, v);`;
    if (step.lo <= step.hi)
      out.push(
        ...block(`${T}: ${c.action} within bounds returns the new ${f.name}`, [
          ...start,
          `const delta = v + 1 <= ${num(step.hi)} ? 1 : v - 1 >= ${num(step.lo)} ? -1 : 0;`,
          `const r = await call("POST", ${url}, { ${c.input}: delta });`,
          `assert.equal(r.status, 200, JSON.stringify(r.body));`,
          `assert.equal((r.body as Row).${f.name}, v + delta);`,
        ]),
      );
    out.push(
      ...block(`${T}: ${c.action} below the floor ${num(floor)} is 409 and leaves ${f.name} unchanged`, [
        ...start,
        status(`call("POST", ${url}, { ${c.input}: ${num(Math.ceil(floor) - 1)} - v })`, 409),
        unchanged,
      ]),
      ...block(`${T}: ${c.action} above the ceiling ${num(ceiling)} is 409 and leaves ${f.name} unchanged`, [
        ...start,
        status(`call("POST", ${url}, { ${c.input}: ${num(Math.floor(ceiling) + 1)} - v })`, 409),
        unchanged,
      ]),
      ...block(`${T}: ${c.action} with a non-integer ${c.input} is 400`, [`const row = await make${T}();`, status(`call("POST", ${url}, { ${c.input}: 1.5 })`, 400)]),
    );
  }
  return out;
}

/** The root checks: a backend-only app answers `GET /` with the JSON 404; a `--ui` app redirects it to `/ui/`. */
function rootTests(ui: boolean): string[] {
  if (!ui) {
    return [
      `test("GET / is 404 with a JSON error", async () => {`,
      `  const r = await fetch(\`\${base}/\`);`,
      `  assert.equal(r.status, 404);`,
      `  const body = (await r.json()) as { error?: unknown };`,
      `  assert.equal(typeof body.error, "string");`,
      `});`,
    ];
  }
  return [
    `test("GET / redirects to /ui/", async () => {`,
    `  const r = await fetch(\`\${base}/\`, { redirect: "manual" });`,
    `  assert.equal(r.status, 302);`,
    `  assert.equal(r.headers.get("location"), "/ui/");`,
    `});`,
    ``,
    `test("an unknown path is 404 with a JSON error", async () => {`,
    `  const r = await fetch(\`\${base}/no-such-route\`);`,
    `  assert.equal(r.status, 404);`,
    `  const body = (await r.json()) as { error?: unknown };`,
    `  assert.equal(typeof body.error, "string");`,
    `});`,
  ];
}

/** With `ui` (the CLI's `--ui`), the `GET /` block checks the redirect to `/ui/`; every other block is the same. */
export function renderTests(model: ApiModel, options: { ui?: boolean } = {}): string {
  const resourceLines = hookAwareTs(model.resources.flatMap((r) => [...resourceTests(r), ...refTests(r, model), ...counterTests(r), ...rulesTests(r, model), ...listTests(r, model), ...constraintTests(r, model)]), model);
  // The attachment and CSV tests make the same rows, so a before-hook may refuse them the same way.
  const fileLines = hookAwareTs(filesTests(model), model);
  const tolerant = [...resourceLines.tolerant, ...fileLines.tolerant];
  const hooked = tolerant.length > 0;
  const login = model.auth?.providers !== undefined;
  const wsBody = hasWorkspaces(model) ? `, workspace: user["x-workspace"]` : "";
  const out: string[] = [
    HEADER,
    `import { after, before, beforeEach, test${hooked ? ", type TestContext" : ""} } from "node:test";`,
    `import assert from "node:assert/strict";`,
    `import { once } from "node:events";`,
    `import type { Server } from "node:http";`,
    `import type { AddressInfo } from "node:net";`,
    `import { openDb, type Db } from "../src/db/client.ts";`,
    `import * as schema from "../src/db/schema.ts";`,
    `import { createApp } from "../src/server/app.ts";`,
    ...rulesImports(model),
    ...(usesFiles(model) ? [`import { mkdtempSync, rmSync } from "node:fs";`, `import { tmpdir } from "node:os";`, `import { join } from "node:path";`] : []),
    ...(login ? [`import { testEnv } from "./support/env.ts";`] : []),
    ``,
    `type Row = { id: string } & Record<string, unknown>;`,
    ``,
    `let db: Db;`,
    `let server: Server;`,
    `let base: string;`,
    `/** Per resource, the input<Name>() calls since the test began: unique sample values come from it. */`,
    `const seq = new Map<string, number>();`,
    `/** Per parent resource, the one row this test's children refer to (see shared<Name>()). */`,
    `const parents = new Map<string, Row>();`,
    ``,
    ...(usesFiles(model) ? [`const filesDir = mkdtempSync(join(tmpdir(), "app-test-files-"));`, `process.env.FILES_DIR = filesDir;`, ``] : []),
    `before(async () => {`,
    `  db = await openDb();`,
    `  server = createApp(db${login ? ", testEnv()" : ""}).listen(0, "127.0.0.1");`,
    `  await once(server, "listening");`,
    `  base = \`http://127.0.0.1:\${(server.address() as AddressInfo).port}\`;`,
    `});`,
    ``,
    `after(async () => {`,
    ...(usesFiles(model) ? [`  rmSync(filesDir, { recursive: true, force: true });`] : []),
    `  server.close();`,
    `  await db.$client.close();`,
    `});`,
    ``,
    `// Every test starts on empty tables, so a unique field with few values (a boolean, a small integer range) never`,
    `// meets a row an earlier test left behind.`,
    `beforeEach(async () => {`,
    `  await db.$client.exec(${q(`TRUNCATE ${[...model.resources.map((r) => `"${tableNameOf(r)}"`), ...extraTables(model).map((t) => `"${t}"`)].join(", ")}`)});`,
    `  seq.clear();`,
    `  parents.clear();`,
    `});`,
    ``,
    `function next(name: string): number {`,
    `  const n = (seq.get(name) ?? 0) + 1;`,
    `  seq.set(name, n);`,
    `  return n;`,
    `}`,
    ``,
    ...(login
      ? [
          `/** Calls as the test's user for that operation (see userFor). */`,
          `async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: unknown }> {`,
          `  return callAs(userFor(method, path), method, path, body);`,
          `}`,
          ``,
          `/** Calls as the user the headers name ({} for nobody): signed in through test sign-in, the session cookie is what identifies them. */`,
          `async function callAs(user: Record<string, string>, method: string, path: string, body?: unknown): Promise<{ status: number; body: unknown }> {`,
          `  const headers: Record<string, string> = body === undefined ? {} : { "content-type": "application/json" };`,
          `  const id = user["x-user-id"];`,
          `  if (id !== undefined) {`,
          `    const signedIn = await fetch(base + "/api/auth/test/sign-in", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, role: user["x-user-role"] ?? ""${wsBody} }) });`,
          `    assert.equal(signedIn.status, 200, await signedIn.text());`,
          `    headers.cookie = signedIn.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");`,
          `  }`,
          `  const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });`,
          `  const text = await r.text();`,
          `  return { status: r.status, body: text ? JSON.parse(text) : undefined };`,
          `}`,
          ``,
          `/** fetch, with the x-user-* headers of a call turned into the signed-in session (test sign-in): a login app does not read them. */`,
          `async function fetch(input: string | URL, init: RequestInit = {}): Promise<Response> {`,
          `  const headers = new Headers(init.headers);`,
          `  const id = headers.get("x-user-id");`,
          `  if (id === null) return globalThis.fetch(input, init);`,
          `  const signedIn = await globalThis.fetch(base + "/api/auth/test/sign-in", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, role: headers.get("x-user-role") ?? ""${hasWorkspaces(model) ? ', workspace: headers.get("x-workspace") ?? undefined' : ""} }) });`,
          `  assert.equal(signedIn.status, 200, await signedIn.text());`,
          `  for (const name of ["x-user-id", "x-user-role", "x-workspace"]) headers.delete(name);`,
          `  headers.set("cookie", signedIn.headers.getSetCookie().map((c) => c.split(";")[0]).join("; "));`,
          `  return globalThis.fetch(input, { ...init, headers });`,
          `}`,
        ]
      : model.auth
      ? [
          `/** Calls as the test's user for that operation (see userFor). */`,
          `async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: unknown }> {`,
          `  return callAs(userFor(method, path), method, path, body);`,
          `}`,
          ``,
          `/** Calls with exactly these user headers ({} for nobody). */`,
          `async function callAs(user: Record<string, string>, method: string, path: string, body?: unknown): Promise<{ status: number; body: unknown }> {`,
          `  const r = await fetch(base + path, { method, headers: body === undefined ? user : { ...user, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });`,
          `  const text = await r.text();`,
          `  return { status: r.status, body: text ? JSON.parse(text) : undefined };`,
          `}`,
        ]
      : [
          `async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: unknown }> {`,
          `  const r = await fetch(base + path, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });`,
          `  const text = await r.text();`,
          `  return { status: r.status, body: text ? JSON.parse(text) : undefined };`,
          `}`,
        ]),
    ``,
    `/** POSTs a body that must be created: 201 with a string id. */`,
    `async function post(path: string, body: Record<string, unknown>): Promise<Row> {`,
    `  const r = await call("POST", path, body);`,
    hooked ? `  accepted(r, 201);` : `  assert.equal(r.status, 201, JSON.stringify(r.body));`,
    `  const row = r.body as Row;`,
    `  assert.equal(typeof row.id, "string");`,
    `  return row;`,
    `}`,
    ...(hooked ? hookHelpersTs(tolerant) : []),
    ...model.resources.flatMap((r) => helpers(r, model)),
    ...rulesHelpers(model),
    ...filesHelpers(model),
    ...workspaceHelpers(model),
    ``,
    ...rootTests(options.ui === true),
    ``,
    `test("a body that is not JSON is 400 with a JSON error", async () => {`,
    `  const r = await fetch(\`\${base}/\`, { method: "POST", headers: { "content-type": "application/json" }, body: "{ nope" });`,
    `  assert.equal(r.status, 400);`,
    `  const body = (await r.json()) as { error?: unknown };`,
    `  assert.equal(typeof body.error, "string");`,
    `});`,
    ``,
    `test("a body that cannot be decompressed is 400 with a JSON error, not 500", async () => {`,
    `  const r = await fetch(\`\${base}/\`, { method: "POST", headers: { "content-type": "application/json", "content-encoding": "gzip" }, body: "not gzip" });`,
    `  assert.equal(r.status, 400);`,
    `  const body = (await r.json()) as { error?: unknown };`,
    `  assert.equal(typeof body.error, "string");`,
    `});`,
    ``,
    `test("every table exists and starts empty", async () => {`,
    ...model.resources.map((r) => `  assert.deepEqual(await db.select().from(schema.${tableConst(r.path)}), []);`),
    `});`,
    ...resourceLines.lines,
    ...workspaceResourceTests(model),
    ...jobTests(model),
    ...fileLines.lines,
  ];
  return `${out.join("\n")}\n`;
}
