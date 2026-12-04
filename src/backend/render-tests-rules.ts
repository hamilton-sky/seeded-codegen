// The generated tests of the business rules (spec.ts: stateMachine, readOnly, whileParent, computed, aggregates,
// owner and permissions, jobs and webhooks), appended to test/app.test.ts by render-tests.ts. Each test sets up only
// what the spec alone guarantees: a state reached through transitions with no guard and no effect (the custom code of
// an effect may need data the test cannot know), rows the test's own user created.
import type { ApiModel, ModelResource, ModelField, ModelTransition } from "../model/api-model";
import { hookMaySet, presenceType } from "../model/hook-sets";
import { decimalOf, scaleOf } from "../model/formats";
import { formulaFails, formulaFields, type Formula } from "../http/business";
import { tableConst } from "./names";
import { actionRule, ruleFor } from "./render-rules";
import { scenariosSetDb } from "./render-tests-constraints";

const q = (s: string): string => JSON.stringify(s);

function block(title: string, body: string[]): string[] {
  return [``, `test(${q(title)}, async () => {`, ...body.map((l) => `  ${l}`), `});`];
}

/** A transition the test may take: no guard (its children are unknown) and no effect (custom code). */
const plain = (t: ModelTransition): boolean => t.guards.length === 0 && !t.effect;

/** The shortest list of plain transitions from the initial state to `target`, or null when there is none. */
export function pathTo(r: ModelResource, target: string): ModelTransition[] | null {
  const sm = r.sm!;
  const seen = new Map<string, ModelTransition[]>([[sm.initial, []]]);
  const queue = [sm.initial];
  while (queue.length) {
    const s = queue.shift()!;
    if (s === target) return seen.get(s)!;
    for (const t of sm.transitions.filter((x) => plain(x) && x.from.includes(s))) {
      if (seen.has(t.to)) continue;
      seen.set(t.to, [...seen.get(s)!, t]);
      queue.push(t.to);
    }
  }
  return null;
}

/** The lines that move `row` (a variable) along `path`, each answering 200. */
const walk = (r: ModelResource, row: string, path: ModelTransition[]): string[] =>
  path.map((t) => `assert.equal((await call("POST", \`/${r.path}/\${${row}.id}/${t.name}\`)).status, 200, ${q(`${t.name} on the way`)});`);

/**
 * The state a ref's parent must be in for its child to be written, when whileParent leaves out the parent's initial
 * state (a rule like "assessments only while the claim is in review"): the first allowed state a plain path reaches,
 * else the first allowed state, which the tests then set in the database. Null when a new parent already allows it.
 */
export function heldState(model: ApiModel, f: ModelField): { parent: ModelResource; state: string; path: ModelTransition[] | null } | null {
  const wp = f.isRef?.whileParent;
  if (!wp) return null;
  const parent = model.resources.find((p) => p.name === f.isRef!.resource)!;
  if (!parent.sm || wp.states.includes(parent.sm.initial)) return null;
  const reached = wp.states.map((s) => ({ s, p: pathTo(parent, s) })).find((x) => x.p !== null);
  return reached ? { parent, state: reached.s, path: reached.p } : { parent, state: wp.states[0]!, path: null };
}

/** Per state, the plain path (or null) that heldState() asks of `parent` for any of its children, in spec order. */
export function heldStates(model: ApiModel, parent: ModelResource): Map<string, ModelTransition[] | null> {
  const out = new Map<string, ModelTransition[] | null>();
  for (const c of model.resources)
    for (const f of c.allFields) {
      const h = heldState(model, f);
      if (h && h.parent === parent && !out.has(h.state)) out.set(h.state, h.path);
    }
  return out;
}

/** The lines that move `row` into `state`: along the plain path, or set in the database when there is none. */
export function moveLines(r: ModelResource, row: string, state: string, path: ModelTransition[] | null): string[] {
  if (path) return walk(r, row, path);
  const table = `schema.${tableConst(r.path)}`;
  return [`await db.update(${table}).set({ ${r.sm!.field}: ${q(state)} }).where(eq(${table}.id, ${row}.id));`];
}

