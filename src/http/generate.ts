// v2 generator: ApiSpec -> typed model -> a zero-dependency Node HTTP server (server.ts) and tests (app.test.ts)
// rendered from the same model. The runtime (router, body parsing, errors) is a hand-written stamp;
// everything per resource is generated as plain straight-line code.
import { type Formula, parseFormula } from "./business";
import type { Aggregate, ApiSpec, Auth, Field, Guard, Job, Ref, Resource, Transition, Webhook } from "./spec";

// ---------- 1. The model ----------
/**
 * `server` marks a column no client writes (house stack): "readOnly" (a readOnly field), "state" (a stateMachine's
 * field), "owner" (set from the caller) or "computed" (worked out by the database from `formula`).
 */
type ModelField = Field & { required: boolean; isRef?: Ref; server?: "readOnly" | "state" | "owner" | "computed"; formula?: Formula };
/** A guard or aggregate's children: the child resource and its ref field to this resource. */
type ChildLink = { child: string; field: string };
export type ModelTransition = Omit<Transition, "guards"> & { guards: (Guard & ChildLink)[] };
export type ModelStateMachine = { field: string; initial: string; states: string[]; editable: boolean; transitions: ModelTransition[] };
type ModelResource = Resource & {
  /** The fields a client sends: the spec's fields (but server-set ones) and the ref fields. */
  allFields: ModelField[];
  /** The columns no client writes: readOnly fields, the state field, the owner field and computed fields. */
  serverFields: ModelField[];
  store: string;
  children: { child: string; ref: Ref }[];
  sm?: ModelStateMachine;
  /** Each aggregate with its child resource (`child`) and the child's ref field to this resource (`ref`). */
  aggs: (Aggregate & { child: string; ref: string })[];
};
export type ApiModel = { resources: ModelResource[]; auth?: Auth; jobs: Job[]; webhooks: Webhook[] };

const camel = (s: string) => `${s[0]!.toLowerCase()}${s.slice(1)}`;

/** The one ref field of resource `child` that points at `parent` (validateHouseSpec makes sure there is exactly one). */
const refField = (byName: Map<string, Resource>, child: string, parent: string): string => byName.get(child)!.refs.find((r) => r.resource === parent)!.field;

/** Fill the gaps (ref fields become fields, children are linked) and order parents before children. */
export function buildApiModel(spec: ApiSpec): ApiModel {
  const byName = new Map(spec.resources.map((r) => [r.name, r]));
  const ordered: Resource[] = [];
  const seen = new Set<string>();
  const visit = (r: Resource) => {
    if (seen.has(r.name)) return;
    seen.add(r.name);
    for (const ref of r.refs) visit(byName.get(ref.resource)!);
    ordered.push(r);
  };
  spec.resources.forEach(visit);
  const resources: ModelResource[] = ordered.map((r) => {
    const stateField = r.stateMachine?.field;
    const serverOf = (f: Field): ModelField["server"] => (f.name === stateField ? "state" : f.readOnly ? "readOnly" : undefined);
    const sm = r.stateMachine;
    const smField = sm ? r.fields.find((f) => f.name === sm.field) : undefined;
    return {
      ...r,
      allFields: [
        ...r.fields.filter((f) => !serverOf(f)).map((f) => ({ ...f, required: !f.optional && f.default === undefined })),
        ...r.refs.map((ref) => ({ name: ref.field, type: "string" as const, required: true, isRef: ref })),
      ],
      serverFields: [
        ...r.fields.filter((f) => serverOf(f)).map((f) => ({ ...f, required: false, server: serverOf(f) })),
        ...(r.owner ? [{ name: r.owner, type: "string" as const, required: false, server: "owner" as const }] : []),
        ...(r.computed ?? []).map((c) => ({ name: c.name, type: c.type, optional: true, required: false, server: "computed" as const, formula: parseFormula(c.formula) as Formula })),
      ],
      store: `${camel(r.name)}Rows`,
      children: [],
      sm:
        sm && smField
          ? {
              field: sm.field,
              initial: String(smField.default),
              states: smField.values ?? [],
              editable: sm.editable === true,
              transitions: sm.transitions.map((t) => ({
                ...t,
                guards: (t.guards ?? []).map((g) => ({ ...g, child: g.children, field: refField(byName, g.children, r.name) })),
              })),
            }
          : undefined,
      aggs: (r.aggregates ?? []).map((a) => ({ ...a, child: a.children, ref: refField(byName, a.children, r.name) })),
    };
  });
  for (const r of resources)
    for (const ref of r.refs) resources.find((p) => p.name === ref.resource)!.children.push({ child: r.name, ref });
  return { resources, auth: spec.auth, jobs: spec.jobs ?? [], webhooks: spec.webhooks ?? [] };
}

