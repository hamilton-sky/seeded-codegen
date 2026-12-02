import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDatabase } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";
import { webRoot } from "../src/server/web.ts";
import { existsSync } from "node:fs";
import path from "node:path";

let server: Server;
let base: string;
let close: () => Promise<void>;

before(async () => {
  const opened = await openDatabase();
  close = opened.close;
  server = createApp(opened.db).listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await close();
});

function call(method: string, path: string, body?: unknown) {
  return fetch(base + path, {
    method,
    redirect: "manual",
    headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe("todos API", () => {
  test("creates, reads, replaces and deletes a todo", async () => {
    const created = await call("POST", "/todos", { title: "Buy milk" });
    assert.equal(created.status, 201);
    const todo = await created.json();
    assert.equal(typeof todo.id, "string");
    assert.deepEqual({ title: todo.title, completed: todo.completed }, { title: "Buy milk", completed: false });

    const list = await call("GET", "/todos");
    assert.equal(list.status, 200);
    assert.ok((await list.json()).some((t: { id: string }) => t.id === todo.id));

    const one = await call("GET", `/todos/${todo.id}`);
    assert.equal(one.status, 200);
    assert.deepEqual(await one.json(), todo);

    const replaced = await call("PUT", `/todos/${todo.id}`, { title: "Buy oat milk", completed: true });
    assert.equal(replaced.status, 200);
    assert.deepEqual(await replaced.json(), { id: todo.id, title: "Buy oat milk", completed: true });

    const deleted = await call("DELETE", `/todos/${todo.id}`);
    assert.equal(deleted.status, 204);
    assert.equal(await deleted.text(), "");

    const gone = await call("GET", `/todos/${todo.id}`);
    assert.equal(gone.status, 404);
    assert.equal(typeof (await gone.json()).error, "string");
  });

  test("honours completed on create", async () => {
    const res = await call("POST", "/todos", { title: "Done", completed: true });
    assert.equal(res.status, 201);
    assert.equal((await res.json()).completed, true);
  });

  test("rejects bad input with 400", async () => {
    for (const body of [{}, { title: "" }, { title: "   " }, { title: 3 }, { title: "x", completed: "yes" }]) {
      const res = await call("POST", "/todos", body);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.equal(typeof (await res.json()).error, "string");
    }
    const created = await (await call("POST", "/todos", { title: "A" })).json();
    const missing = await call("PUT", `/todos/${created.id}`, { title: "B" });
    assert.equal(missing.status, 400);
    const badJson = await fetch(`${base}/todos`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{" });
    assert.equal(badJson.status, 400);
    assert.equal(typeof (await badJson.json()).error, "string");
  });

  test("unknown ids and routes are 404", async () => {
    assert.equal((await call("GET", "/todos/nope")).status, 404);
    assert.equal((await call("PUT", "/todos/nope", { title: "x", completed: false })).status, 404);
    assert.equal((await call("DELETE", "/todos/nope")).status, 404);
    const unknown = await call("GET", "/nothing-here");
    assert.equal(unknown.status, 404);
    assert.equal(typeof (await unknown.json()).error, "string");
  });

  test("serves the built UI for client routes under /ui/", { skip: !existsSync(path.join(webRoot, "index.html")) }, async () => {
    for (const route of ["/ui/", "/ui/todos", "/ui/todos/new", "/ui/todos/abc/edit"]) {
      const res = await call("GET", route);
      assert.equal(res.status, 200, route);
      assert.match(res.headers.get("content-type") ?? "", /text\/html/);
      assert.match(await res.text(), /<div id="root">/);
    }
    assert.equal((await call("GET", "/ui/assets/missing.js")).status, 404);
  });

  test("/ redirects to /ui/", async () => {
    const res = await call("GET", "/");
    assert.ok(res.status >= 300 && res.status < 400);
    assert.equal(res.headers.get("location"), "/ui/");
  });
});
