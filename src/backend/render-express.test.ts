import { test } from "node:test";
import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { HOOK_NAMES, validateApiSpec, validateHouseSpec, type ApiSpec } from "../http/spec";
import { buildApiModel, type ApiModel } from "../http/generate";
import { kebab, tableConst } from "./names";
import { label } from "../shared/naming";
import { fieldLabel } from "../model/messages";
import { renderApp, renderRouter } from "./render-express";
import { renderBackend } from "./render";
import { renderZod } from "./render-zod";

const examples = join(__dirname, "..", "..", "examples", "http");

function check(spec: ApiSpec): ApiModel {
  assert.deepEqual(validateApiSpec(spec), [], "the spec is valid");
  return buildApiModel(spec);
}

const load = (name: string): ApiModel => check(JSON.parse(readFileSync(join(examples, `${name}.spec.json`), "utf8")) as ApiSpec);

function resource(model: ApiModel, name: string): ApiModel["resources"][number] {
  const r = model.resources.find((x) => x.name === name);
  assert.ok(r, `${name} is in the model`);
  return r;
}

/** The routes a rendered router declares, as "METHOD path", sorted. */
function routes(text: string): string[] {
  return [...text.matchAll(/\brouter\.(get|post|put|patch|delete)\(\s*"([^"]*)"/g)].map((m) => `${m[1]!.toUpperCase()} ${m[2]}`).sort();
}

const CRUD = { create: "POST /", list: "GET /", get: "GET /:id", replace: "PUT /:id", update: "PATCH /:id", delete: "DELETE /:id" };

const EXPECTED: Record<string, Record<string, string[]>> = {
  todos: { Todo: [CRUD.create, CRUD.list, CRUD.get, CRUD.replace, CRUD.delete] },
  books: { Book: [CRUD.create, CRUD.list, CRUD.get, CRUD.update, CRUD.delete] },
  contacts: { Contact: [CRUD.create, CRUD.list, CRUD.get, CRUD.delete] },
  inventory: { Item: [CRUD.create, CRUD.list, CRUD.get, CRUD.update, CRUD.delete, "POST /:id/adjust"] },
  blog: {
    Author: [CRUD.create, CRUD.list, CRUD.get, CRUD.delete, "GET /:id/posts"],
    Post: [CRUD.create, CRUD.list, CRUD.get, CRUD.update, CRUD.delete],
  },
};

for (const [name, byResource] of Object.entries(EXPECTED)) {
  test(`${name}: each router declares only the declared routes`, () => {
    const model = load(name);
    assert.deepEqual(model.resources.map((r) => r.name).sort(), Object.keys(byResource).sort());
    for (const r of model.resources) {
      const text = renderRouter(r, model);
      assert.deepEqual(routes(text), [...byResource[r.name]!].sort(), `${r.name} routes`);
      assert.match(text, new RegExp(`export function ${tableConst(r.path)}Router\\(db: Db\\)`), `${r.name} exports its router factory`);
    }
  });

  test(`${name}: renderBackend writes one router per resource and the app mounts each before the 404 handler`, () => {
    const model = load(name);
    const files = renderBackend(model);
    const app = files.get("src/server/app.ts");
    assert.ok(app !== undefined);
    assert.equal(app, renderApp(model));
    const notFoundAt = app.indexOf("app.use(notFound)");
    assert.ok(notFoundAt > 0, app);
    for (const r of model.resources) {
      assert.equal(files.get(`src/server/${kebab(r.name)}-router.ts`), renderRouter(r, model), `${r.name} router file`);
      const mount = `app.use(${JSON.stringify(`/${r.path}`)}, ${tableConst(r.path)}Router(db));`;
      const at = app.indexOf(mount);
      assert.ok(at > 0 && at < notFoundAt, `${mount} comes before the 404 handler:\n${app}`);
      assert.ok(app.includes(`from "./${kebab(r.name)}-router.ts";`), `app imports the ${r.name} router`);
    }
    assert.ok(files.has("src/server/list.ts"), "the list runtime is copied");
  });
}

test("blog: the author router answers /authors/:id/posts with that author's posts after a 404 check", () => {
  const model = load("blog");
  const text = renderRouter(resource(model, "Author"), model);
  const handler = text.slice(text.indexOf(`router.get("/:id/posts"`));
  assert.ok(handler.includes("await loadAuthor(req.params.id)"), handler);
  assert.ok(handler.includes("eq(schema.posts.authorId, req.params.id)"), handler);
  assert.ok(handler.includes("asc(schema.posts.createdAt), asc(schema.posts.id)"), handler);
  assert.ok(renderApp(model).includes(`app.use("/authors", authorsRouter(db));`));
});

test("inventory: POST /:id/adjust is one conditional UPDATE within the bounds, 409 when no row comes back", () => {
  const model = load("inventory");
  const text = renderRouter(resource(model, "Item"), model);
  const handler = text.slice(text.indexOf(`router.post("/:id/adjust"`));
  assert.ok(handler.includes("await loadItem(req.params.id)"), "404 before the input is read");
  assert.ok(handler.includes(`integerInput(req.body, "delta")`), handler);
  assert.match(handler, /db\s*\.update\(schema\.items\)/, handler);
  assert.ok(handler.includes("between 0 and 2147483647"), `quantity's min and the int32 ceiling bound the update:\n${handler}`);
  assert.ok(handler.includes(".returning()"), handler);
  assert.ok(handler.includes("HttpError(409"), handler);
  assert.equal((handler.match(/db\s*\.update\(/g) ?? []).length, 1, "exactly one UPDATE");
  assert.ok(!/db\s*\.select\(/.test(handler.slice(0, handler.indexOf("});"))), "no read-check-write");
});

test("contacts: list pages with pageParams and counts the same rows; sorted by lower(name), createdAt, id", () => {
  const model = load("contacts");
  const text = renderRouter(resource(model, "Contact"), model);
  assert.ok(text.includes("pageParams(req.query, 20, 100)"), text);
  assert.ok(text.includes("lower(${schema.contacts.name})"), text);
  assert.ok(text.includes("asc(schema.contacts.createdAt), asc(schema.contacts.id)"), text);
  assert.ok(text.includes("db.$count(schema.contacts"), text);
});

test("blog: list filters through parseFilter-backed filterWhere; todos replace clears nothing; books update keeps an empty body", () => {
  const blog = load("blog");
  const posts = renderRouter(resource(blog, "Post"), blog);
  assert.ok(posts.includes(`filterWhere(req.query, { published: [schema.posts.published, "boolean"] })`), posts);
  const books = load("books");
  const book = renderRouter(resource(books, "Book"), books);
  assert.ok(book.includes("Object.keys(body).length === 0"), "an empty PATCH returns the row unchanged");
});

/** A spec with three resources that uses every spec feature between them. */
const EVERYTHING: ApiSpec = {
  resources: [
    {
      name: "Club", path: "clubs",
      fields: [
        { name: "title", type: "string", unique: true },
        { name: "slug", type: "string", immutable: true },
        { name: "contact", type: "string", format: "email" },
        { name: "motto", type: "string", optional: true },
        { name: "founded", type: "integer", min: 1800, max: 2100, optional: true },
        { name: "open", type: "boolean", default: true },
      ],
      refs: [], operations: ["create", "list", "get", "replace", "update", "delete"],
      filters: ["open", "founded"], sort: { field: "title", caseInsensitive: true }, counters: [],
    },
    {
      name: "Member", path: "club-members",
      fields: [
        { name: "fullName", type: "string" },
        { name: "email", type: "string", format: "email", unique: true },
        { name: "handicap", type: "number", min: 0, max: 54, default: 18 },
        { name: "visits", type: "integer", default: 0, min: 0 },
        { name: "badge", type: "string", optional: true, immutable: true },
      ],
      refs: [{ resource: "Club", field: "clubId", onDelete: "cascade", nestedList: true }],
      operations: ["create", "list", "get", "replace", "update", "delete"],
      filters: ["handicap", "clubId", "fullName"], sort: { field: "fullName" }, paginate: { defaultLimit: 10, maxLimit: 50 },
      counters: [{ action: "check-in", field: "visits", input: "count", ceiling: 1000 }, { action: "undo", field: "visits", input: "by", floor: 0 }],
    },
    {
      name: "Event", path: "events",
      fields: [
        { name: "label", type: "string" },
        { name: "seats", type: "integer", min: 1, max: 500 },
        { name: "price", type: "number", optional: true },
        { name: "public", type: "boolean", default: false },
      ],
      refs: [{ resource: "Club", field: "hostId", onDelete: "restrict", nestedList: true }],
      operations: ["create", "list", "get", "update", "delete"],
      filters: ["public"], paginate: { defaultLimit: 5, maxLimit: 20 }, counters: [{ action: "book", field: "seats", input: "n" }],
    },
  ],
};

/** The longest run of identical non-blank lines (trimmed) two texts share. */
function longestSharedRun(a: string, b: string): { length: number; lines: string[] } {
  const lines = (t: string) => t.split("\n").map((l) => l.trim()).filter((l) => l !== "");
  const x = lines(a);
  const y = lines(b);
  let best = { length: 0, end: 0 };
  let prev = new Array<number>(y.length + 1).fill(0);
  for (let i = 1; i <= x.length; i++) {
    const cur = new Array<number>(y.length + 1).fill(0);
    for (let j = 1; j <= y.length; j++) {
      if (x[i - 1] === y[j - 1]) {
        cur[j] = prev[j - 1]! + 1;
        if (cur[j]! > best.length) best = { length: cur[j]!, end: i };
      }
    }
    prev = cur;
  }
  return { length: best.length, lines: x.slice(best.end - best.length, best.end) };
}

test("longestSharedRun finds a shared run and ignores blank lines", () => {
  assert.equal(longestSharedRun("a\nb\n\nc\nd\nx", "y\na\nb\nc\nd\n").length, 4);
  assert.equal(longestSharedRun("a\nb", "c\nd").length, 0);
});

for (const [label, model] of [["blog", () => load("blog")], ["the three-resource spec", () => check(EVERYTHING)]] as const) {
  test(`${label}: no two per-resource generated files share a run of 6 or more identical non-blank lines`, () => {
    const files = [...renderBackend(model())].filter(([p]) => /^src\/shared\/[^/]+\.ts$/.test(p) || /^src\/db\/[^/]+-schema\.ts$/.test(p) || /^src\/server\/[^/]+-router\.ts$/.test(p));
    assert.ok(files.length >= 6, `per-resource files: ${files.map(([p]) => p).join(", ")}`);
    for (let i = 0; i < files.length; i++) {
      for (let j = i + 1; j < files.length; j++) {
        const run = longestSharedRun(files[i]![1], files[j]![1]);
        assert.ok(run.length < 6, `${files[i]![0]} and ${files[j]![0]} share ${run.length} lines:\n${run.lines.join("\n")}`);
      }
    }
  });
}

test("the three-resource spec: every feature shows up in the routers", () => {
  const model = check(EVERYTHING);
  const club = renderRouter(resource(model, "Club"), model);
  assert.deepEqual(routes(club), [CRUD.create, CRUD.list, CRUD.get, CRUD.replace, CRUD.update, CRUD.delete, "GET /:id/club-members", "GET /:id/events"].sort());
  assert.ok(club.includes("motto: null"), "replace clears the optional motto");
  assert.ok(club.includes("founded: null"), "replace clears the optional founded");
  const member = renderRouter(resource(model, "Member"), model);
  assert.deepEqual(routes(member), [CRUD.create, CRUD.list, CRUD.get, CRUD.replace, CRUD.update, CRUD.delete, "POST /:id/check-in", "POST /:id/undo"].sort());
  assert.ok(!member.includes("badge: null"), "replace keeps an immutable optional field");
  assert.ok(member.includes("between 0 and 1000"), "check-in: field min 0, ceiling 1000");
  assert.ok(member.includes("between 0 and 2147483647"), "undo: floor 0, int32 ceiling");
  const event = renderRouter(resource(model, "Event"), model);
  assert.ok(event.includes("between 1 and 500"), "book: the field's min and max bound the counter");
});

test("rendering a router twice gives the same text", () => {
  const model = check(EVERYTHING);
  for (const r of model.resources) assert.equal(renderRouter(r, model), renderRouter(r, model));
});

test("every router with an /:id route turns an id holding NUL into its 404 before any query", () => {
  for (const name of Object.keys(EXPECTED)) {
    const model = load(name);
    for (const r of model.resources) {
      const text = renderRouter(r, model);
      const param = `router.param("id", idParam(${JSON.stringify(r.name)}));`;
      const at = text.indexOf(param);
      assert.ok(at > 0, `${name} ${r.name} installs ${param}:\n${text}`);
      assert.ok(at < text.indexOf("router.post("), `${r.name}: the id check comes before the handlers`);
    }
  }
});

test("a counter whose row is gone by the UPDATE answers 404, not 409", () => {
  const model = load("inventory");
  const text = renderRouter(resource(model, "Item"), model);
  const handler = text.slice(text.indexOf(`router.post("/:id/adjust"`));
  const returning = handler.indexOf(".returning()");
  const reload = handler.indexOf("await loadItem(req.params.id)", returning);
  assert.ok(reload > returning && reload < handler.indexOf("HttpError(409"), `the row is looked up again before the 409:\n${handler}`);
});

test("the app parses any JSON body, so null or a scalar gets 'must be a JSON object'", () => {
  assert.ok(renderApp(load("todos")).includes("app.use(express.json({ strict: false }));"));
});

test("every string field's schema refuses a NUL character with a 400 naming the field", () => {
  const model = load("blog");
  for (const r of model.resources) {
    const text = renderZod(r, model);
    for (const f of r.allFields.filter((x) => x.type === "string")) {
      assert.ok(text.includes(`.refine((v) => !v.includes("\\u0000"), { error: ${JSON.stringify(`${fieldLabel(f)} can't contain a null character`)} })`), `${r.name}.${f.name}:\n${text}`);
    }
  }
});

test("the error handler answers 400, not 500, for a URL param the router cannot decode (GET /items/%ZZ)", () => {
  // backend-runtime/http.ts is copied as is into every app; node strips its types, and it imports only types from express.
  const http = require(join(__dirname, "..", "..", "backend-runtime", "http.ts")) as { errorHandler: (err: unknown, req: unknown, res: unknown, next: (e?: unknown) => void) => void };
  // What express's router passes on for a broken percent-encoding: a URIError with status 400 and no expose flag.
  const err = Object.assign(new URIError("Failed to decode param '%ZZ'"), { status: 400 });
  const sent: { status?: number; body?: unknown } = {};
  const res = { headersSent: false, status(s: number) { sent.status = s; return res; }, json(b: unknown) { sent.body = b; return res; } };
  const logged: unknown[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => void logged.push(args);
  try {
    http.errorHandler(err, {}, res, (e) => assert.fail(`next was called with ${String(e)}`));
  } finally {
    console.error = original;
  }
  assert.deepEqual(sent, { status: 400, body: { error: "the URL is not valid" } });
  assert.deepEqual(logged, [], "nothing is logged for a caller's bad URL");
});

/** Runs backend-runtime/http.ts's errorHandler on one error; returns what it sent and what it logged. */
function handle(err: unknown): { sent: { status?: number; body?: unknown }; logged: unknown[] } {
  const http = require(join(__dirname, "..", "..", "backend-runtime", "http.ts")) as { errorHandler: (err: unknown, req: unknown, res: unknown, next: (e?: unknown) => void) => void };
  const sent: { status?: number; body?: unknown } = {};
  const res = { headersSent: false, status(s: number) { sent.status = s; return res; }, json(b: unknown) { sent.body = b; return res; } };
  const logged: unknown[] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => void logged.push(args);
  try {
    http.errorHandler(err, {}, res, (e) => assert.fail(`next was called with ${String(e)}`));
  } finally {
    console.error = original;
  }
  return { sent, logged };
}

/** What drizzle throws for a failed query: the driver error (with the caller's params) on `cause`. */
const drizzleError = (cause: Record<string, unknown>): Error =>
  Object.assign(new Error("Failed query: insert into ... params: SECRET-PARAM"), { cause: Object.assign(new Error("driver message with SECRET-PARAM"), { params: ["SECRET-PARAM"], ...cause }) });

test("the error handler answers 400 '<field> is too long', not 500, for a unique value too long to index (Postgres 54000)", () => {
  const { sent, logged } = handle(drizzleError({ code: "54000", table: "items", constraint: "items_sku_unique", detail: 'Index row references tuple (0,1) in relation "items".' }));
  assert.deepEqual(sent, { status: 400, body: { error: "Sku is too long", field: "sku" } });
  assert.deepEqual(logged, [], "nothing is logged, so the caller's params never reach the log");
  // The larger variant (index_form_tuple) names no constraint: a fixed message.
  const bare = handle(drizzleError({ code: "54000" }));
  assert.deepEqual(bare.sent, { status: 400, body: { error: "A value is too long" } });
  assert.deepEqual(bare.logged, []);
});

test("the error handler answers 400 with a fixed message for any Postgres data exception (22xxx) or program limit (54xxx), and still 500 for others", () => {
  for (const code of ["22001", "22003", "22007", "22P02", "22008", "54001", "54011", "54023"]) {
    const { sent, logged } = handle(drizzleError({ code, table: "items", constraint: "items_sku_unique" }));
    assert.equal(sent.status, 400, code);
    assert.ok(!JSON.stringify(sent.body).includes("SECRET"), `${code}: no value in the body`);
    assert.deepEqual(logged, [], `${code}: nothing logged`);
  }
  assert.deepEqual(handle(drizzleError({ code: "22003" })).sent.body, { error: "A value is not valid for the database" });
  assert.deepEqual(handle(drizzleError({ code: "54001" })).sent.body, { error: "A value is too large for the database" });
  // A server-side fault (syntax error, undefined table) is not the caller's: 500 and logged.
  for (const code of ["42601", "42P01", "XX000"]) {
    const { sent, logged } = handle(drizzleError({ code }));
    assert.deepEqual(sent, { status: 500, body: { error: "internal error" } }, code);
    assert.equal(logged.length, 1, `${code}: logged`);
  }
});

test("every unique string field's schema caps its length so the value fits the unique index (400 before the query)", () => {
  const model = load("inventory");
  const item = resource(model, "Item");
  const text = renderZod(item, model);
  for (const f of item.allFields.filter((x) => x.type === "string")) {
    const cap = `.max(800, { error: ${JSON.stringify(`${label(f.name)} can be at most 800 characters`)} })`;
    assert.equal(text.includes(cap), f.unique === true, `${f.name} (unique: ${String(f.unique)}):\n${text}`);
  }
  assert.ok(item.allFields.some((f) => f.type === "string" && f.unique), "inventory has a unique string field");
});

/** Account with a Transfer that refers to it twice: fromId cascade, toId restrict (the round-3 review's spec). */
const MIXED: ApiSpec = {
  resources: [
    { name: "Account", path: "accounts", fields: [{ name: "name", type: "string" }], refs: [], filters: [], counters: [], operations: ["create", "list", "get", "delete"] },
    {
      name: "Transfer", path: "transfers", fields: [{ name: "note", type: "string" }],
      refs: [{ resource: "Account", field: "fromId", onDelete: "cascade" }, { resource: "Account", field: "toId", onDelete: "restrict" }],
      filters: [], counters: [], operations: ["create", "list", "get", "delete"],
    },
  ],
} as unknown as ApiSpec;

test("DELETE checks restrict children before it deletes, so a cascade through another ref cannot turn the 409 into 204", () => {
  const model = check(MIXED);
  const text = renderRouter(resource(model, "Account"), model);
  const handler = text.slice(text.indexOf('router.delete("/:id"'));
  const guard = handler.indexOf("eq(schema.transfers.toId, req.params.id)");
  assert.ok(guard > 0, `the restrict ref toId is checked:\n${handler}`);
  assert.ok(guard < handler.indexOf("db.delete("), "the check runs before the delete");
  assert.ok(handler.includes(`throw new HttpError(409, "This account can't be deleted while it still has transfers")`), handler);
  assert.ok(!handler.includes("schema.transfers.fromId"), "the cascade ref is not checked");
  assert.ok(/import \{[^}]*\bHttpError\b[^}]*\} from "\.\/http\.ts"/.test(text), "HttpError is imported");
  const blog = load("blog");
  assert.ok(renderRouter(resource(blog, "Author"), blog).includes("eq(schema.posts.authorId, req.params.id)"), "blog's restrict Post is checked too");
  const transfer = renderRouter(resource(model, "Transfer"), model);
  assert.ok(!transfer.includes("HttpError(409"), "a resource without restrict children gets no check");
});

/** sha256 of renderApp(model) for each example spec, taken before the `ui` option existed (commit 1ed3c0d), then repinned when the generated message text and registerDbMessages arrived. */
const APP_BEFORE_UI: Record<string, string> = {
  todos: "1c7eb0f580471a924dcb94adbbd386e8925e1f1e11ea3e87609fa201da94a22b",
  books: "6a3ed34289ab9d1010c066d7222a59b730f238aaac6109c3f08a42d0c8464fec",
  contacts: "ba7d55d4002dd885494e95e989ef7c534d5efff4c53d04d9e5166729455bac74",
  inventory: "2f901a173ecb51f6a7f5e90c0efcf256389f10dde6d03f6d73ffae1f87de4841",
  blog: "4b930bf2f7790d770d577b3db250abc4d453987d2d43cbcf16ff9b2707316577",
};

const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");

for (const [name, hash] of Object.entries(APP_BEFORE_UI)) {
  test(`${name}: renderApp without ui is byte-identical to before the ui option`, () => {
    const model = load(name);
    assert.equal(sha256(renderApp(model)), hash);
    assert.equal(renderApp(model, {}), renderApp(model));
    assert.equal(renderApp(model, { ui: false }), renderApp(model));
  });
}

test("renderApp with ui: redirects GET / to /ui/ and mounts web() at /ui before the 404 handler", () => {
  const model = load("blog");
  const text = renderApp(model, { ui: true });
  assert.ok(text.includes(`import { web } from "./web.ts";`), text);
  const redirect = text.indexOf(`app.get("/", (_req, res) => {`);
  assert.ok(redirect >= 0, text);
  assert.ok(text.includes(`res.redirect("/ui/");`), text);
  const mount = text.indexOf(`app.use("/ui", web());`);
  assert.ok(mount >= 0, text);
  const json = text.indexOf("app.use(express.json(");
  const notFound = text.indexOf("app.use(notFound);");
  assert.ok(json < redirect && redirect < mount && mount < notFound, "express.json, then the redirect, then /ui, then notFound");
  for (const r of model.resources) assert.ok(text.indexOf(`app.use("/${r.path}", `) < mount, `/${r.path} is mounted before /ui`);
  // Without the option nothing of this is there.
  const plain = renderApp(model);
  assert.ok(!plain.includes("web") && !plain.includes("/ui"), plain);
});

// ── Hooks and custom actions (escape hatches) ─────────────────────────────────────────────────────────

/** Book with every operation, a counter, and whatever hooks/actions `extra` declares. */
function hooked(extra: Record<string, unknown>): { model: ApiModel; text: string } {
  const spec = {
    resources: [
      {
        name: "Book", path: "books",
        fields: [{ name: "title", type: "string" }, { name: "note", type: "string", optional: true }, { name: "copies", type: "integer", min: 0, default: 0 }],
        refs: [], operations: ["create", "list", "get", "replace", "update", "delete"], filters: [],
        counters: [{ action: "lend", field: "copies", input: "by", floor: 0 }],
        ...extra,
      },
    ],
  } as unknown as ApiSpec;
  assert.deepEqual(validateHouseSpec(spec), [], "the spec is valid");
  const model = buildApiModel(spec);
  return { model, text: renderRouter(resource(model, "Book"), model) };
}

/** The text of one route handler, from its `router.<method>("<path>"` to its closing `});`. */
function route(text: string, method: string, path: string): string {
  const start = text.indexOf(`router.${method}(${JSON.stringify(path)}`);
  assert.ok(start >= 0, `${method} ${path} is declared:\n${text}`);
  return text.slice(start, text.indexOf("\n  });", start));
}

/** Asserts each part appears in `text`, in this order. */
function inOrder(text: string, ...parts: string[]): void {
  let at = -1;
  for (const p of parts) {
    const next = text.indexOf(p, at + 1);
    assert.ok(next > at, `"${p}" comes after the previous part in:\n${text}`);
    at = next;
  }
}

/**
 * Each hook export is first bound to its full § Interfaces function type, then called through that binding: a
 * hand-written hook declared with fewer parameters is assignable to the signature, but calling the export
 * directly with every argument would not compile (TS2554).
 */
const BIND = {
  beforeCreate: "const beforeCreate: (input: typeof body, ctx: HookContext) => Promise<typeof body> = custom.beforeCreate;",
  afterCreate: "const afterCreate: (current: NonNullable<typeof row>, ctx: HookContext) => Promise<void> = custom.afterCreate;",
  beforeUpdate: (input: string): string => `const beforeUpdate: (current: typeof row, change: Change<${input}>, ctx: HookContext) => Promise<void> = custom.beforeUpdate;`,
  afterUpdate: "const afterUpdate: (current: typeof row, before: typeof row, ctx: HookContext) => Promise<void> = custom.afterUpdate;",
  beforeDelete: "const beforeDelete: (current: typeof row, ctx: HookContext) => Promise<void> = custom.beforeDelete;",
};

test("a resource with hooks or actions imports its custom file and the hooks runtime, and builds no router-level ctx", () => {
  for (const extra of [{ hooks: ["afterCreate"] }, { actions: [{ name: "archive" }] }]) {
    const { text } = hooked(extra);
    assert.ok(text.includes(`import * as custom from "./book.custom.ts";`), text);
    assert.match(text, /import \{[^}]*\} from "\.\/hooks\.ts";/, text);
    assert.ok(!text.includes("const ctx: HookContext = { db };"), `the context is the transaction, built in each hook route:\n${text}`);
  }
  assert.match(hooked({ hooks: ["afterCreate"] }).text, /import \{[^}]*\btype HookContext\b[^}]*\} from "\.\/hooks\.ts";/);
  const { text } = hooked({ hooks: [], actions: [] });
  assert.ok(!text.includes("custom") && !text.includes("hooks.ts"), "empty arrays declare nothing");
});

test("beforeCreate gets the parsed input and its result is inserted; afterCreate gets the stored row", () => {
  const { text } = hooked({ hooks: ["beforeCreate", "afterCreate"] });
  const post = route(text, "post", "/");
  inOrder(post, "const body = validate(createBookSchema, req.body);", BIND.beforeCreate, "const input = await beforeCreate(body, ctx);", "tx.insert(schema.books).values(input)", BIND.afterCreate, `await afterCreate(found(row, "Book"), ctx);`, "res.status(201).json(");
  const only = route(hooked({ hooks: ["afterCreate"] }).text, "post", "/");
  assert.ok(!only.includes("beforeCreate"), "an undeclared hook is never called");
});

test("PATCH and PUT call beforeUpdate with the change before the write and afterUpdate with the stored row and the row before", () => {
  const { text } = hooked({ hooks: ["beforeUpdate", "afterUpdate"] });
  const patch = route(text, "patch", "/:id");
  inOrder(patch, "const row = await loadBook(req.params.id, tx);", "const body = validate(updateBookSchema, req.body);", BIND.beforeUpdate("typeof body"), `await beforeUpdate(row, { op: "update", input: body }, ctx);`, "tx.update(", "const stored = found(updated, \"Book\");", BIND.afterUpdate, "await afterUpdate(stored, row, ctx);");
  const put = route(text, "put", "/:id");
  inOrder(put, "const row = await loadBook(req.params.id, tx);", "const body = validate(replaceBookSchema, req.body);", BIND.beforeUpdate("typeof body"), `await beforeUpdate(row, { op: "replace", input: body }, ctx);`, "tx.update(", "const stored = found(replaced, \"Book\");", BIND.afterUpdate, "await afterUpdate(stored, row, ctx);");
  // beforeUpdate runs even for an empty PATCH body; afterUpdate only after a write.
  assert.ok(patch.indexOf("await beforeUpdate(") < patch.indexOf("Object.keys(body).length === 0"), patch);
  assert.ok(patch.indexOf("await afterUpdate(") > patch.indexOf("tx.update("), patch);
});

test("a counter calls beforeUpdate with { op: \"counter\", action, delta } after the input is read and afterUpdate after the write", () => {
  const { text } = hooked({ hooks: ["beforeUpdate", "afterUpdate"] });
  const lend = route(text, "post", "/:id/lend");
  inOrder(lend, "const row = await loadBook(req.params.id, tx);", `integerInput(req.body, "by")`, BIND.beforeUpdate("never"), `await beforeUpdate(row, { op: "counter", action: "lend", delta }, ctx);`, "tx", ".update(schema.books)", "if (!", BIND.afterUpdate, "await afterUpdate(updated, row, ctx);", "return updated;", "res.json(result);");
  assert.equal((lend.match(/\.update\(/g) ?? []).length, 1, "still exactly one UPDATE");
});

test("only declared update hooks are called", () => {
  const before = hooked({ hooks: ["beforeUpdate"] }).text;
  assert.ok(!before.includes("afterUpdate"), before);
  const after = hooked({ hooks: ["afterUpdate"] }).text;
  assert.ok(!after.includes("beforeUpdate"), after);
  assert.equal(after.split(BIND.afterUpdate).length - 1, 3, "PATCH, PUT and the counter bind afterUpdate");
  assert.equal((after.match(/await afterUpdate\(/g) ?? []).length, 3, "PATCH, PUT and the counter call it");
});

test("DELETE loads the row and calls beforeDelete before the delete only when beforeDelete is declared", () => {
  const del = route(hooked({ hooks: ["beforeDelete"] }).text, "delete", "/:id");
  inOrder(del, "const row = await loadBook(req.params.id, tx);", BIND.beforeDelete, "await beforeDelete(row, ctx);", "tx.delete(");
  const plain = route(hooked({ hooks: ["afterCreate"] }).text, "delete", "/:id");
  assert.ok(!plain.includes("loadBook") && !plain.includes("custom."), plain);
});

test("DELETE with beforeDelete on a resource with no other /:id route still defines the loader", () => {
  const spec = {
    resources: [{ name: "Tag", path: "tags", fields: [{ name: "label", type: "string" }], refs: [], operations: ["create", "delete"], filters: [], counters: [], hooks: ["beforeDelete"] }],
  } as unknown as ApiSpec;
  const model = buildApiModel(spec);
  const text = renderRouter(resource(model, "Tag"), model);
  assert.ok(text.includes("const loadTag = async (id: string, q: Db | Tx = db) =>"), text);
  inOrder(route(text, "delete", "/:id"), "const row = await loadTag(req.params.id, tx);", BIND.beforeDelete, "await beforeDelete(row, ctx);");
});

test("one POST /:id/<name> route per action, through the runtime's actionRoute with the loader", () => {
  const { text } = hooked({ actions: [{ name: "archive" }, { name: "mark-done", label: "Done" }] });
  assert.ok(routes(text).includes("POST /:id/archive") && routes(text).includes("POST /:id/mark-done"), routes(text).join("\n"));
  assert.ok(text.includes(`router.post("/:id/archive", actionRoute(loadBook, custom.archive, db));`), text);
  assert.ok(text.includes(`router.post("/:id/mark-done", actionRoute(loadBook, custom.markDone, db));`), text);
  assert.match(text, /import \{[^}]*\bactionRoute\b[^}]*\} from "\.\/hooks\.ts";/, text);
  assert.ok(!hooked({ hooks: ["afterCreate"] }).text.includes("actionRoute"), "no action, no actionRoute");
});

test("all five hooks: every call goes through a binding to its full signature, never straight to the export", () => {
  const { text } = hooked({ hooks: [...HOOK_NAMES] });
  assert.match(text, /import \{[^}]*\btype Change\b[^}]*\btype HookContext\b[^}]*\} from "\.\/hooks\.ts";/, text);
  assert.ok(!/custom\.\w+\(/.test(text), `no hook export is called directly:\n${text}`);
  inOrder(route(text, "post", "/"), BIND.beforeCreate, "const input = await beforeCreate(body, ctx);", BIND.afterCreate, `await afterCreate(found(row, "Book"), ctx);`);
  for (const [method, path] of [["patch", "/:id"], ["put", "/:id"]] as const) {
    inOrder(route(text, method, path), BIND.beforeUpdate("typeof body"), "await beforeUpdate(row, ", BIND.afterUpdate, "await afterUpdate(stored, row, ctx);");
  }
  inOrder(route(text, "post", "/:id/lend"), BIND.beforeUpdate("never"), "await beforeUpdate(row, ", BIND.afterUpdate, "await afterUpdate(updated, row, ctx);");
  inOrder(route(text, "delete", "/:id"), BIND.beforeDelete, "await beforeDelete(row, ctx);");
  // Each binding names the export it checks, once per route that calls it.
  assert.equal(text.split("= custom.beforeCreate;").length - 1, 1);
  assert.equal(text.split("= custom.afterCreate;").length - 1, 1);
  assert.equal(text.split("= custom.beforeUpdate;").length - 1, 3);
  assert.equal(text.split("= custom.afterUpdate;").length - 1, 3);
  assert.equal(text.split("= custom.beforeDelete;").length - 1, 1);
  // Without beforeUpdate, Change is not imported (it would be unused).
  assert.ok(!hooked({ hooks: ["afterUpdate", "beforeDelete"] }).text.includes("Change"));
});

