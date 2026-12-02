import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { openDb } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

test("books API", async () => {
  const db = await openDb();
  const server = createApp(db).listen(0, "127.0.0.1");
  await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = (method: string, path: string, body?: unknown) =>
    fetch(base + path, {
      method,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });

  try {
    const dune = { title: "Dune", author: "Frank Herbert", isbn: "9780441013593", price: 9.99 };

    let res = await call("POST", "/books", dune);
    assert.equal(res.status, 201);
    const created = (await res.json()) as { id: string; price: number };
    assert.equal(created.price, 9.99);

    res = await call("POST", "/books", { ...dune, title: "Copy" });
    assert.equal(res.status, 409);
    assert.ok(((await res.json()) as { error: string }).error);

    res = await call("POST", "/books", { ...dune, isbn: "1", price: -1 });
    assert.equal(res.status, 400);
    assert.match(((await res.json()) as { error: string }).error, /bad request/);

    res = await call("POST", "/books", { title: "No price", author: "A", isbn: "2" });
    assert.equal(res.status, 400);
    await res.body?.cancel();

    res = await call("GET", "/books?author=Frank%20Herbert");
    assert.equal(res.status, 200);
    assert.equal(((await res.json()) as unknown[]).length, 1);

    res = await call("GET", "/books?author=frank");
    assert.equal(((await res.json()) as unknown[]).length, 0);

    res = await call("GET", `/books/${created.id}`);
    assert.equal(res.status, 200);
    await res.body?.cancel();

    res = await call("GET", "/books/nope");
    assert.equal(res.status, 404);
    assert.match(((await res.json()) as { error: string }).error, /not found/);

    res = await call("PATCH", `/books/${created.id}`, { price: 5 });
    assert.equal(((await res.json()) as { price: number }).price, 5);

    const other = await call("POST", "/books", { ...dune, isbn: "111" });
    const otherBook = (await other.json()) as { id: string };
    res = await call("PUT", `/books/${otherBook.id}`, { ...dune, isbn: "9780441013593" });
    assert.equal(res.status, 409);
    await res.body?.cancel();

    res = await call("DELETE", `/books/${created.id}`);
    assert.equal(res.status, 204);
    res = await call("DELETE", `/books/${created.id}`);
    assert.equal(res.status, 404);
    await res.body?.cancel();

    res = await call("GET", "/nothing-here");
    assert.equal(res.status, 404);
    await res.body?.cancel();
  } finally {
    server.close();
    server.closeAllConnections();
    await db.$client.close();
  }
});