// ---------- 2. The runtime stamp (hand-written once, tested by every generated project) ----------
const RUNTIME = `import http from "node:http";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";

type Json = string | number | boolean | null | Json[] | { [k: string]: Json };
type Body = Record<string, unknown>;
type Ctx = { params: Record<string, string>; query: URLSearchParams; body: Body };
type Result = [number, Json?];
type Handler = (ctx: Ctx) => Result;

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
const bad = (m: string): never => { throw new HttpError(400, m); };
const notFound = (): never => { throw new HttpError(404, "not found"); };
const conflict = (m: string): never => { throw new HttpError(409, m); };
const newId = (): string => randomUUID();
const isEmail = (v: string): boolean => /^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(v);
const has = (b: Body, k: string): boolean => Object.prototype.hasOwnProperty.call(b, k);

function checkString(b: Body, k: string, blankOk: boolean): string {
  const v = b[k];
  if (typeof v !== "string") return bad(\`\${k} must be a string\`);
  if (!blankOk && v.trim() === "") return bad(\`\${k} must not be blank\`);
  return v;
}
function checkNumber(b: Body, k: string, integer: boolean, min?: number, max?: number): number {
  const v = b[k];
  if (typeof v !== "number" || !Number.isFinite(v)) return bad(\`\${k} must be a number\`);
  if (integer && !Number.isInteger(v)) return bad(\`\${k} must be an integer\`);
  if (min !== undefined && v < min) return bad(\`\${k} must be at least \${min}\`);
  if (max !== undefined && v > max) return bad(\`\${k} must be at most \${max}\`);
  return v;
}
function checkBoolean(b: Body, k: string): boolean {
  const v = b[k];
  if (typeof v !== "boolean") return bad(\`\${k} must be true or false\`);
  return v;
}
function pageParams(q: URLSearchParams, defaultLimit: number, maxLimit: number): { limit: number; offset: number } {
  const int = (k: string, d: number): number => {
    const v = q.get(k);
    if (v === null) return d;
    if (!/^\\d+$/.test(v)) return bad(\`\${k} must be a non-negative integer\`);
    return Number(v);
  };
  const limit = int("limit", defaultLimit);
  if (limit > maxLimit) bad(\`limit must be at most \${maxLimit}\`);
  return { limit, offset: int("offset", 0) };
}
function matches(row: object, q: URLSearchParams, filters: string[]): boolean {
  const r = row as Record<string, unknown>;
  return filters.every((f) => !q.has(f) || String(r[f]) === q.get(f));
}

const routes: { method: string; pattern: RegExp; handler: Handler }[] = [];
function route(method: string, path: string, handler: Handler): void {
  routes.push({ method, pattern: new RegExp("^" + path.replace(/:(\\w+)/g, "(?<$1>[^/]+)") + "$"), handler });
}

export function createApp(): http.Server {
  return http.createServer(async (req, res) => {
    const send = (status: number, body?: Json) => {
      res.writeHead(status, body === undefined ? {} : { "content-type": "application/json" });
      res.end(body === undefined ? undefined : JSON.stringify(body));
    };
    try {
      const url = new URL(req.url ?? "/", "http://localhost");
      let raw = "";
      for await (const chunk of req) raw += chunk;
      let body: unknown = {};
      if (raw) { try { body = JSON.parse(raw); } catch { bad("body must be JSON"); } }
      if (body === null || typeof body !== "object" || Array.isArray(body)) bad("body must be a JSON object");
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = url.pathname.match(r.pattern);
        if (!m) continue;
        const [status, out] = r.handler({ params: { ...m.groups }, query: url.searchParams, body: body as Body });
        return send(status, out);
      }
      send(404, { error: "not found" });
    } catch (e) {
      if (e instanceof HttpError) send(e.status, { error: e.message });
      else send(500, { error: "internal error" });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  createApp().listen(Number(process.env.PORT ?? 3000));
}
`;