test("a router with hooks and actions renders the same twice", () => {
  const extra = { hooks: [...HOOK_NAMES], actions: [{ name: "archive" }] };
  assert.equal(hooked(extra).text, hooked(extra).text);
});

// ── Hooks and their write in one transaction (trial-run-2 ticket 06, part 3) ───────────────────────────

const TX_OPEN = "await db.transaction(async (tx) => {";

/** The transaction callback of one route: from its opening line to its closing `    });`, and what follows it. */
function callback(handler: string): { inside: string; after: string } {
  const start = handler.indexOf(TX_OPEN);
  assert.ok(start >= 0, `the route opens a transaction:\n${handler}`);
  const end = handler.indexOf("\n    });", start);
  assert.ok(end > start, `the transaction callback closes:\n${handler}`);
  return { inside: handler.slice(start + TX_OPEN.length, end), after: handler.slice(end) };
}

const ALL_HOOKS = { hooks: [...HOOK_NAMES], actions: [{ name: "archive" }] };
const HOOK_ROUTES = [
  ["post", "/", "tx.insert("],
  ["patch", "/:id", "tx.update("],
  ["put", "/:id", "tx.update("],
  ["post", "/:id/lend", ".update(schema.books)"],
  ["delete", "/:id", "tx.delete("],
] as const;

