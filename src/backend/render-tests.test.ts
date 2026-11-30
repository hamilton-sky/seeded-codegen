import { test } from "node:test";
import { strict as assert } from "node:assert";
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
  has(b, "const parent = await makeAuthor();", "b.authorId = parent.id;", 'await post("/posts", b);', "call(\"DELETE\", `/authors/${parent.id}`)", "409");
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
  has(text, "async function makeAuthor(): Promise<Row>", "async function inputPost(): Promise<Record<string, unknown>>", "authorId: (await makeAuthor()).id");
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