// ---------- 3. Render per resource ----------
const tsType = (f: ModelField) => (f.type === "integer" ? "number" : f.type);

function checkExpr(f: ModelField): string {
  const k = JSON.stringify(f.name);
  switch (f.type) {
    case "string": {
      const s = `checkString(body, ${k}, ${!f.required})`;
      return f.format === "email" ? `(isEmail(${s}) ? body[${k}] as string : bad(${JSON.stringify(`${f.name} must be an email`)}))` : s;
    }
    case "number":
    case "integer":
      return `checkNumber(body, ${k}, ${f.type === "integer"}, ${f.min ?? "undefined"}, ${f.max ?? "undefined"})`;
    case "boolean":
      return `checkBoolean(body, ${k})`;
  }
}

function renderResource(r: ModelResource, model: ApiModel): string {
  const T = r.name;
  const base = `/${r.path}`;
  const out: string[] = [];
  out.push(`// ---------- ${T} ----------`);
  out.push(`export interface ${T} {`, `  id: string;`, ...r.allFields.map((f) => `  ${f.name}${f.required || f.default !== undefined ? "" : "?"}: ${tsType(f)};`), `}`);
  out.push(`const ${r.store} = new Map<string, ${T}>();`);

  // validate(body, mode, self): returns the fields to write.
  const lines: string[] = [];
  const uniques: string[] = []; // run after every field is validated, so a bad request is 400 before it is 409
  for (const f of r.allFields) {
    const k = JSON.stringify(f.name);
    const set = `out.${f.name} = ${checkExpr(f)};`;
    const extra: string[] = [];
    if (f.isRef) {
      const parent = model.resources.find((p) => p.name === f.isRef!.resource)!;
      extra.push(`if (!${parent.store}.has(out.${f.name}!)) bad(${JSON.stringify(`${f.name} does not match an existing ${parent.name}`)});`);
    }
    if (f.unique)
      uniques.push(`  if (out.${f.name} !== undefined) for (const other of ${r.store}.values()) if (other.id !== self?.id && other.${f.name} === out.${f.name}) conflict(${JSON.stringify(`${f.name} must be unique`)});`);
    const onPresent = [set, ...extra].join(" ");
    lines.push(`  if (has(body, ${k})) {`);
    if (f.immutable) lines.push(`    if (mode !== "create") bad(${JSON.stringify(`${f.name} cannot be changed`)});`);
    lines.push(`    ${onPresent}`);
    lines.push(`  } else if (mode === "create") {`);
    lines.push(
      f.default !== undefined
        ? `    out.${f.name} = ${JSON.stringify(f.default)};`
        : f.required
          ? `    bad(${JSON.stringify(`${f.name} is required`)});`
          : `    // optional`,
    );
    if (f.required || f.default !== undefined) {
      lines.push(`  } else if (mode === "replace"${f.immutable ? " && false" : ""}) {`);
      lines.push(`    bad(${JSON.stringify(`${f.name} is required`)});`);
    } else {
      lines.push(`  } else if (mode === "replace") {`);
      lines.push(`    clear.push(${k});`);
    }
    lines.push(`  }`);
  }
  out.push(
    `function validate${T}(body: Body, mode: "create" | "replace" | "update", self?: ${T}): { out: Partial<${T}>; clear: (keyof ${T})[] } {`,
    `  const out: Partial<${T}> = {};`,
    `  const clear: (keyof ${T})[] = [];`,
    ...lines,
    ...uniques,
    `  return { out, clear };`,
    `}`,
  );
  out.push(`const get${T} = (id: string): ${T} => ${r.store}.get(id) ?? notFound();`);
  const ops = new Set(r.operations);
  const json = (v: string) => `${v} as unknown as Json`;

  out.push(`route("POST", ${JSON.stringify(base)}, ({ body }) => {`, `  const { out } = validate${T}(body, "create");`, `  const row = { ...out, id: newId() } as ${T};`, `  ${r.store}.set(row.id, row);`, `  return [201, ${json("row")}];`, `});`);
  if (ops.has("list")) {
    const sort = r.sort
      ? `rows.sort((a, b) => ${r.sort.caseInsensitive ? `String(a.${r.sort.field}).toLowerCase().localeCompare(String(b.${r.sort.field}).toLowerCase())` : `String(a.${r.sort.field}).localeCompare(String(b.${r.sort.field}))`});`
      : "";
    const page = r.paginate
      ? [`  const { limit, offset } = pageParams(query, ${r.paginate.defaultLimit}, ${r.paginate.maxLimit});`, `  return [200, { items: ${json("rows.slice(offset, offset + limit)")}, total: rows.length }];`]
      : [`  return [200, ${json("rows")}];`];
    out.push(`route("GET", ${JSON.stringify(base)}, ({ query }) => {`, `  const rows = [...${r.store}.values()].filter((row) => matches(row, query, ${JSON.stringify(r.filters)}));`, sort ? `  ${sort}` : "", ...page, `});`);
  }
  if (ops.has("get")) out.push(`route("GET", ${JSON.stringify(`${base}/:id`)}, ({ params }) => [200, ${json(`get${T}(params.id!)`)}]);`);
  if (ops.has("replace"))
    out.push(`route("PUT", ${JSON.stringify(`${base}/:id`)}, ({ params, body }) => {`, `  const row = get${T}(params.id!);`, `  const { out, clear } = validate${T}(body, "replace", row);`, `  for (const k of clear) delete row[k];`, `  Object.assign(row, out);`, `  return [200, ${json("row")}];`, `});`);
  if (ops.has("update"))
    out.push(`route("PATCH", ${JSON.stringify(`${base}/:id`)}, ({ params, body }) => {`, `  const row = get${T}(params.id!);`, `  const { out } = validate${T}(body, "update", row);`, `  Object.assign(row, out);`, `  return [200, ${json("row")}];`, `});`);
  if (ops.has("delete")) {
    const guards = r.children.map(({ child, ref }) => {
      const c = model.resources.find((x) => x.name === child)!;
      return ref.onDelete === "restrict"
        ? `  for (const c of ${c.store}.values()) if (c.${ref.field} === row.id) conflict(${JSON.stringify(`${T} still has ${c.path}`)});`
        : `  for (const c of [...${c.store}.values()]) if (c.${ref.field} === row.id) ${c.store}.delete(c.id);`;
    });
    // Restrict checks run before any cascade deletes.
    guards.sort((a, b) => Number(b.includes("conflict")) - Number(a.includes("conflict")));
    out.push(`route("DELETE", ${JSON.stringify(`${base}/:id`)}, ({ params }) => {`, `  const row = get${T}(params.id!);`, ...guards, `  ${r.store}.delete(row.id);`, `  return [204];`, `});`);
  }
  for (const ref of r.refs.filter((x) => x.nestedList)) {
    const parent = model.resources.find((p) => p.name === ref.resource)!;
    out.push(`route("GET", ${JSON.stringify(`/${parent.path}/:id/${r.path}`)}, ({ params }) => {`, `  const parent = get${parent.name}(params.id!);`, `  return [200, ${json(`[...${r.store}.values()].filter((row) => row.${ref.field} === parent.id)`)}];`, `});`);
  }
  for (const c of r.counters) {
    const f = r.allFields.find((x) => x.name === c.field)!;
    const floor = c.floor ?? f.min;
    const ceiling = c.ceiling ?? f.max;
    out.push(
      `route("POST", ${JSON.stringify(`${base}/:id/${c.action}`)}, ({ params, body }) => {`,
      `  const row = get${T}(params.id!);`,
      `  const delta = body[${JSON.stringify(c.input)}];`,
      `  if (typeof delta !== "number" || !Number.isInteger(delta)) bad(${JSON.stringify(`${c.input} must be an integer`)});`,
      `  const next = (row.${c.field} ?? 0) + (delta as number);`,
      floor !== undefined ? `  if (next < ${floor}) conflict(${JSON.stringify(`${c.field} cannot go below ${floor}`)});` : "",
      ceiling !== undefined ? `  if (next > ${ceiling}) conflict(${JSON.stringify(`${c.field} cannot go above ${ceiling}`)});` : "",
      `  row.${c.field} = next;`,
      `  return [200, ${json("row")}];`,
      `});`,
    );
  }
  return out.filter((l) => l !== "").join("\n");
}