/** The call that makes the parent a child's `ref` field names: `make` itself, or make<Parent>In(state) when held. */
export function heldIn(model: ApiModel, child: ModelResource, ref: string, make: string): string {
  const h = heldState(model, child.allFields.find((f) => f.name === ref)!);
  return h ? `${make}In(${q(h.state)})` : `${make}()`;
}

/**
 * Whether a body's `f` (a ref) is passed to input<Child>() rather than set after it: when the parent runs a
 * beforeCreate hook. Such a hook may refuse a second parent under the same grandparents (one live application per
 * candidate per opening), so a test that names its own parent must not have input<Child>() make the shared one too.
 */
export const givenRef = (model: ApiModel, f: ModelField): boolean =>
  (model.resources.find((p) => p.name === f.isRef?.resource)?.hooks ?? []).includes("beforeCreate");

/** The lines that make the body `b` of a `child` whose ref field `ref` names `value`. */
export function bodyWith(model: ApiModel, child: ModelResource, ref: string, value: string): string[] {
  const f = child.allFields.find((x) => x.name === ref)!;
  return givenRef(model, f) ? [`const b = await input${child.name}({ ${ref}: ${value} });`] : [`const b = await input${child.name}();`, `b.${ref} = ${value};`];
}

/** What an aggregate answers with no children: a count and a sum are 0 (money: 0 at its scale, as text), the rest null. */
const emptyAggregate = (a: ModelResource["aggs"][number]): string =>
  a.op === "count" || a.op === "sum" ? (a.currency !== undefined ? JSON.stringify(decimalOf(0, scaleOf(a.currency))) : "0") : "null";

/** The JS expression of a formula over `row`: null when a field it uses is null. */
function formulaJs(f: Formula, row: string): string {
  switch (f.kind) {
    case "num":
      return String(f.value);
    case "field":
      return `(${row}.${f.name} as number)`;
    case "neg":
      return `(-${formulaJs(f.arg, row)})`;
    case "op":
      return `(${formulaJs(f.left, row)} ${f.op} ${formulaJs(f.right, row)})`;
  }
}

/**
 * The same over amounts, in minor units: an amount field is read as its decimal text times 10^scale, a whole-number
 * field as it is. Used for a money computed field, whose answer is the result as text at the scale.
 */
function formulaMoneyJs(f: Formula, row: string, moneyFields: Map<string, number>): string {
  switch (f.kind) {
    case "num":
      return String(f.value);
    case "field":
      return moneyFields.has(f.name) ? `Math.round(Number(${row}.${f.name} as string) * ${10 ** moneyFields.get(f.name)!})` : `(${row}.${f.name} as number)`;
    case "neg":
      return `(-${formulaMoneyJs(f.arg, row, moneyFields)})`;
    case "op":
      return `(${formulaMoneyJs(f.left, row, moneyFields)} ${f.op} ${formulaMoneyJs(f.right, row, moneyFields)})`;
  }
}

/** The message the TypeScript app answers a Postgres data exception with (backend-runtime/http.ts dbMessage). */
export const DATA_EXCEPTION = "A value is not valid for the database";

/**
 * Values of the client fields a computed field's formula uses that Postgres cannot work the field out from
 * (business.ts formulaFails), each inside its field's bounds: the first failing mix of 1, 0, -1 and each field's top
 * and bottom (the last field varying fastest). A field the client does not send keeps its default. Undefined when
 * no mix fails.
 */
