import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { existsSync } from "node:fs";
import type { Server } from "node:http";
import { openDb } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";
import { bookInputSchema, parsePriceText } from "../src/shared/books.ts";

let server: Server;
let base = "";
let closeDb: () => Promise<void>;

before(async () => {
  const { db, close } = await openDb();
  closeDb = close;
  server = createApp(db).listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await closeDb();
});

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    redirect: "manual",
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined, headers: res.headers };
}

const dune = { title: "Dune", author: "Frank Herbert", isbn: "978-0441013593", price: 9.99 };

describe("books API", () => {
  let id = "";

  test("creates a book", async () => {
    const r = await call("POST", "/books", dune);
    assert.equal(r.status, 201);
    assert.equal(typeof r.body.id, "string");
    assert.deepEqual({ ...r.body, id: undefined }, { ...dune, id: undefined });
    id = r.body.id;
  });

  test("refuses a duplicate ISBN with 409", async () => {
    const r = await call("POST", "/books", { ...dune, title: "Other" });
    assert.equal(r.status, 409);
    assert.equal(typeof r.body.error, "string");
  });

  test("refuses bad input with 400", async () => {
    for (const body of [
      { ...dune, isbn: "x1", price: -1 },
      { ...dune, isbn: "x2", price: "5" },
      { title: "No author", isbn: "x3", price: 1 },
      { ...dune, isbn: "x4", title: "" },
    ]) {
      const r = await call("POST", "/books", body);
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.equal(typeof r.body.error, "string");
    }
  });

  test("refuses malformed JSON with 400", async () => {
    const res = await fetch(base + "/books", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{" });
    assert.equal(res.status, 400);
    assert.equal(typeof (await res.json()).error, "string");
  });

  test("lists and filters by author", async () => {
    await call("POST", "/books", { title: "Emma", author: "Jane Austen", isbn: "111", price: 0 });
    const all = await call("GET", "/books");
    assert.equal(all.status, 200);
    assert.equal(all.body.length, 2);
    const austen = await call("GET", "/books?author=Jane%20Austen");
    assert.deepEqual(austen.body.map((b: { title: string }) => b.title), ["Emma"]);
    const partial = await call("GET", "/books?author=Jane");
    assert.equal(partial.body.length, 0);
  });

  test("looks up, changes and deletes", async () => {
    assert.equal((await call("GET", `/books/${id}`)).body.title, "Dune");
    assert.equal((await call("GET", "/books/nope")).status, 404);

    const changed = await call("PUT", `/books/${id}`, { ...dune, price: 12 });
    assert.equal(changed.status, 200);
    assert.equal(changed.body.price, 12);

    const patched = await call("PATCH", `/books/${id}`, { title: "Dune (2nd ed.)" });
    assert.equal(patched.status, 200);
    assert.equal(patched.body.title, "Dune (2nd ed.)");

    assert.equal((await call("PUT", `/books/${id}`, { ...dune, isbn: "111" })).status, 409);
    assert.equal((await call("PUT", `/books/${id}`, { ...dune, price: -3 })).status, 400);
    assert.equal((await call("PUT", "/books/nope", dune)).status, 404);

    const del = await call("DELETE", `/books/${id}`);
    assert.equal(del.status, 204);
    assert.equal(del.body, undefined);
    assert.equal((await call("DELETE", `/books/${id}`)).status, 404);
  });

  test("unknown routes are JSON 404s and / redirects to /ui/", async () => {
    const r = await call("GET", "/nothing");
    assert.equal(r.status, 404);
    assert.equal(typeof r.body.error, "string");
    const home = await fetch(base + "/", { redirect: "manual" });
    assert.equal(home.status, 302);
    assert.equal(home.headers.get("location"), "/ui/");
  });
});

describe("UI serving", () => {
  const built = existsSync(new URL("../dist/web/index.html", import.meta.url));

  test("client routes get index.html with the theme bootstrap", { skip: !built && "UI not built" }, async () => {
    for (const path of ["/ui/", "/ui/books", "/ui/books/new", "/ui/books/abc/edit"]) {
      const res = await fetch(base + path);
      assert.equal(res.status, 200, path);
      const html = await res.text();
      assert.match(html, /<div id="root">/);
      assert.match(html, /panel-frame-theme/);
    }
    assert.equal((await fetch(base + "/ui/assets/missing.js")).status, 404);
  });
});

describe("shared schema", () => {
  test("price text is kept for the check", () => {
    assert.equal(parsePriceText("1.5"), 1.5);
    assert.equal(parsePriceText("12abc"), "12abc");
    assert.equal(parsePriceText(""), undefined);
    assert.equal(bookInputSchema.safeParse({ ...dune, price: parsePriceText("12abc") }).success, false);
  });
});