// ---------- 4. Tests from the same model ----------
let counter = 0;
function sampleValue(f: ModelField, n: number): string {
  switch (f.type) {
    case "string":
      return f.format === "email" ? JSON.stringify(`user${n}@example.com`) : JSON.stringify(`${f.name}-${n}`);
    case "boolean":
      return "true";
    default: {
      let v = f.min ?? 1;
      if (f.max !== undefined && v > f.max) v = f.max;
      return String(v);
    }
  }
}

function renderTests(model: ApiModel): string {
  counter = 0;
  const parts: string[] = [];
  // A helper per resource that creates a valid row (creating parents first).
  for (const r of model.resources) {
    const props = r.allFields
      .filter((f) => !f.isRef)
      .map((f) => `${f.name}: ${f.unique || f.type === "string" ? sampleValue(f, 0).replace(/0(@|"$)/, "${n}$1").replace(/^"/, "`").replace(/"$/, "`") : sampleValue(f, 0)}`);
    const refs = r.allFields.filter((f) => f.isRef).map((f) => `${f.name}: (await make${f.isRef!.resource}()).id`);
    parts.push(
      `async function make${r.name}(): Promise<{ id: string } & Record<string, unknown>> {`,
      `  const n = ++seq;`,
      `  const r = await call("POST", "/${r.path}", { ${[...props, ...refs].join(", ")} });`,
      `  assert.equal(r.status, 201, JSON.stringify(r.body));`,
      `  return r.body;`,
      `}`,
    );
  }
  for (const r of model.resources) {
    const ops = new Set(r.operations);
    const t: string[] = [];
    t.push(`  const row = await make${r.name}();`);
    if (ops.has("get")) t.push(`  assert.deepEqual((await call("GET", \`/${r.path}/\${row.id}\`)).body, row);`, `  assert.equal((await call("GET", "/${r.path}/missing")).status, 404);`);
    if (ops.has("list")) t.push(`  const list = (await call("GET", "/${r.path}${r.paginate ? `?limit=${r.paginate.maxLimit}` : ""}")).body;`, `  assert.ok((${r.paginate ? "list.items" : "list"} as { id: string }[]).some((x) => x.id === row.id));`);
    for (const f of r.allFields.filter((x) => x.required)) {
      t.push(`  { const b = { ...row } as Record<string, unknown>; delete b.id; delete b.${f.name}; assert.equal((await call("POST", "/${r.path}", b)).status, 400, "missing ${f.name}"); }`);
    }
    for (const f of r.allFields.filter((x) => x.unique))
      t.push(`  { const b = { ...row } as Record<string, unknown>; delete b.id; assert.equal((await call("POST", "/${r.path}", b)).status, 409, "duplicate ${f.name}"); }`);
    if (ops.has("delete") && r.children.length === 0)
      t.push(`  assert.equal((await call("DELETE", \`/${r.path}/\${row.id}\`)).status, 204);`, ...(ops.has("get") ? [`  assert.equal((await call("GET", \`/${r.path}/\${row.id}\`)).status, 404);`] : []));
    parts.push(`test(${JSON.stringify(`${r.name}: generated contract`)}, async () => {`, ...t, `});`);
  }
  return `import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createApp } from "./server.ts";

const server = createApp();
let base = "";
let seq = 0;
before(() => new Promise<void>((done) => server.listen(0, () => { base = \`http://127.0.0.1:\${(server.address() as AddressInfo).port}\`; done(); })));
after(() => { server.close(); });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
  const r = await fetch(base + path, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

${parts.join("\n")}
`;
}

// ---------- 5. Render everything ----------
export function renderApi(model: ApiModel): Map<string, string> {
  const files = new Map<string, string>();
  files.set("server.ts", `// Generated by seeded-codegen v2. Do not edit by hand: change the spec and regenerate.\n${RUNTIME}\n${model.resources.map((r) => renderResource(r, model)).join("\n\n")}\n`);
  files.set("app.test.ts", renderTests(model));
  files.set(
    "package.json",
    `${JSON.stringify({ name: "generated-api", private: true, type: "module", scripts: { start: "node server.ts", test: "node --test app.test.ts" } }, null, 2)}\n`,
  );
  files.set(
    "tsconfig.json",
    `${JSON.stringify({ compilerOptions: { strict: true, noUncheckedIndexedAccess: true, target: "ES2022", module: "nodenext", moduleResolution: "nodenext", allowImportingTsExtensions: true, erasableSyntaxOnly: true, noEmit: true, types: ["node"] }, include: ["*.ts"] }, null, 2)}\n`,
  );
  void counter;
  return files;
}