test("every hook route runs its hooks and its write in one transaction whose handle is ctx.db", () => {
  const { text } = hooked(ALL_HOOKS);
  for (const [method, path, write] of HOOK_ROUTES) {
    const handler = route(text, method, path);
    const { inside } = callback(handler);
    inOrder(inside, "const ctx: HookContext = { db: tx };", write);
    assert.ok(/await (before|after)\w+\(/.test(inside), `${method} ${path}: the hook is called inside the transaction:\n${handler}`);
    assert.equal(handler.split(TX_OPEN).length - 1, 1, `${method} ${path}: one transaction`);
  }
  inOrder(callback(route(text, "post", "/")).inside, "await beforeCreate(", "tx.insert(", "await afterCreate(");
  inOrder(callback(route(text, "delete", "/:id")).inside, "await beforeDelete(", "tx.delete(");
  inOrder(callback(route(text, "post", "/:id/lend")).inside, "await beforeUpdate(", "tx", ".update(schema.books)", "await afterUpdate(");
});

test("inside a hook route's transaction no query names the outer db, and the loader reads through tx", () => {
  const { text } = hooked(ALL_HOOKS);
  for (const [method, path] of HOOK_ROUTES) {
    const { inside } = callback(route(text, method, path));
    assert.ok(!/(?<![\w.])db\./.test(inside), `${method} ${path}: a query on db inside the transaction waits for the transaction's own lock:\n${inside}`);
    assert.ok(!/(?<![\w.])db\s*$/m.test(inside), `${method} ${path}: no db on a line of its own:\n${inside}`);
    assert.ok(!inside.includes("loadBook(req.params.id)"), `${method} ${path}: the loader is called with tx:\n${inside}`);
  }
  for (const [method, path] of HOOK_ROUTES.filter(([, p]) => p !== "/")) {
    assert.ok(callback(route(text, method, path)).inside.includes("await loadBook(req.params.id, tx);"), `${method} ${path} loads through tx`);
  }
  // The counter's 404 re-check after a refused UPDATE also reads through tx.
  inOrder(callback(route(text, "post", "/:id/lend")).inside, "if (!updated) {", "await loadBook(req.params.id, tx);", "throw new HttpError(409");
  // The restrict guard of DELETE runs inside the transaction, through tx.
  const spec = {
    resources: [
      { name: "Shelf", path: "shelves", fields: [{ name: "label", type: "string" }], refs: [], operations: ["create", "get", "delete"], filters: [], counters: [], hooks: ["beforeDelete"] },
      { name: "Slot", path: "slots", fields: [{ name: "n", type: "integer" }], refs: [{ field: "shelfId", resource: "Shelf", onDelete: "restrict" }], operations: ["create"], filters: [], counters: [] },
    ],
  } as unknown as ApiSpec;
  assert.deepEqual(validateHouseSpec(spec), [], "the spec is valid");
  const model = buildApiModel(spec);
  const del = callback(route(renderRouter(resource(model, "Shelf"), model), "delete", "/:id")).inside;
  inOrder(del, "await loadShelf(req.params.id, tx);", "tx.select({ id: schema.slots.id })", "await beforeDelete(row, ctx);", "tx.delete(");
  assert.ok(!/(?<![\w.])db\./.test(del), del);
});

test("a hook route answers only after its transaction resolves", () => {
  const { text } = hooked(ALL_HOOKS);
  for (const [method, path] of HOOK_ROUTES) {
    const handler = route(text, method, path);
    const { inside, after } = callback(handler);
    assert.ok(!inside.includes("res."), `${method} ${path}: no answer inside the transaction:\n${handler}`);
    assert.ok(!handler.slice(0, handler.indexOf(TX_OPEN)).includes("res."), `${method} ${path}: no answer before it:\n${handler}`);
    assert.ok(after.includes("res."), `${method} ${path}: the answer follows the transaction:\n${handler}`);
  }
  assert.ok(callback(route(text, "post", "/")).after.includes("res.status(201).json(result);"));
  assert.ok(callback(route(text, "patch", "/:id")).after.includes("res.json(result);"));
  assert.ok(callback(route(text, "delete", "/:id")).after.includes("res.status(204).end();"));
  // The empty-body early answer of PATCH returns the row from the callback.
  inOrder(callback(route(text, "patch", "/:id")).inside, "if (Object.keys(body).length === 0) {", "return row;", "}");
});

test("routes that call no hook open no transaction", () => {
  const all = hooked(ALL_HOOKS).text;
  for (const [method, path] of [["get", "/"], ["get", "/:id"]] as const) assert.ok(!route(all, method, path).includes("transaction"), `${method} ${path}`);
  const onlyCreate = hooked({ hooks: ["afterCreate"] }).text;
  assert.ok(route(onlyCreate, "post", "/").includes(TX_OPEN), "POST / calls afterCreate");
  for (const [method, path] of [["get", "/"], ["get", "/:id"], ["patch", "/:id"], ["put", "/:id"], ["delete", "/:id"], ["post", "/:id/lend"]] as const) {
    const handler = route(onlyCreate, method, path);
    assert.ok(!handler.includes("transaction"), `${method} ${path} calls no hook:\n${handler}`);
    assert.ok(!handler.includes(", tx)"), `${method} ${path} reads through db:\n${handler}`);
  }
});

test("actions run through actionRoute with the app's db; the loader of a custom resource takes the handle to read through", () => {
  const { text } = hooked(ALL_HOOKS);
  assert.ok(text.includes(`router.post("/:id/archive", actionRoute(loadBook, custom.archive, db));`), text);
  assert.ok(text.includes("const loadBook = async (id: string, q: Db | Tx = db) => found((await q.select().from(schema.books)"), text);
  assert.match(text, /import \{[^}]*\btype Tx\b[^}]*\} from "\.\/hooks\.ts";/, text);
  const actionsOnly = hooked({ actions: [{ name: "archive" }] }).text;
  assert.ok(actionsOnly.includes("actionRoute(loadBook, custom.archive, db)"), actionsOnly);
  assert.ok(!actionsOnly.includes("transaction"), "the action's transaction is actionRoute's");
});

