import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDatabase, type Db } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";
import type { Todo } from "../src/shared/todo.ts";

let db: Db;
let server: Server;
let base: string;

before(async () => {
  db = await openDatabase();
  const app = createApp(db);
  server = await new Promise<Server>((resolve) => {
    const started = app.listen(0, "127.0.0.1", () => resolve(started));
  });
  const { port } = server.address() as AddressInfo;
  base = `http://127.0.0.1:${port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await db.$client.close();
});

async function call(method: string, path: string, body?: unknown, rawBody?: string) {
  const headers: Record<string, string> = {};
  let payload: string | undefined;
  if (rawBody !== undefined) {
    headers["content-type"] = "application/json";
    payload = rawBody;
  } else if (body !== undefined) {
    headers["content-type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const response = await fetch(base + path, { method, headers, body: payload, redirect: "manual" });
  const text = await response.text();
  return { status: response.status, json: text ? (JSON.parse(text) as unknown) : undefined, headers: response.headers };
}

async function createTodo(title: string, completed?: boolean): Promise<Todo> {
  const res = await call("POST", "/todos", completed === undefined ? { title } : { title, completed });
  assert.equal(res.status, 201);
  return res.json as Todo;
}

test("creating a todo returns it with a server id, not completed by default", async () => {
  const res = await call("POST", "/todos", { title: "buy milk" });
  assert.equal(res.status, 201);
  const todo = res.json as Todo;
  assert.equal(typeof todo.id, "string");
  assert.ok(todo.id.length > 0);
  assert.equal(todo.title, "buy milk");
  assert.equal(todo.completed, false);
});

test("a todo can be created already completed", async () => {
  const todo = await createTodo("done already", true);
  assert.equal(todo.completed, true);
});

test("a blank or missing title is a 400 with a JSON error", async () => {
  for (const body of [{ title: "" }, { title: "   " }, {}]) {
    const res = await call("POST", "/todos", body);
    assert.equal(res.status, 400);
    const error = (res.json as { error: string }).error;
    assert.match(error, /bad request/);
  }
});

test("malformed JSON is a 400 with a JSON error", async () => {
  const res = await call("POST", "/todos", undefined, "{not json");
  assert.equal(res.status, 400);
  assert.match((res.json as { error: string }).error, /bad request/);
});

test("list returns all todos and get returns one by id", async () => {
  const first = await createTodo("list me");
  const list = await call("GET", "/todos");
  assert.equal(list.status, 200);
  const todos = list.json as Todo[];
  assert.ok(todos.some((todo) => todo.id === first.id));

  const one = await call("GET", `/todos/${first.id}`);
  assert.equal(one.status, 200);
  assert.deepEqual(one.json, first);
});

test("an unknown id is a 404 that says not found", async () => {
  for (const method of ["GET", "PUT", "DELETE"]) {
    const res = await call(method, "/todos/nope", method === "PUT" ? { title: "x", completed: true } : undefined);
    assert.equal(res.status, 404);
    assert.deepEqual(res.json, { error: "not found" });
  }
});

test("put replaces the title and completed state and needs both", async () => {
  const todo = await createTodo("old title");

  const missing = await call("PUT", `/todos/${todo.id}`, { title: "new title" });
  assert.equal(missing.status, 400);

  const blank = await call("PUT", `/todos/${todo.id}`, { title: " ", completed: true });
  assert.equal(blank.status, 400);

  const res = await call("PUT", `/todos/${todo.id}`, { title: "new title", completed: true });
  assert.equal(res.status, 200);
  assert.deepEqual(res.json, { id: todo.id, title: "new title", completed: true });
});

test("delete removes the todo", async () => {
  const todo = await createTodo("to delete");
  const res = await call("DELETE", `/todos/${todo.id}`);
  assert.equal(res.status, 200);
  assert.deepEqual(res.json, { id: todo.id, deleted: true });

  const after = await call("GET", `/todos/${todo.id}`);
  assert.equal(after.status, 404);
});

test("an unknown route is a JSON 404", async () => {
  const res = await call("GET", "/nothing-here");
  assert.equal(res.status, 404);
  assert.deepEqual(res.json, { error: "not found" });
});

test("the root redirects to the UI", async () => {
  const res = await call("GET", "/");
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("location"), "/ui/");
});
