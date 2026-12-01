import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDatabase } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";
import { bookInput } from "../src/shared/books.ts";

let server: Server;
let base: string;
let closeDb: () => Promise<void>;

before(async () => {
  const { db, close } = await openDatabase();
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
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : undefined };
}

const dune = { title: "Dune", author: "Frank Herbert", isbn: "978-0441013593", price: 9.99 };

describe("shared schema", () => {
  test("accepts a valid book and refuses a negative price", () => {
    assert.equal(bookInput.safeParse(dune).success, true);
    assert.equal(bookInput.safeParse({ ...dune, price: -1 }).success, false);
    assert.equal(bookInput.safeParse({ ...dune, price: "9" }).success, false);
    assert.equal(bookInput.safeParse({ ...dune, title: " " }).success, false);
  });
});

describe("/books", () => {
  let id: string;

  test("creates a book with a server id", async () => {
    const res = await call("POST", "/books", dune);
    assert.equal(res.status, 201);
    assert.equal(typeof res.body.id, "string");
    assert.deepEqual({ ...res.body, id: undefined }, { ...dune, id: undefined });
    id = res.body.id;
  });

  test("refuses a duplicate ISBN with 409", async () => {
    const res = await call("POST", "/books", { ...dune, title: "Other" });
    assert.equal(res.status, 409);
    assert.equal(typeof res.body.error, "string");
  });

  test("refuses bad input with 400", async () => {
    for (const body of [{}, { ...dune, isbn: "x1", price: -5 }, { title: "A", author: "B", isbn: "C" }]) {
      const res = await call("POST", "/books", body);
      assert.equal(res.status, 400);
      assert.equal(typeof res.body.error, "string");
    }
    const malformed = await call("POST", "/books", "{not json");
    assert.equal(malformed.status, 400);
    assert.equal(typeof malformed.body.error, "string");
  });

  test("lists and filters by author exactly", async () => {
    await call("POST", "/books", { title: "Emma", author: "Jane Austen", isbn: "111", price: 0 });
    const all = await call("GET", "/books");
    assert.equal(all.body.length, 2);
    const austen = await call("GET", "/books?author=Jane%20Austen");
    assert.deepEqual(austen.body.map((b: { title: string }) => b.title), ["Emma"]);
    const partial = await call("GET", "/books?author=Jane");
    assert.deepEqual(partial.body, []);
  });

  test("gets, updates and deletes one book", async () => {
    assert.equal((await call("GET", `/books/${id}`)).body.title, "Dune");
    const put = await call("PUT", `/books/${id}`, { ...dune, price: 12 });
    assert.equal(put.status, 200);
    assert.equal(put.body.price, 12);
    const patch = await call("PATCH", `/books/${id}`, { title: "Dune Messiah" });
    assert.equal(patch.body.title, "Dune Messiah");
    assert.equal((await call("PUT", `/books/${id}`, { ...dune, isbn: "111" })).status, 409);
    assert.equal((await call("PUT", `/books/${id}`, { ...dune, price: -1 })).status, 400);
    assert.equal((await call("DELETE", `/books/${id}`)).status, 204);
    assert.equal((await call("GET", `/books/${id}`)).status, 404);
  });

  test("unknown ids and routes are JSON 404s", async () => {
    for (const [method, path] of [["GET", "/books/nope"], ["PUT", "/books/nope"], ["DELETE", "/books/nope"], ["GET", "/nothing"]]) {
      const res = await call(method!, path!, method === "PUT" ? dune : undefined);
      assert.equal(res.status, 404, `${method} ${path}`);
      assert.equal(typeof res.body.error, "string");
    }
  });

  test("/ redirects to /ui/", async () => {
    const res = await fetch(base + "/", { redirect: "manual" });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("location"), "/ui/");
  });
});