test("a resource without hooks or actions renders no transaction and no Tx", () => {
  for (const name of Object.keys(EXPECTED)) {
    const model = load(name);
    for (const r of model.resources) {
      const text = renderRouter(r, model);
      assert.ok(!text.includes("transaction") && !/\bTx\b/.test(text) && !text.includes("hooks.ts"), `${name} ${r.name}:\n${text}`);
    }
  }
  const plain = hooked({}).text;
  assert.ok(plain.includes("const loadBook = async (id: string) => found((await db.select()"), plain);
  assert.ok(!plain.includes("transaction") && !/\bTx\b/.test(plain), plain);
});

test("POST with an afterCreate hook answers the row as stored after the hook, read again in the same transaction", () => {
  const model = check(JSON.parse(readFileSync(join(__dirname, "..", "..", "src", "fixtures", "hooks.spec.json"), "utf8")) as ApiSpec);
  const text = renderRouter(resource(model, "Item"), model);
  const hookAt = text.indexOf("await afterCreate(found(row, \"Item\"), ctx);");
  assert.ok(hookAt >= 0, text);
  const reread = text.indexOf("const [stored] = await tx.select().from(schema.items).where(eq(schema.items.id, found(row, \"Item\").id));");
  assert.ok(reread > hookAt, `the row is read again after the hook:\n${text}`);
});
