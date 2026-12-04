import { test } from "node:test";
import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { validateApiSpec, type ApiSpec } from "../http/spec";
import { buildApiModel, type ApiModel } from "../http/generate";
import { renderTests } from "./render-tests";

const examples = join(__dirname, "..", "..", "examples", "http");

function load(name: string): ApiModel {
  const spec = JSON.parse(readFileSync(join(examples, `${name}.spec.json`), "utf8")) as ApiSpec;
  assert.deepEqual(validateApiSpec(spec), [], "the spec is valid");
  return buildApiModel(spec);
}

/** The body of the generated `test("<title>", ...)` block, or a failed assertion listing the titles there are. */
function block(text: string, title: string): string {
  const found = [`test(${JSON.stringify(title)}, async () => {\n`, `hooked(${JSON.stringify(title)}, async () => {\n`, `hooked(${JSON.stringify(title)}, async (t) => {\n`, `test(${JSON.stringify(title)}, async (t) => {\n`].map((h) => text.indexOf(h)).filter((i) => i >= 0);
  const start = found.length ? Math.min(...found) : -1;
  const titles = [...text.matchAll(/^(?:test|hooked)\(("(?:[^"\\]|\\.)*")/gm)].map((m) => m[1]).join("\n");
  assert.ok(start >= 0, `no generated test titled ${JSON.stringify(title)}; titles:\n${titles}`);
  const end = text.indexOf("\n});\n", start);
  assert.ok(end > start, `the test ${JSON.stringify(title)} is not closed`);
  return text.slice(start, end);
}

function has(body: string, ...parts: string[]): void {
  for (const p of parts) assert.ok(body.includes(p), `expected ${JSON.stringify(p)} in:\n${body}`);
}

test("blog: a restrict child makes deleting its parent 409", () => {
  const b = block(renderTests(load("blog")), "Post: deleting an Author that still has a Post (restrict) is 409");
  has(b, "const parent = await sharedAuthor();", "b.authorId = parent.id;", 'await post("/posts", b);', "call(\"DELETE\", `/authors/${parent.id}`)", "409");
  has(b, "(await db.select().from(schema.authors)).some((x) => x.id === parent.id)");
});

test("blog: the nested list returns the child and 404 for an unknown parent", () => {
  const b = block(renderTests(load("blog")), "Post: GET /authors/:id/posts lists the Author's posts; an unknown Author is 404");
  has(b, "call(\"GET\", `/authors/${parent.id}/posts`)", "x.id === child.id", 'call("GET", "/authors/missing/posts")', "404");
});

test("blog: a ref naming a missing parent is 400", () => {
  const b = block(renderTests(load("blog")), "Post: an authorId naming a missing Author is 400");
  has(b, "const b = await inputPost();", 'b.authorId = "missing";', 'call("POST", "/posts", b)', "400");
});

test("blog: per-resource basics only for declared operations", () => {
  const text = renderTests(load("blog"));
  has(text, "async function makeAuthor(): Promise<Row>", "async function inputPost(): Promise<Record<string, unknown>>", "authorId: (await sharedAuthor()).id");
  has(block(text, "Post: leaving out authorId is 400"), "delete b.authorId;", "400");
  has(block(text, "Post: a blank title is 400"), 'b.title = "   ";', "400");
  has(block(text, "Author: delete is 204, then 404"), "204", "404");
  has(block(text, "Post: the list contains the created row"), 'call("GET", "/posts")');
  // Author declares no update or replace, so it gets no immutable test; nothing declares a cascade ref.
  assert.ok(!text.includes("(cascade)"), "blog has no cascade ref");
  assert.ok(!text.includes('"PATCH", `/authors'), "Author has no PATCH");
});

test("inventory: a counter step past the floor is 409 and leaves the value unchanged", () => {
  const text = renderTests(load("inventory"));
  const b = block(text, "Item: adjust below the floor 0 is 409 and leaves quantity unchanged");
  has(b, "const v = row.quantity as number;", "{ delta: -1 - v }", "409", "(await db.select().from(schema.items)).find((x) => x.id === row.id)", "?.quantity, v");
  has(block(text, "Item: adjust above the ceiling 2147483647 is 409 and leaves quantity unchanged"), "{ delta: 2147483648 - v }", "409");
  has(block(text, "Item: adjust within bounds returns the new quantity"), "200", "(r.body as Row).quantity, v + delta");
  has(block(text, "Item: adjust with a non-integer delta is 400"), "{ delta: 1.5 }", "400");
});

test("inventory: sending the immutable sku to PATCH is 400; sku is unique", () => {
  const text = renderTests(load("inventory"));
  has(block(text, "Item: sending the immutable sku to PATCH is 400"), "call(\"PATCH\", `/items/${row.id}`, { sku: row.sku })", "400");
  assert.ok(!text.includes("sku to PUT"), "inventory declares no replace");
  has(block(text, "Item: a duplicate sku is 409"), "b.sku = row.sku;", "409");
  // Unique strings differ per call.
  has(text, "sku: `sku-${n}`");
});

test("contacts: a limit over 100 is 400, and the paged list is read through items", () => {
  const text = renderTests(load("contacts"));
  has(block(text, "Contact: limit above 100 is 400"), 'call("GET", "/contacts?limit=101")', "400");
  has(block(text, "Contact: the list contains the created row"), ".items", "limit=100");
  has(text, "email: `user${n}@example.com`");
});

test("rendering is deterministic", () => {
  for (const name of ["todos", "books", "contacts", "inventory", "blog"]) assert.equal(renderTests(load(name)), renderTests(load(name)), name);
});

test("no lint or type suppression in render-tests.ts or in the text it emits; the client body is not any", () => {
  const suppress = /eslint-disable|@ts-ignore|@ts-expect-error/;
  const source = readFileSync(join(__dirname, "..", "..", "src", "backend", "render-tests.ts"), "utf8");
  assert.ok(!suppress.test(source), "render-tests.ts holds a suppression comment");
  for (const name of ["todos", "books", "contacts", "inventory", "blog"]) {
    const text = renderTests(load(name));
    assert.ok(!suppress.test(text), `${name}: the generated tests hold a suppression comment`);
    assert.ok(!/\bany\b/.test(text.replace(/\/\/.*$/gm, "")), `${name}: the generated tests use the type any`);
    has(text, "Promise<{ status: number; body: unknown }>");
  }
});

/** A one-resource model from a spec written inline, checked by validateApiSpec. */
function inline(resource: Record<string, unknown>): ApiModel {
  const spec = { resources: [{ refs: [], filters: [], counters: [], ...resource }] } as unknown as ApiSpec;
  assert.deepEqual(validateApiSpec(spec), [], "the spec is valid");
  return buildApiModel(spec);
}

test("every test starts on empty tables, with unique sample values counted per resource", () => {
  const text = renderTests(load("blog"));
  has(text, 'import { after, before, beforeEach, test } from "node:test";', "beforeEach(async () => {", 'await db.$client.exec("TRUNCATE \\"authors\\", \\"posts\\"");', "seq.clear();");
  has(text, 'const n = next("Author");', 'const n = next("Post");');
  assert.ok(!text.includes("++seq"), "no sequence shared across resources");
});

test("a unique boolean and a unique integer in 1..3 get duplicate tests on POST, PATCH and PUT, and may keep their own value", () => {
  const slot = renderTests(
    inline({
      name: "Slot",
      path: "slots",
      fields: [{ name: "label", type: "string" }, { name: "rank", type: "integer", unique: true, min: 1, max: 3 }],
      operations: ["create", "list", "get", "update", "replace", "delete"],
    }),
  );
  has(slot, "rank: 1 + ((0 + n) % 3)");
  has(block(slot, "Slot: a duplicate rank is 409"), "b.rank = row.rank;", "409");
  has(block(slot, "Slot: a duplicate rank in PATCH is 409; a row may keep its own rank"), "const other = await makeSlot();", "call(\"PATCH\", `/slots/${other.id}`, { rank: row.rank })", "409", "call(\"PATCH\", `/slots/${row.id}`, { rank: row.rank })", "200");
  has(block(slot, "Slot: a duplicate rank in PUT is 409"), "b.rank = row.rank;", "call(\"PUT\", `/slots/${other.id}`, b)", "409");
  has(block(slot, "Slot: PUT may keep the row's own rank"), "b.rank = row.rank;", "call(\"PUT\", `/slots/${row.id}`, b)", "200");

  const flag = renderTests(
    inline({
      name: "Flag",
      path: "flags",
      fields: [{ name: "label", type: "string" }, { name: "primary", type: "boolean", unique: true }],
      operations: ["create", "list", "get", "delete"],
    }),
  );
  has(flag, "primary: n % 2 === 0");
  has(block(flag, "Flag: a duplicate primary is 409"), "b.primary = row.primary;", "409");
  assert.ok(!flag.includes("in PATCH"), "Flag declares no update");
});

test("a defaulted boolean is sampled at its default only on a resource with hooks or actions", () => {
  const fields = [{ name: "name", type: "string" }, { name: "archived", type: "boolean", default: false, immutable: true }];
  const operations = ["create", "list", "get", "update", "delete"];
  const custom = renderTests(inline({ name: "Item", path: "items", fields, operations, hooks: ["beforeUpdate"], actions: [{ name: "archive" }] }));
  has(custom, "archived: false");
  assert.ok(!custom.includes("archived: true"), "the sample rows are not archived");
  const plain = renderTests(inline({ name: "Item", path: "items", fields, operations }));
  has(plain, "archived: true");
});

test("a unique integer that holds one value gets no test that needs two rows", () => {
  const text = renderTests(
    inline({ name: "One", path: "ones", fields: [{ name: "rank", type: "integer", unique: true, min: 1, max: 1 }], operations: ["create", "update", "replace"] }),
  );
  has(block(text, "One: a duplicate rank is 409"), "409");
  has(block(text, "One: PUT may keep the row's own rank"), "200");
  assert.ok(!text.includes("const other ="), "no test creates two rows");
});

test("a child test makes one parent, so a parent's unique boolean never runs out; PUT's duplicate body keeps other's unique values", () => {
  const spec = {
    resources: [
      {
        name: "Team",
        path: "teams",
        fields: [{ name: "name", type: "string" }, { name: "main", type: "boolean", unique: true }],
        refs: [],
        filters: [],
        counters: [],
        operations: ["create", "list", "get", "delete"],
      },
      {
        name: "Member",
        path: "members",
        fields: [{ name: "email", type: "string", unique: true }, { name: "code", type: "string", unique: true }],
        refs: [{ resource: "Team", field: "teamId", onDelete: "cascade", nestedList: true }],
        filters: [],
        counters: [],
        operations: ["create", "list", "get", "update", "replace", "delete"],
      },
    ],
  } as unknown as ApiSpec;
  assert.deepEqual(validateApiSpec(spec), [], "the spec is valid");
  const text = renderTests(buildApiModel(spec));
  has(text, "const parents = new Map<string, Row>();", "parents.clear();", "async function sharedTeam(): Promise<Row>", 'parents.set("Team", row);', "teamId: (await sharedTeam()).id");
  assert.ok(!text.includes("async function sharedMember("), "Member has no children, so no shared helper");
  assert.ok(!/teamId: \(await makeTeam\(\)\)/.test(text), "input<Member>() does not make a new Team per call");
  has(block(text, "Member: deleting a Team deletes its members (cascade)"), "const parent = await sharedTeam();");
  has(block(text, "Member: GET /teams/:id/members lists the Team's members; an unknown Team is 404"), "const parent = await sharedTeam();");
  has(block(text, "Member: a duplicate email in PUT is 409"), "b.code = other.code;", "b.email = row.email;", "call(\"PUT\", `/members/${other.id}`, b)");
});

test("a child with a cascade and a restrict ref to one parent: the restrict test deletes the parent both refs name, so it proves the router's 409; the cascade test gives toId a second Account", () => {
  const spec = {
    resources: [
      { name: "Account", path: "accounts", fields: [{ name: "name", type: "string" }], refs: [], filters: [], counters: [], operations: ["create", "list", "get", "delete"] },
      {
        name: "Transfer", path: "transfers", fields: [{ name: "note", type: "string" }],
        refs: [{ resource: "Account", field: "fromId", onDelete: "cascade" }, { resource: "Account", field: "toId", onDelete: "restrict" }],
        filters: [], counters: [], operations: ["create", "list", "get", "delete"],
      },
    ],
  } as unknown as ApiSpec;
  assert.deepEqual(validateApiSpec(spec), [], "the spec is valid");
  const text = renderTests(buildApiModel(spec));
  has(text, "fromId: (await sharedAccount()).id", "toId: (await sharedAccount()).id");
  has(block(text, "Transfer: deleting an Account that still has a Transfer (restrict) is 409"), "const parent = await sharedAccount();", "b.toId = parent.id;", "call(\"DELETE\", `/accounts/${parent.id}`)", "409", "x.id === child.id");
  has(block(text, "Transfer: deleting an Account deletes its transfers (cascade)"), "b.fromId = parent.id;", "b.toId = (await makeAccount()).id;", "204");
});

test("a cascade test that needs a second parent is left out when the parent holds one row", () => {
  const spec = {
    resources: [
      { name: "Vault", path: "vaults", fields: [{ name: "rank", type: "integer", unique: true, min: 1, max: 1 }], refs: [], filters: [], counters: [], operations: ["create", "list", "get", "delete"] },
      {
        name: "Move", path: "moves", fields: [{ name: "note", type: "string" }],
        refs: [{ resource: "Vault", field: "fromId", onDelete: "cascade" }, { resource: "Vault", field: "toId", onDelete: "restrict" }],
        filters: [], counters: [], operations: ["create", "list", "get", "delete"],
      },
    ],
  } as unknown as ApiSpec;
  assert.deepEqual(validateApiSpec(spec), [], "the spec is valid");
  const text = renderTests(buildApiModel(spec));
  assert.ok(!text.includes("(cascade)"), "no cascade test: every Move's toId names the only Vault");
  has(block(text, "Move: deleting a Vault that still has a Move (restrict) is 409"), "409");
});

/**
 * sha256 of renderTests(model) for each example spec, taken before the `ui` option existed (commit 1ed3c0d), and re-pinned once
 * in Phase 2: every list with a text title now takes `?q=`, so each resource gets the search tests (src/model/list-tests.ts).
 */
const TESTS_BEFORE_UI: Record<string, string> = {
  todos: "6693d41f2f065e81c8938c80afead8a7d8f3d4295a4cfe424d87c955a5e6b6df",
  books: "dabf57ced421b826177eb00f1019a34996a9ed9d9803d158616d802a265faddb",
  contacts: "9dad8cf357e21c79ef090145e5257fc4722536925e012e27c02a56753703e5d3",
  inventory: "a2dcf6075ffe9e965f71018382b5f479c675a970de2fce537cf0b83eeddcb51d",
  blog: "e673068f125e2473bc62b1c08d266db26259df1a8ce27dff79aecc00661381f2",
};

for (const [name, hash] of Object.entries(TESTS_BEFORE_UI)) {
  test(`${name}: renderTests without ui is byte-identical to before the ui option`, () => {
    const model = load(name);
    assert.equal(createHash("sha256").update(renderTests(model)).digest("hex"), hash);
    assert.equal(renderTests(model, {}), renderTests(model));
    assert.equal(renderTests(model, { ui: false }), renderTests(model));
  });
}

test("renderTests with ui: GET / redirects to /ui/, an unknown path is the JSON 404, every other block unchanged", () => {
  for (const name of Object.keys(TESTS_BEFORE_UI)) {
    const model = load(name);
    const plain = renderTests(model);
    const ui = renderTests(model, { ui: true });
    assert.ok(!ui.includes('test("GET / is 404 with a JSON error"'), `${name}: no GET / is 404 block`);
    const redirect = block(ui, "GET / redirects to /ui/");
    has(redirect, "fetch(`${base}/`, { redirect: \"manual\" })", "assert.equal(r.status, 302);", 'assert.equal(r.headers.get("location"), "/ui/");');
    const unknown = block(ui, "an unknown path is 404 with a JSON error");
    has(unknown, "fetch(`${base}/no-such-route`)", "assert.equal(r.status, 404);", 'assert.equal(typeof body.error, "string");');
    // Swapping the GET / block for the two new blocks gives back the text without ui.
    const old = `${block(plain, "GET / is 404 with a JSON error")}\n});\n`;
    const swapped = `${redirect}\n});\n\n${unknown}\n});\n`;
    assert.equal(ui.replace(swapped, old), plain, `${name}: only the GET / block differs`);
    has(block(ui, "a body that is not JSON is 400 with a JSON error"), 'method: "POST"', "assert.equal(r.status, 400);");
  }
});

// ---------- field options (spec.md § Interfaces, "The spec's field options") ----------

const EVENT_FIELDS = [
  { name: "name", type: "string" },
  { name: "start", type: "string", format: "date" },
  { name: "kind", type: "string", values: ["talk", "workshop", "panel"] },
  { name: "end", type: "string", format: "date" },
  { name: "level", type: "string", values: ["easy", "hard"], default: "hard" },
];

/** The sample object literal of input<T>() as a function of n (the generated text is plain JS there). */
function sampler(text: string, T: string): (n: number) => Record<string, unknown> {
  const m = new RegExp(`async function input${T}\\(\\): Promise<Record<string, unknown>> \\{\\n  const n = next\\("${T}"\\);\\n  return (\\{.*\\});\\n\\}`).exec(text);
  assert.ok(m, `input${T}() in:\n${text}`);
  assert.ok(!m[1]!.includes("await"), "the sample has no ref to resolve");
  return new Function("n", `return ${m[1]};`) as (n: number) => Record<string, unknown>;
}

test("date samples: field i of row n is 2030-01-01 plus n x K + i days (K date fields), so a row's dates are in order and rows never overlap", () => {
  const text = renderTests(inline({ name: "Event", path: "events", fields: EVENT_FIELDS, operations: ["create", "list", "get", "update", "delete"] }));
  const sample = sampler(text, "Event");
  assert.deepEqual([1, 2, 3].map((n) => [sample(n).start, sample(n).end]), [
    ["2030-01-03", "2030-01-04"],
    ["2030-01-05", "2030-01-06"],
    ["2030-01-07", "2030-01-08"],
  ]);
  assert.equal(sample(400).start, "2032-03-11", "computed in days, across months and years (2030-01-01 + 800 days)");
  const one = sampler(renderTests(inline({ name: "Day", path: "days", fields: [{ name: "on", type: "string", format: "date", unique: true }], operations: ["create"] })), "Day");
  assert.deepEqual([1, 2].map((n) => one(n).on), ["2030-01-02", "2030-01-03"], "K = 1: one day per row, so a unique date differs per row");
});

test("values samples: the default, else the first value; a unique one cycles through the values", () => {
  const sample = sampler(renderTests(inline({ name: "Event", path: "events", fields: EVENT_FIELDS, operations: ["create"] })), "Event");
  for (const n of [1, 2, 3]) {
    assert.equal(sample(n).kind, "talk", `row ${n}: the first value`);
    assert.equal(sample(n).level, "hard", `row ${n}: the default`);
  }
  const unique = sampler(
    renderTests(inline({ name: "Slot", path: "slots", fields: [{ name: "colour", type: "string", values: ["red", "green", "blue"], unique: true }], operations: ["create", "update"] })),
    "Slot",
  );
  assert.deepEqual(new Set([1, 2, 3].map((n) => unique(n).colour)), new Set(["red", "green", "blue"]), "three rows, three values");
  assert.notEqual(unique(1).colour, unique(2).colour);
});

test("a date field that is not a date is 400; a value outside the list is 400", () => {
  const text = renderTests(inline({ name: "Event", path: "events", fields: EVENT_FIELDS, operations: ["create", "list", "get", "update", "delete"] }));
  for (const f of ["start", "end"]) {
    has(block(text, `Event: ${f === "end" ? "an" : "a"} ${f} that is not a date is 400`), "const b = await inputEvent();", `b.${f} = "not-a-date";`, `b.${f} = "2031-02-30";`, 'call("POST", "/events", b)', "400");
  }
  const kind = block(text, "Event: a kind outside its values is 400");
  has(kind, "const b = await inputEvent();", 'call("POST", "/events", b)', "400");
  const sent = /b\.kind = ("[^"]*");/.exec(kind);
  assert.ok(sent, kind);
  assert.ok(!["talk", "workshop", "panel"].includes(JSON.parse(sent[1]!) as string), `${sent[1]} is outside the values`);
  has(block(text, "Event: a level outside its values is 400"), "400");
  assert.ok(!text.includes("Event: a name that is not a date"), "a plain string gets no date test");
  assert.ok(!text.includes("Event: a name outside its values"), "a plain string gets no values test");
});

test("a unique values field with two values gets the tests that need two rows; with one it gets none", () => {
  const two = renderTests(inline({ name: "Pair", path: "pairs", fields: [{ name: "side", type: "string", values: ["left", "right"], unique: true }], operations: ["create", "update", "replace"] }));
  has(block(two, "Pair: a duplicate side in PATCH is 409; a row may keep its own side"), "const other = await makePair();", "409");
  const one = renderTests(inline({ name: "Solo", path: "solos", fields: [{ name: "side", type: "string", values: ["left"], unique: true }], operations: ["create", "update", "replace"] }));
  has(block(one, "Solo: a duplicate side is 409"), "409");
  assert.ok(!one.includes("const other ="), "no test creates two rows");
});

// ── Computed fields: values the database cannot work them out from ────────────────────────────────────

test("a computed field has a test that POSTs values Postgres cannot work it out from: 400, the database's message", () => {
  const read = (path: string): ApiModel => buildApiModel(JSON.parse(readFileSync(join(__dirname, "..", "..", path), "utf8")) as ApiSpec);
  const ratios = renderTests(read("src/fixtures/python-computed.spec.json"));
  const rules = renderTests(read("src/fixtures/python-rules.spec.json"));
  const cases: [string, string, string, string[]][] = [
    [ratios, "Ratio: a POST whose q cannot be worked out is 400", "/ratios", ["b.a = 1;", "b.b = 0;"]],
    [ratios, "Ratio: a POST whose big cannot be worked out is 400", "/ratios", ["b.n = 2147483647;"]],
    [ratios, "Ratio: a POST whose twice cannot be worked out is 400", "/ratios", ["b.a = 1.7976931348623157e+308;"]],
    [rules, "Board: a POST whose weight cannot be worked out is 400", "/boards", ["b.budget = 1.7976931348623157e+308;"]],
    [rules, "Card: a POST whose double cannot be worked out is 400", "/cards", ["b.points = 2147483647;"]],
  ].map(([text, title, path, sets]) => [text as string, title as string, path as string, sets as string[]]);
  for (const [text, title, path, sets] of cases) {
    const T = title.split(":")[0];
    assert.equal(
      block(text, title),
      [
        `test(${JSON.stringify(title)}, async () => {`,
        `  const b = await input${T}();`,
        ...sets.map((s) => `  ${s}`),
        `  const r = await call("POST", ${JSON.stringify(path)}, b);`,
        `  assert.equal(r.status, 400, JSON.stringify(r.body));`,
        `  assert.deepEqual(r.body, { error: "A value is not valid for the database" });`,
      ].join("\n"),
    );
  }
});

test("whileParent leaving out the parent's initial state: children are made under a parent moved into an allowed state", () => {
  const spec = JSON.parse(readFileSync(join(__dirname, "..", "..", "src", "fixtures", "held-parent.spec.json"), "utf8")) as ApiSpec;
  const text = renderTests(buildApiModel(spec));
  // in-review is reached through submit (no guard, no effect); closed only through a guarded close, so it is set in the database.
  has(text, "async function makeClaimIn(state: string): Promise<Row> {", '  if (state === "in-review") {', "/claims/${row.id}/submit");
  has(text, '  if (state === "closed") {', 'await db.update(schema.claims).set({ status: "closed" }).where(eq(schema.claims.id, row.id));', 'import { eq } from "drizzle-orm";');
  has(text, 'claimId: (await sharedClaim("in-review")).id', 'claimId: (await sharedClaim("closed")).id');
  has(block(text, "Assessment: GET /claims/:id/assessments lists the Claim's assessments; an unknown Claim is 404"), 'const parent = await sharedClaim("in-review");');
  has(block(text, "Verdict: deleting a Claim that still has a Verdict (restrict) is 409"), 'const parent = await sharedClaim("closed");');
  has(block(text, "Claim: assessmentCount counts its assessments"), 'const parent = await makeClaimIn("in-review");');
  // The rule's own test still makes a new parent and moves it out of the allowed states.
  has(block(text, "Assessment: adding one to a Claim that is draft is 409, and nothing is stored"), "const parent = await makeClaim();");
});

test("whileParent that allows the initial state changes nothing: orders keeps the plain shared parent", () => {
  const spec = JSON.parse(readFileSync(join(__dirname, "..", "..", "targets", "orders", "spec.json"), "utf8")) as ApiSpec;
  const text = renderTests(buildApiModel(spec));
  assert.ok(!text.includes("makeOrderIn"), "no moved parent");
  has(text, "async function sharedOrder(): Promise<Row> {", "orderId: (await sharedOrder()).id");
});

test("a parent with a beforeCreate hook: a test naming its own parent passes it to input<Child>(), so no second parent is made", () => {
  // The hook may refuse a second Application of the same Candidate to the same Opening, and the shared parents are the same.
  const spec = JSON.parse(readFileSync(join(__dirname, "..", "..", "src", "fixtures", "hooked-parent.spec.json"), "utf8")) as ApiSpec;
  const text = renderTests(buildApiModel(spec));
  has(text, "async function inputInterview(given: Record<string, unknown> = {}): Promise<Record<string, unknown>> {", "applicationId: given.applicationId ?? (await sharedApplication()).id");
  has(block(text, "Application: interviewCount counts its interviews"), "const parent = await makeApplication();", "const b = await inputInterview({ applicationId: parent.id });");
  has(block(text, "Interview: GET /applications/:id/interviews lists the Application's interviews; an unknown Application is 404"), "const b = await inputInterview({ applicationId: parent.id });");
  // Parents with no hook keep the plain body: input, then the ref set on it.
  has(text, "async function inputApplication(): Promise<Record<string, unknown>> {");
  has(block(text, "Application: deleting a Candidate that still has a Application (restrict) is 409"), "const b = await inputApplication();", "b.candidateId = parent.id;");
});

test("a resource with a beforeCreate hook gets new parents in input<Name>(), so a test that makes two rows never makes them under the same parents", () => {
  const spec = JSON.parse(readFileSync(join(__dirname, "..", "..", "src", "fixtures", "hooked-parent.spec.json"), "utf8")) as ApiSpec;
  spec.webhooks = [{ name: "hr-system", urlEnv: "HR_WEBHOOK_URL", events: ["Application.created"] }];
  const text = renderTests(buildApiModel(spec));
  has(text, "candidateId: (await makeCandidate()).id, openingId: (await makeOpening()).id");
  // The webhook test makes two applications; each now has its own candidate and opening.
  has(block(text, "Application: Application.created reaches hr-system, signed with WEBHOOK_SECRET; a failed attempt is retried later"), "const row = await makeApplication();", "await makeApplication();");
  // A resource without the hook keeps the test's shared parent.
  has(text, "applicationId: given.applicationId ?? (await sharedApplication()).id");
});
