import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { openDatabase } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base = "";

async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
  const res = await fetch(base + path, {
    method,
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
}

before(async () => {
  const db = await openDatabase();
  server = createServer(createApp(db));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as AddressInfo;
  base = `http://127.0.0.1:${port}`;
});

after(() => {
  server.closeAllConnections();
  server.close();
});

test("a project starts open, ignores a sent status, and can be looked up and listed", async () => {
  const created = await call("POST", "/projects", { name: "Launch", status: "closed" });
  assert.equal(created.status, 201);
  assert.equal(created.body.status, "open");
  assert.equal(created.body.name, "Launch");

  assert.equal((await call("POST", "/projects", {})).status, 400);
  assert.equal((await call("GET", "/projects/nope")).status, 404);
  assert.equal((await call("GET", `/projects/${created.body.id}`)).status, 200);
  const list = await call("GET", "/projects");
  assert.equal(list.status, 200);
  assert.ok(list.body.some((p: { id: string }) => p.id === created.body.id));
});

test("tasks follow the status rules and a refused change leaves the task as it was", async () => {
  const project = await call("POST", "/projects", { name: "Website" });
  const pid = project.body.id;

  assert.equal((await call("POST", "/tasks", { title: "No project" })).status, 400);
  assert.equal((await call("POST", "/tasks", { projectId: "nope", title: "x" })).status, 400);
  assert.equal((await call("POST", "/tasks", { projectId: pid, title: "x", status: "bogus" })).status, 400);

  const created = await call("POST", "/tasks", { projectId: pid, title: "Draft", status: "done" });
  assert.equal(created.status, 201);
  assert.equal(created.body.status, "todo");
  const tid = created.body.id;

  const skip = await call("PATCH", `/tasks/${tid}`, { title: "Renamed", status: "done" });
  assert.equal(skip.status, 409);
  const unchanged = await call("GET", `/tasks/${tid}`);
  assert.equal(unchanged.body.title, "Draft");
  assert.equal(unchanged.body.status, "todo");

  assert.equal((await call("PATCH", `/tasks/${tid}`, { status: "bogus" })).status, 400);
  assert.equal((await call("PATCH", `/tasks/${tid}`, { status: "todo" })).status, 200);
  assert.equal((await call("PATCH", `/tasks/${tid}`, { status: "doing" })).body.status, "doing");
  assert.equal((await call("PATCH", `/tasks/${tid}`, { status: "todo" })).body.status, "todo");
  assert.equal((await call("PATCH", `/tasks/${tid}`, { status: "doing" })).body.status, "doing");
  assert.equal((await call("PATCH", `/tasks/${tid}`, { status: "done", title: "Final" })).body.title, "Final");

  assert.equal((await call("GET", `/projects/${pid}/tasks`)).body.length, 1);
  assert.equal((await call("GET", "/projects/nope/tasks")).status, 404);
  assert.equal((await call("PATCH", "/tasks/nope", { status: "doing" })).status, 404);
});

test("closing, reopening and deleting follow the project rules", async () => {
  const project = await call("POST", "/projects", { name: "Books" });
  const pid = project.body.id;
  const task = await call("POST", "/tasks", { projectId: pid, title: "Read" });
  const tid = task.body.id;

  assert.equal((await call("DELETE", `/projects/${pid}`)).status, 409);
  assert.equal((await call("POST", `/projects/${pid}/close`)).status, 409);

  await call("PATCH", `/tasks/${tid}`, { status: "doing" });
  await call("PATCH", `/tasks/${tid}`, { status: "done" });
  const closed = await call("POST", `/projects/${pid}/close`);
  assert.equal(closed.status, 200);
  assert.equal(closed.body.status, "closed");
  assert.equal((await call("POST", `/projects/${pid}/close`)).status, 409);
  assert.equal((await call("POST", "/tasks", { projectId: pid, title: "Late" })).status, 409);

  const reopened = await call("POST", `/projects/${pid}/reopen`);
  assert.equal(reopened.body.status, "open");
  assert.equal((await call("POST", `/projects/${pid}/reopen`)).status, 409);

  assert.equal((await call("DELETE", `/tasks/${tid}`)).status, 204);
  assert.equal((await call("DELETE", `/tasks/${tid}`)).status, 404);
  assert.equal((await call("DELETE", `/projects/${pid}`)).status, 204);
  assert.equal((await call("GET", `/projects/${pid}`)).status, 404);
  assert.equal((await call("GET", "/nothing-here")).status, 404);
});
