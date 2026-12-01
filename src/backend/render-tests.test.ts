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
  const start = text.indexOf(`test(${JSON.stringify(title)}, async () => {\n`);
  const titles = [...text.matchAll(/^test\(("(?:[^"\\]|\\.)*")/gm)].map((m) => m[1]).join("\n");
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

/** sha256 of renderTests(model) for each example spec, taken before the `ui` option existed (commit 1ed3c0d). */
const TESTS_BEFORE_UI: Record<string, string> = {
  todos: "91e55d610fdf730338afe371605e73b0333d7ff10e99d26413857334d23933a0",
  books: "8522f54f24b86bc45e59dace68e299ae3289c6f987db8fbdd4a6e036891404a5",
  contacts: "2a6e4f66c9d8358d0034a68e511aa67245dccb31567fde8de62c0da07b4cb38b",
  inventory: "a4d1cebd9c6dcf28fada42a66b27c9afae17a90d9a8f59a323649b7ada798cea",
  blog: "01a85eb76ae271e431c4a05dd507fe6c1f282e395a6022b58afdedda7064d2cd",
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