export function unworkable(r: ModelResource, c: ModelField): Record<string, number> | undefined {
  const all = [...r.allFields, ...r.serverFields];
  const fieldType = (name: string): string => all.find((x) => x.name === name)!.type;
  const names = [...new Set(formulaFields(c.formula!))];
  const sent = r.allFields.filter((f) => names.includes(f.name));
  const fixed: Record<string, number | null> = {};
  for (const f of r.serverFields.filter((x) => names.includes(x.name))) fixed[f.name] = typeof f.default === "number" ? f.default : null;
  const candidates = sent.map((f) => {
    const [lo, hi] =
      f.type === "integer"
        ? [Math.ceil(Math.max(f.min ?? -2147483648, -2147483648)), Math.floor(Math.min(f.max ?? 2147483647, 2147483647))]
        : [f.min ?? -Number.MAX_VALUE, f.max ?? Number.MAX_VALUE];
    return [...new Set([1, 0, -1, hi, lo])].filter((v) => v >= lo && v <= hi);
  });
  const values: Record<string, number> = {};
  const search = (i: number): boolean => {
    if (i === sent.length) return formulaFails(c.formula!, { ...fixed, ...values }, fieldType, c.type === "integer" ? "integer" : "number");
    for (const v of candidates[i]!) {
      values[sent[i]!.name] = v;
      if (search(i + 1)) return true;
    }
    return false;
  };
  return search(0) ? values : undefined;
}

/** The helpers the rule tests need, after the CRUD helpers: who calls (with auth), a webhook receiver. */
export function rulesHelpers(model: ApiModel): string[] {
  const out: string[] = [];
  if (model.auth) {
    // Every call acts as the test's user, "u1", with a role the operation's rule names when it names one: the CRUD
    // tests then pass whatever the permissions, and the permission tests below call as someone else.
    const rules: Record<string, Record<string, string[]>> = {};
    for (const r of model.resources) {
      const ops: Record<string, string[]> = {};
      for (const op of ["create", "read", "update", "delete"] as const) {
        const rule = ruleFor(r, op);
        if (rule) ops[op] = rule;
      }
      for (const name of [...(r.sm?.transitions ?? []).map((t) => t.name), ...(r.actions ?? []).map((a) => a.name), ...r.counters.map((c) => c.action)]) {
        const rule = actionRule(r, name);
        if (rule) ops[`action:${name}`] = rule;
      }
      rules[r.path] = ops;
    }
    out.push(
      ``,
      `/** Per resource path, the rule of each operation (from the spec's permissions). */`,
      `const RULES: Record<string, Record<string, string[]>> = ${JSON.stringify(rules)};`,
      `const ROLES: string[] = ${JSON.stringify(model.auth.roles)};`,
      ``,
      `/** The test's user for a request: "u1", with the first role the operation's rule names (none when it names none). */`,
      `function userFor(method: string, path: string): Record<string, string> {`,
      `  const [resource, id, action] = path.split("?")[0]!.split("/").filter(Boolean);`,
      `  const rules = RULES[resource ?? ""] ?? {};`,
      `  const op = method === "POST" ? (id === undefined ? "create" : \`action:\${action}\`) : method === "GET" ? "read" : method === "DELETE" ? "delete" : "update";`,
      `  const role = (rules[op] ?? []).find((w) => ROLES.includes(w));`,
      `  return role === undefined ? { "x-user-id": "u1" } : { "x-user-id": "u1", "x-user-role": role };`,
      `}`,
    );
  }
  if (model.webhooks.length) {
    out.push(
      ``,
      `/** A local webhook receiver: every POST it got, with its headers and body. */`,
      `async function receiver(): Promise<{ url: string; got: { headers: Record<string, string | string[] | undefined>; body: string }[]; close: () => void }> {`,
      `  const got: { headers: Record<string, string | string[] | undefined>; body: string }[] = [];`,
      `  const s = createServer((req, res) => {`,
      `    let body = "";`,
      `    req.on("data", (c: Buffer) => (body += c.toString()));`,
      `    req.on("end", () => {`,
      `      got.push({ headers: req.headers, body });`,
      `      res.writeHead(204).end();`,
      `    });`,
      `  });`,
      `  s.listen(0, "127.0.0.1");`,
      `  await once(s, "listening");`,
      `  return { url: \`http://127.0.0.1:\${(s.address() as AddressInfo).port}/hook\`, got, close: () => s.close() };`,
      `}`,
    );
  }
  return out;
}

