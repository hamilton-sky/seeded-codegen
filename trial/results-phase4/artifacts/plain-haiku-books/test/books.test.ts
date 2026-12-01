import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDatabase } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base: string;

before(async () => {
  const db = await openDatabase();
  server = createApp(db).listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  const { port } = server.address() as AddressInfo;
  base = `http://127.0.0.1:${port}`;
});

after(() => new Promise<void>((resolve) => server.close(() => resolve())));

async function api(method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
  const init: RequestInit = { method, redirect: "manual" };
  if (body !== undefined) {
    init.headers = { "content-type": "application/json" };
    init.body = typeof body === "string" ? body : JSON.stringify(body);
  }
  const res = await fetch(base + path, init);
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const dune = { title: "Dune", author: "Frank Herbert", isbn: "978-0441013593", price: 9.99 };
const emma = { title: "Emma", author: "Jane Austen", isbn: "978-0141439587", price: 0 };

test("creates, reads and lists books", async () => {
  const created = await api("POST", "/books", dune);
  assert.equal(created.status, 201);
  assert.equal(typeof created.body.id, "string");
  assert.deepEqual({ ...created.body, id: undefined }, { ...dune, id: undefined });

  const one = await api("GET", `/books/${created.body.id}`);
  assert.equal(one.status, 200);
  assert.equal(one.body.title, "Dune");

  const all = await api("GET", "/books");
  assert.equal(all.status, 200);
  assert.ok(all.body.some((b: { id: string }) => b.id === created.body.id));
});

test("refuses a second book with the same ISBN as a conflict", async () => {
  const res = await api("POST", "/books", { ...emma, isbn: dune.isbn });
  assert.equal(res.status, 409);
  assert.equal(typeof res.body.error, "string");
});

test("refuses bad input as a bad request with a JSON error", async () => {
  const missing = await api("POST", "/books", { title: "X", author: "Y", isbn: "1" });
  assert.equal(missing.status, 400);
  assert.match(missing.body.error, /bad request/);

  const negative = await api("POST", "/books", { ...emma, isbn: "neg", price: -1 });
  assert.equal(negative.status, 400);

  const textPrice = await api("POST", "/books", { ...emma, isbn: "txt", price: "5" });
  assert.equal(textPrice.status, 400);

  const notJson = await api("POST", "/books", "{nope");
  assert.equal(notJson.status, 400);
  assert.equal(typeof notJson.body.error, "string");
});

test("unknown ids are not found", async () => {
  const res = await api("GET", "/books/nope");
  assert.equal(res.status, 404);
  assert.match(res.body.error, /not found/);
});

test("filters the list by an exact author", async () => {
  await api("POST", "/books", { ...emma, isbn: "filter-1" });
  const only = await api("GET", "/books?author=Jane%20Austen");
  assert.equal(only.status, 200);
  assert.ok(only.body.length >= 1);
  assert.ok(only.body.every((b: { author: string }) => b.author === "Jane Austen"));

  const partial = await api("GET", "/books?author=Jane");
  assert.deepEqual(partial.body, []);
});

test("changes a book and keeps ISBNs unique", async () => {
  const a = await api("POST", "/books", { title: "A", author: "Au", isbn: "upd-a", price: 1 });
  const b = await api("POST", "/books", { title: "B", author: "Au", isbn: "upd-b", price: 2 });

  const put = await api("PUT", `/books/${a.body.id}`, { title: "A2", author: "Au", isbn: "upd-a", price: 3 });
  assert.equal(put.status, 200);
  assert.equal(put.body.title, "A2");
  assert.equal(put.body.price, 3);

  const clash = await api("PUT", `/books/${a.body.id}`, { title: "A2", author: "Au", isbn: "upd-b", price: 3 });
  assert.equal(clash.status, 409);

  const patched = await api("PATCH", `/books/${b.body.id}`, { price: 4.5 });
  assert.equal(patched.status, 200);
  assert.equal(patched.body.price, 4.5);
  assert.equal(patched.body.isbn, "upd-b");

  const missing = await api("PUT", "/books/nope", { title: "A", author: "Au", isbn: "zz", price: 1 });
  assert.equal(missing.status, 404);
});

test("deletes a book", async () => {
  const created = await api("POST", "/books", { title: "Gone", author: "Nobody", isbn: "del-1", price: 1 });
  const del = await api("DELETE", `/books/${created.body.id}`);
  assert.equal(del.status, 200);
  const again = await api("GET", `/books/${created.body.id}`);
  assert.equal(again.status, 404);
});

test("unknown routes are JSON 404s and / redirects to the UI", async () => {
  const missing = await api("GET", "/no-such-route");
  assert.equal(missing.status, 404);
  assert.equal(missing.body.error, "not found");

  const root = await fetch(base + "/", { redirect: "manual" });
  assert.equal(root.status, 302);
  assert.equal(root.headers.get("location"), "/ui/");
});
