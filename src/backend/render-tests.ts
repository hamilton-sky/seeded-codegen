// Renders test/app.test.ts: node:test checks against the app on an in-memory database and a free port. Besides the
// runtime checks, every resource gets v2's HTTP contract (spec.md § Story 4 and 5) for the operations it declares,
// so the CLI's gate proves each generated app matches its spec, as v2's renderTests does for v2.
import type { ApiModel, ModelResource, ModelField } from "../model/api-model";
import { INT_MAX, INT_MIN } from "../shared/constants";
import { TS_BACKEND_HEADER as HEADER } from "../shared/headers";
import { tableConst, tableSqlName } from "./names";
import { declaresCustom } from "./render-custom";
import { bodyWith, extraTables, givenRef, heldState, heldStates, jobTests, moveLines, rulesHelpers, rulesImports, rulesTests } from "./render-tests-rules";

type Counter = ModelResource["counters"][number];

const q = (s: string): string => JSON.stringify(s);
const num = (n: number): string => (Object.is(n, -0) ? "0" : String(n));

/** The bounds the router's counter uses, as render-express computes them. */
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
 * The expression of a field's sample value in `input<Name>()`, where `n` counts the calls for this resource since
 * the test began (every test starts on empty tables): strings and unique
 * values differ per call; numbers stay within min/max (and the counters' bounds); emails look like emails.
 * Date field `i` of row `n` is 2030-01-01 plus `n × K + i` days (`K` date fields on the resource, in UTC), so a row's
 * dates are in declaration order and two rows' dates never meet: hooks such as "end after start" and "no overlap"
 * accept the sample rows. A `values` field takes its default, else its first value; a unique one cycles through them.
 * On a resource with hand-written hooks or actions, a non-unique boolean with a default is sampled at its default:
 * a flag such as `archived` is what the person's rules key on, and the sample rows must be the ordinary case.
 */
function sampleValue(f: ModelField, r: ModelResource): string {
  switch (f.type) {
    case "string":
      if (f.format === "date") {
        const dates = dateFields(r);
        return `new Date(Date.UTC(2030, 0, 1 + n * ${dates.length} + ${dates.indexOf(f)})).toISOString().slice(0, 10)`;
      }
      if (f.values) {
        if (f.unique) return `[${f.values.map(q).join(", ")}][n % ${f.values.length}]`;
        return q(typeof f.default === "string" ? f.default : f.values[0]!);
      }
      return f.format === "email" ? "`user${n}@example.com`" : `\`${f.name}-\${n}\``;
    case "boolean":
      if (f.unique) return "n % 2 === 0";
      return declaresCustom(r) && typeof f.default === "boolean" ? String(f.default) : "true";
    default: {
      const { lo, hi } = sampleRange(f, r);
      const start = Math.min(Math.max(f.min ?? 1, lo), hi);
      if (!f.unique) return num(start);
      if (f.type === "integer") return `${num(lo)} + ((${num(start - lo)} + n) % ${num(hi - lo + 1)})`;
      if (Number.isFinite(lo) && Number.isFinite(hi)) return `${num(lo)} + ${num(hi - lo)} * (n / (n + 1))`;
      if (Number.isFinite(hi)) return `${num(hi)} - n`;
      return `${num(start)} + n`;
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
  for (const f of r.allFields.filter((x) => x.required && x.type === "string"))
    out.push(
      ...block(`${T}: a blank ${f.name} is 400`, [`const b = await input${T}();`, `b.${f.name} = "   ";`, status(`call("POST", ${q(path)}, b)`, 400)]),
    );
  for (const f of dateFields(r))
    out.push(
      ...block(`${T}: ${article(f.name)} ${f.name} that is not a date is 400`, [
        `const b = await input${T}();`,
        `b.${f.name} = "not-a-date";`,
        status(`call("POST", ${q(path)}, b)`, 400),
        `b.${f.name} = "2031-02-30";`,
        status(`call("POST", ${q(path)}, b)`, 400),
      ]),
    );
  for (const f of r.allFields.filter((x) => x.type === "string" && x.values))
    out.push(
      ...block(`${T}: ${article(f.name)} ${f.name} outside its values is 400`, [
        `const b = await input${T}();`,
        `b.${f.name} = ${q(outside(f.values!))};`,
        status(`call("POST", ${q(path)}, b)`, 400),
      ]),
    );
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
  const out: string[] = [
    HEADER,
    `import { after, before, beforeEach, test } from "node:test";`,
    `import assert from "node:assert/strict";`,
    `import { once } from "node:events";`,
    `import type { Server } from "node:http";`,
    `import type { AddressInfo } from "node:net";`,
    `import { openDb, type Db } from "../src/db/client.ts";`,
    `import * as schema from "../src/db/schema.ts";`,
    `import { createApp } from "../src/server/app.ts";`,
    ...rulesImports(model),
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
    `before(async () => {`,
    `  db = await openDb();`,
    `  server = createApp(db).listen(0, "127.0.0.1");`,
    `  await once(server, "listening");`,
    `  base = \`http://127.0.0.1:\${(server.address() as AddressInfo).port}\`;`,
    `});`,
    ``,
    `after(async () => {`,
    `  server.close();`,
    `  await db.$client.close();`,
    `});`,
    ``,
    `// Every test starts on empty tables, so a unique field with few values (a boolean, a small integer range) never`,
    `// meets a row an earlier test left behind.`,
    `beforeEach(async () => {`,
    `  await db.$client.exec(${q(`TRUNCATE ${[...model.resources.map((r) => `"${tableSqlName(r.path)}"`), ...extraTables(model).map((t) => `"${t}"`)].join(", ")}`)});`,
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
    ...(model.auth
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
    `  assert.equal(r.status, 201, JSON.stringify(r.body));`,
    `  const row = r.body as Row;`,
    `  assert.equal(typeof row.id, "string");`,
    `  return row;`,
    `}`,
    ...model.resources.flatMap((r) => helpers(r, model)),
    ...rulesHelpers(model),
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
    ...model.resources.flatMap((r) => [...resourceTests(r), ...refTests(r, model), ...counterTests(r), ...rulesTests(r, model)]),
    ...jobTests(model),
  ];
  return `${out.join("\n")}\n`;
}