/** The imports the rule tests add to test/app.test.ts. */
export function rulesImports(model: ApiModel): string[] {
  const out: string[] = [];
  if (model.webhooks.length) out.push(`import { createHmac } from "node:crypto";`, `import { createServer } from "node:http";`, `import { deliverWebhooks } from "../src/server/events.ts";`);
  const routers = model.jobs.filter((j) => j.transition).length ? [`import { JOBS } from "../src/server/jobs.ts";`] : [];
  const setsState = model.resources.some((r) => r.allFields.some((f) => f.isRef?.whileParent && ((f.isRef.whileParent.operations ?? ["create"]).includes("create") || heldState(model, f)?.path === null)));
  return [...out, ...routers, ...(setsState || scenariosSetDb(model) ? [`import { eq } from "drizzle-orm";`] : [])];
}

/** Tables the rule tests write besides the resources' (truncated before each test). */
export const extraTables = (model: ApiModel): string[] => [...model.resources.flatMap((r) => r.joins.map((j) => j.table)), ...(model.webhooks.length ? ["codegen_webhook_outbox"] : []), ...(model.resources.some((r) => r.number !== undefined) ? ["codegen_number_sequences"] : [])];

/** The tests of one resource's rules. */
export function rulesTests(r: ModelResource, model: ApiModel): string[] {
  const T = r.name;
  const path = `/${r.path}`;
  const table = `schema.${tableConst(r.path)}`;
  const out: string[] = [];
  const sm = r.sm;

  // Server-set fields: a valid value sent on create is ignored.
  for (const f of r.serverFields.filter((x) => x.server === "state" || x.server === "readOnly")) {
    const start = f.server === "state" ? sm!.initial : f.default;
    let other: unknown;
    if (f.values) other = f.values.find((v) => v !== start);
    else if (f.type === "boolean") other = !start;
    else if (f.type === "string") other = `${String(start ?? "")}-sent`;
    else if (typeof start === "number" && (f.max === undefined || start + 1 <= f.max)) other = start + 1;
    if (other === undefined) continue;
    out.push(
      ...block(`${T}: ${f.name} is set by the server: ${/^[aeiou]/i.test(f.name) ? "an" : "a"} ${f.name} sent on create is ignored`, [
        `const b = await input${T}();`,
        `b.${f.name} = ${JSON.stringify(other)};`,
        `const row = await post(${q(path)}, b);`,
        ...(hookMaySet(r, f)
          ? [
              `// A hook of ${r.name} may set ${f.name}, so only that it is there and its type are asserted.`,
              `assert.ok(${JSON.stringify(f.name)} in row);`,
              start === undefined || start === null ? `assert.ok(row.${f.name} === null || typeof row.${f.name} === ${q(presenceType(f))});` : `assert.equal(typeof row.${f.name}, ${q(presenceType(f))});`,
            ]
          : [`assert.equal(row.${f.name}, ${JSON.stringify(start ?? null)});`]),
      ]),
    );
  }

  if (sm && r.operations.includes("get")) {
    for (const t of sm.transitions) {
      const route = (row: string) => `\`${path}/\${${row}.id}/${t.name}\``;
      // From a state outside `from`, reached by plain transitions.
      const outside = sm.states.filter((s) => !t.from.includes(s)).map((s) => ({ s, p: pathTo(r, s) })).find((x) => x.p !== null);
      if (outside)
        out.push(
          ...block(`${T}: ${t.name} from ${outside.s} is 409 and leaves the row as it was`, [
            `const row = await make${T}();`,
            ...walk(r, "row", outside.p!),
            `const r = await call("POST", ${route("row")});`,
            `assert.equal(r.status, 409, JSON.stringify(r.body));`,
            `assert.equal(typeof (r.body as { error?: unknown }).error, "string");`,
            `assert.equal((await db.select().from(${table})).find((x) => x.id === row.id)?.${sm.field}, ${q(outside.s)});`,
          ]),
        );
      const inside = t.from.map((s) => ({ s, p: pathTo(r, s) })).find((x) => x.p !== null);
      if (inside && plain(t))
        out.push(
          ...block(`${T}: ${t.name} moves ${inside.s} to ${t.to}`, [
            `const row = await make${T}();`,
            ...walk(r, "row", inside.p!),
            `const r = await call("POST", ${route("row")});`,
            `assert.equal(r.status, 200, JSON.stringify(r.body));`,
            `assert.equal((r.body as Row).${sm.field}, ${q(t.to)});`,
            `assert.equal((r.body as Row).id, row.id);`,
          ]),
        );
      // A guard needing at least one child, on a row that has none.
      const needsChild = t.guards.find((g) => (g.min ?? 0) >= 1);
      if (inside && needsChild)
        out.push(
          ...block(`${T}: ${t.name} with no ${needsChild.child} is 409`, [
            `const row = await make${T}();`,
            ...walk(r, "row", inside.p!),
            `const r = await call("POST", ${route("row")});`,
            `assert.equal(r.status, 409, JSON.stringify(r.body));`,
            `assert.equal((await db.select().from(${table})).find((x) => x.id === row.id)?.${sm.field}, ${q(inside.s)});`,
          ]),
        );
      out.push(...block(`${T}: ${t.name} on an unknown id is 404`, [`assert.equal((await call("POST", ${q(`${path}/missing/${t.name}`)})).status, 404);`]));
    }
    if (sm.editable && r.operations.includes("update")) {
      const moves = new Set(sm.transitions.filter((t) => t.from.includes(sm.initial)).map((t) => t.to));
      const refused = sm.states.find((s) => s !== sm.initial && !moves.has(s));
      if (refused !== undefined)
        out.push(
          ...block(`${T}: PATCH moving ${sm.field} from ${sm.initial} to ${refused} is 409, and nothing changes`, [
            `const row = await make${T}();`,
            `const r = await call("PATCH", \`${path}/\${row.id}\`, { ${sm.field}: ${q(refused)} });`,
            `assert.equal(r.status, 409, JSON.stringify(r.body));`,
            `assert.equal((await db.select().from(${table})).find((x) => x.id === row.id)?.${sm.field}, ${q(sm.initial)});`,
          ]),
        );
      const allowed = sm.transitions.find((t) => t.from.includes(sm.initial) && plain(t) && t.to !== sm.initial);
      if (allowed)
        out.push(
          ...block(`${T}: PATCH may move ${sm.field} along ${allowed.name}, or send the ${sm.field} it has`, [
            `const row = await make${T}();`,
            `assert.equal((await call("PATCH", \`${path}/\${row.id}\`, { ${sm.field}: ${q(sm.initial)} })).status, 200);`,
            `const r = await call("PATCH", \`${path}/\${row.id}\`, { ${sm.field}: ${q(allowed.to)} });`,
            `assert.equal(r.status, 200, JSON.stringify(r.body));`,
            `assert.equal((r.body as Row).${sm.field}, ${q(allowed.to)});`,
          ]),
        );
    }
  }

  // whileParent: a parent moved out of the allowed states refuses new children.
  for (const f of r.allFields.filter((x) => x.isRef?.whileParent)) {
    const ref = f.isRef!;
    const wp = ref.whileParent!;
    if (!(wp.operations ?? ["create"]).includes("create")) continue;
    const parent = model.resources.find((p) => p.name === ref.resource)!;
    const outside = parent.sm!.states.filter((s) => !wp.states.includes(s));
    if (!outside.length) continue;
    // A plain path through the API when there is one; else the state is set in the database (a guard or an effect
    // stands in the way, and this test is about the child's rule, not the parent's).
    const blocked = outside.map((s) => ({ s, p: pathTo(parent, s) })).find((x) => x.p !== null) ?? { s: outside[0]!, p: null };
    const parentTable = `schema.${tableConst(parent.path)}`;
    out.push(
      ...block(`${T}: adding one to a ${parent.name} that is ${blocked.s} is 409, and nothing is stored`, [
        `const parent = await make${parent.name}();`,
        ...(blocked.p
          ? walk(parent, "parent", blocked.p)
          : [`await db.update(${parentTable}).set({ ${parent.sm!.field}: ${q(blocked.s)} }).where(eq(${parentTable}.id, parent.id));`]),
        ...bodyWith(model, r, f.name, "parent.id"),
        `const before = (await db.select().from(${table})).length;`,
        `const r = await call("POST", ${q(path)}, b);`,
        `assert.equal(r.status, 409, JSON.stringify(r.body));`,
        `assert.equal((await db.select().from(${table})).length, before);`,
      ]),
    );
  }

  // Computed fields: the stored value is the formula over the row.
  for (const c of r.serverFields.filter((x) => x.formula)) {
    if (c.type === "money") {
      // A money formula is whole minor units: the stored answer is its result as text at the currency's scale.
      const scale = scaleOf(c.currency ?? "EUR");
      const amounts = new Map(r.allFields.filter((x) => x.type === "money").map((x) => [x.name, scaleOf(x.currency ?? "EUR")]));
      out.push(
        ...block(`${T}: ${c.name} is worked out from the row`, [
          `const row = await make${T}();`,
          `const want = ${formulaMoneyJs(c.formula!, "row", amounts)};`,
          `assert.equal(row.${c.name}, (want / ${10 ** scale}).toFixed(${scale}), \`${c.name} is \${String(row.${c.name})}, the formula gives \${want} minor units\`);`,
        ]),
      );
      continue;
    }
    out.push(
      ...block(`${T}: ${c.name} is worked out from the row`, [
        `const row = await make${T}();`,
        `const want = ${formulaJs(c.formula!, "row")};`,
        `assert.ok(typeof row.${c.name} === "number" && Math.abs(row.${c.name} - want) < 1e-9, \`${c.name} is \${String(row.${c.name})}, the formula gives \${want}\`);`,
      ]),
    );
    // Values the database cannot work the field out from (a division by zero, a value outside its type): 400.
    const bad = unworkable(r, c);
    if (bad)
      out.push(
        ...block(`${T}: a POST whose ${c.name} cannot be worked out is 400`, [
          `const b = await input${T}();`,
          ...Object.entries(bad).map(([k, v]) => `b.${k} = ${JSON.stringify(v)};`),
          `const r = await call("POST", ${q(path)}, b);`,
          `assert.equal(r.status, 400, JSON.stringify(r.body));`,
          `assert.deepEqual(r.body, { error: ${q(DATA_EXCEPTION)} });`,
        ]),
      );
  }

  // Aggregates: a row with no children has count and sum 0, min, max and avg null.
  if (r.aggs.length && r.operations.includes("get"))
    out.push(
      ...block(`${T}: with no children, ${r.aggs.map((a) => a.name).join(", ")} ${r.aggs.length > 1 ? "are" : "is"} empty`, [
        `const row = await make${T}();`,
        ...r.aggs.map((a) => `assert.equal(row.${a.name}, ${emptyAggregate(a)});`),
        `const r = await call("GET", \`${path}/\${row.id}\`);`,
        ...r.aggs.map((a) => `assert.equal((r.body as Row).${a.name}, ${emptyAggregate(a)});`),
      ]),
    );
  // Aggregates over every child: one child with the sample values counts.
  for (const a of r.aggs.filter((x) => x.op === "count" && !x.where)) {
    const child = model.resources.find((x) => x.name === a.child)!;
    if (!r.operations.includes("get")) continue;
    out.push(
      ...block(`${T}: ${a.name} counts its ${child.path}`, [
        `const parent = await ${heldIn(model, child, a.ref, `make${T}`)};`,
        ...bodyWith(model, child, a.ref, "parent.id"),
        `await post(${q(`/${child.path}`)}, b);`,
        `const r = await call("GET", \`${path}/\${parent.id}\`);`,
        `assert.equal((r.body as Row).${a.name}, 1);`,
      ]),
    );
  }

  // Ownership and permissions.
  if (model.auth) {
    const anyone = (op: "create" | "read" | "update" | "delete"): boolean => {
      const rule = ruleFor(r, op);
      return rule === undefined || rule.includes("anyone");
    };
    if (!anyone("create") || r.owner)
      out.push(...block(`${T}: create with no user is 401`, [`const r = await callAs({}, "POST", ${q(path)}, await input${T}());`, `assert.equal(r.status, 401, JSON.stringify(r.body));`]));
    if (r.owner)
      out.push(...block(`${T}: the row's ${r.owner} is the user who created it, whatever the body says`, [`const b = await input${T}();`, `b.${r.owner} = "someone-else";`, `const row = await post(${q(path)}, b);`, `assert.equal(row.${r.owner}, "u1");`]));
    const read = ruleFor(r, "read");
    const strangerReads = read === undefined || read.includes("anyone") || read.includes("user");
    if (r.owner && read && !strangerReads && r.operations.includes("get")) {
      out.push(
        ...block(`${T}: another user without a role cannot see the row: 404, and it is not in their list`, [
          `const row = await make${T}();`,
          `assert.equal((await callAs({ "x-user-id": "u2" }, "GET", \`${path}/\${row.id}\`)).status, 404);`,
          ...(r.operations.includes("list") && read.includes("owner")
            ? [
                `const list = await callAs({ "x-user-id": "u2" }, "GET", ${q(path)});`,
                `assert.equal(list.status, 200);`,
                `const items = (Array.isArray(list.body) ? list.body : (list.body as { items: Row[] }).items) as Row[];`,
                `assert.equal(items.some((x) => x.id === row.id), false);`,
              ]
            : []),
        ]),
      );
    }
    const del = ruleFor(r, "delete");
    if (r.operations.includes("delete") && del && !del.includes("anyone") && !del.includes("user") && strangerReads)
      out.push(...block(`${T}: another user without a role cannot delete the row: 403`, [`const row = await make${T}();`, `assert.equal((await callAs({ "x-user-id": "u2" }, "DELETE", \`${path}/\${row.id}\`)).status, 403);`]));
    if (!anyone("read") && r.operations.includes("list"))
      out.push(...block(`${T}: the list with no user is 401`, [`assert.equal((await callAs({}, "GET", ${q(path)})).status, 401);`]));
  }

  // Webhooks: a created row's event is delivered, signed; a failed attempt waits before the next.
  const listening = model.webhooks.filter((w) => w.events.includes(`${T}.created`));
  if (listening.length) {
    const env = model.webhooks.map((w) => `${w.urlEnv}: hook.url`).join(", ");
    out.push(
      ...block(`${T}: ${T}.created reaches ${listening.map((w) => w.name).join(", ")}, signed with WEBHOOK_SECRET; a failed attempt is retried later`, [
        `const hook = await receiver();`,
        `try {`,
        `  const row = await make${T}();`,
        `  const env = { ${env}, WEBHOOK_SECRET: "s3cret" };`,
        `  assert.equal((await deliverWebhooks(db, { env })).failed, 0);`,
        `  const sent = hook.got.filter((x) => { const b = JSON.parse(x.body) as { event: string; row: Row }; return b.event === ${q(`${T}.created`)} && b.row.id === row.id; });`,
        `  assert.equal(sent.length, ${listening.length});`,
        `  assert.equal(sent[0]!.headers["x-webhook-signature"], \`sha256=\${createHmac("sha256", "s3cret").update(sent[0]!.body).digest("hex")}\`);`,
        `  assert.deepEqual(await deliverWebhooks(db, { env }), { delivered: 0, failed: 0 }, "a delivered event is not sent again");`,
        `  await make${T}();`,
        `  assert.ok((await deliverWebhooks(db, { env: {} })).failed >= 1, "no URL set counts a failed attempt");`,
        `  assert.equal((await deliverWebhooks(db, { env })).delivered, 0, "and waits before the next");`,
        `  assert.ok((await deliverWebhooks(db, { env, now: new Date(Date.now() + 60_000) })).delivered >= 1);`,
        `} finally {`,
        `  hook.close();`,
        `}`,
      ]),
    );
  }
  return out;
}

/** The tests of the scheduled transition jobs: with nothing due, a run moves nothing. */
export function jobTests(model: ApiModel): string[] {
  const out: string[] = [];
  for (const j of model.jobs.filter((x) => x.transition))
    out.push(
      ...block(`job ${j.name}: with no row due, a run moves nothing`, [
        `const job = JOBS.find((x) => x.name === ${q(j.name)});`,
        `assert.ok(job);`,
        `assert.equal(await job.run(db), 0);`,
      ]),
    );
  return out;
}
