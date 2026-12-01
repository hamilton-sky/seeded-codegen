import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDatabase } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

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

function send(method: string, path: string, body?: unknown) {
  return fetch(base + path, {
    method,
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

test("create, read, list, replace and delete a todo", async () => {
  let res = await send("POST", "/todos", { title: "Buy milk" });
  assert.equal(res.status, 201);
  const created = await res.json();
  assert.equal(typeof created.id, "string");
  assert.equal(created.title, "Buy milk");
  assert.equal(created.completed, false);

  res = await send("GET", `/todos/${created.id}`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), created);

  res = await send("GET", "/todos");
  const list = await res.json();
  assert.ok(list.some((t: { id: string }) => t.id === created.id));

  res = await send("PUT", `/todos/${created.id}`, { title: "Buy oat milk", completed: true });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { id: created.id, title: "Buy oat milk", completed: true });

  res = await send("DELETE", `/todos/${created.id}`);
  assert.equal(res.status, 204);
  res = await send("GET", `/todos/${created.id}`);
  assert.equal(res.status, 404);
  assert.equal(typeof (await res.json()).error, "string");
});

test("a todo can be created completed", async () => {
  const res = await send("POST", "/todos", { title: "Done", completed: true });
  assert.equal(res.status, 201);
  assert.equal((await res.json()).completed, true);
});

test("bad input is a 400 with an error", async () => {
  for (const body of [{}, { title: "" }, { title: "   " }, { title: 3 }, { title: "x", completed: "yes" }]) {
    const res = await send("POST", "/todos", body);
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.equal(typeof (await res.json()).error, "string");
  }
  const created = await (await send("POST", "/todos", { title: "A" })).json();
  for (const body of [{ title: "B" }, { completed: true }, { title: "", completed: false }]) {
    const res = await send("PUT", `/todos/${created.id}`, body);
    assert.equal(res.status, 400, JSON.stringify(body));
  }
  const res = await fetch(`${base}/todos`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{oops",
  });
  assert.equal(res.status, 400);
  assert.equal(typeof (await res.json()).error, "string");
});

test("unknown ids and routes are 404", async () => {
  assert.equal((await send("GET", "/todos/nope")).status, 404);
  assert.equal((await send("PUT", "/todos/nope", { title: "x", completed: false })).status, 404);
  assert.equal((await send("DELETE", "/todos/nope")).status, 404);
  const res = await send("GET", "/nothing-here");
  assert.equal(res.status, 404);
  assert.equal(typeof (await res.json()).error, "string");
});

test("the built UI is served under /ui/ for client routes", { skip: !existsSync("dist/web/index.html") && "UI not built" }, async () => {
  for (const path of ["/ui/", "/ui/todos", "/ui/todos/new", "/ui/todos/abc/edit"]) {
    const res = await fetch(base + path);
    assert.equal(res.status, 200, path);
    assert.match(res.headers.get("content-type") ?? "", /text\/html/);
    assert.match(await res.text(), /panel-frame-theme/);
  }
  assert.equal((await fetch(`${base}/ui/assets/missing.js`)).status, 404);
});

test("/ redirects to /ui/", async () => {
  const res = await fetch(`${base}/`, { redirect: "manual" });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("location"), "/ui/");
});
