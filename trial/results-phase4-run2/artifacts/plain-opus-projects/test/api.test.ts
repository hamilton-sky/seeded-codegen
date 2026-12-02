import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { openDatabase } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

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
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : undefined };
}

async function newProject(name = "P") {
  const res = await call("POST", "/projects", { name });
  assert.equal(res.status, 201);
  return res.body as { id: string; name: string; status: string };
}

async function newTask(projectId: string, title = "T") {
  const res = await call("POST", "/tasks", { projectId, title });
  assert.equal(res.status, 201);
  return res.body as { id: string; projectId: string; title: string; status: string };
}

describe("projects", () => {
  test("create starts open and ignores status", async () => {
    const res = await call("POST", "/projects", { name: "Alpha", status: "closed" });
    assert.equal(res.status, 201);
    assert.equal(res.body.name, "Alpha");
    assert.equal(res.body.status, "open");
    assert.equal(typeof res.body.id, "string");
    const got = await call("GET", `/projects/${res.body.id}`);
    assert.deepEqual(got.body, res.body);
    const list = await call("GET", "/projects");
    assert.ok(list.body.some((p: { id: string }) => p.id === res.body.id));
  });

  test("name is required", async () => {
    for (const body of [{}, { name: "" }, { name: 3 }]) {
      const res = await call("POST", "/projects", body);
      assert.equal(res.status, 400);
      assert.equal(typeof res.body.error, "string");
    }
  });

  test("unknown ids are 404", async () => {
    assert.equal((await call("GET", "/projects/nope")).status, 404);
    assert.equal((await call("GET", "/projects/nope/tasks")).status, 404);
    assert.equal((await call("DELETE", "/projects/nope")).status, 404);
    assert.equal((await call("POST", "/projects/nope/close")).status, 404);
    assert.equal((await call("GET", "/nothing")).status, 404);
  });

  test("delete: refused with tasks, 204 without", async () => {
    const p = await newProject();
    const t = await newTask(p.id);
    const refused = await call("DELETE", `/projects/${p.id}`);
    assert.equal(refused.status, 409);
    assert.ok(refused.body.error);
    assert.equal((await call("DELETE", `/tasks/${t.id}`)).status, 204);
    const ok = await call("DELETE", `/projects/${p.id}`);
    assert.equal(ok.status, 204);
    assert.equal(ok.body, undefined);
    assert.equal((await call("GET", `/projects/${p.id}`)).status, 404);
  });

  test("close and reopen", async () => {
    const p = await newProject();
    const t = await newTask(p.id);
    assert.equal((await call("POST", `/projects/${p.id}/reopen`)).status, 409);
    assert.equal((await call("POST", `/projects/${p.id}/close`)).status, 409);
    assert.equal((await call("GET", `/projects/${p.id}`)).body.status, "open");
    await call("PATCH", `/tasks/${t.id}`, { status: "doing" });
    await call("PATCH", `/tasks/${t.id}`, { status: "done" });
    const closed = await call("POST", `/projects/${p.id}/close`);
    assert.equal(closed.status, 200);
    assert.equal(closed.body.status, "closed");
    assert.equal((await call("POST", `/projects/${p.id}/close`)).status, 409);
    const before = (await call("GET", "/tasks")).body.length;
    assert.equal((await call("POST", "/tasks", { projectId: p.id, title: "x" })).status, 409);
    assert.equal((await call("GET", "/tasks")).body.length, before);
    const reopened = await call("POST", `/projects/${p.id}/reopen`);
    assert.equal(reopened.status, 200);
    assert.equal(reopened.body.status, "open");
    assert.equal((await call("POST", "/tasks", { projectId: p.id, title: "x" })).status, 201);
  });

  test("a project with no task can be closed", async () => {
    const p = await newProject();
    assert.equal((await call("POST", `/projects/${p.id}/close`)).status, 200);
  });
});

describe("tasks", () => {
  test("create starts todo, validates input", async () => {
    const p = await newProject();
    const res = await call("POST", "/tasks", { projectId: p.id, title: "Write", status: "done" });
    assert.equal(res.status, 201);
    assert.equal(res.body.status, "todo");
    assert.equal(res.body.projectId, p.id);
    assert.equal((await call("POST", "/tasks", { projectId: p.id, title: "x", status: "bogus" })).status, 400);
    assert.equal((await call("POST", "/tasks", { projectId: p.id })).status, 400);
    assert.equal((await call("POST", "/tasks", { title: "x" })).status, 400);
    assert.equal((await call("POST", "/tasks", { projectId: "nope", title: "x" })).status, 400);
    const listed = await call("GET", `/projects/${p.id}/tasks`);
    assert.deepEqual(listed.body, [res.body]);
    assert.deepEqual((await call("GET", `/tasks/${res.body.id}`)).body, res.body);
  });

  test("status transitions", async () => {
    const p = await newProject();
    const t = await newTask(p.id, "orig");
    const skip = await call("PATCH", `/tasks/${t.id}`, { status: "done", title: "changed" });
    assert.equal(skip.status, 409);
    assert.deepEqual((await call("GET", `/tasks/${t.id}`)).body, t);
    assert.equal((await call("PATCH", `/tasks/${t.id}`, { status: "todo" })).status, 200);
    assert.equal((await call("PATCH", `/tasks/${t.id}`, { status: "nah" })).status, 400);
    assert.equal((await call("PATCH", `/tasks/${t.id}`, { status: "doing" })).body.status, "doing");
    assert.equal((await call("PATCH", `/tasks/${t.id}`, { status: "todo" })).body.status, "todo");
    await call("PATCH", `/tasks/${t.id}`, { status: "doing" });
    const done = await call("PATCH", `/tasks/${t.id}`, { status: "done", title: "new" });
    assert.equal(done.status, 200);
    assert.equal(done.body.title, "new");
    assert.equal((await call("PATCH", `/tasks/${t.id}`, { status: "doing" })).status, 409);
    assert.equal((await call("PATCH", `/tasks/${t.id}`, { status: "done" })).status, 200);
    assert.equal((await call("PATCH", "/tasks/nope", { title: "x" })).status, 404);
    assert.equal((await call("DELETE", "/tasks/nope")).status, 404);
  });
});

test("invalid JSON is a 400 with an error", async () => {
  const res = await fetch(base + "/projects", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{bad",
  });
  assert.equal(res.status, 400);
  assert.equal(typeof ((await res.json()) as { error: unknown }).error, "string");
});

const built = existsSync(fileURLToPath(new URL("../dist/web/index.html", import.meta.url)));

test("serves the built UI under /ui/", { skip: !built && "UI not built" }, async () => {
  for (const path of ["/ui/", "/ui/projects", "/ui/tasks/abc/edit", "/ui/projects/new"]) {
    const res = await fetch(base + path);
    assert.equal(res.status, 200, path);
    assert.match(res.headers.get("content-type") ?? "", /text\/html/);
    assert.match(await res.text(), /panel-frame-theme/);
  }
  const missing = await fetch(base + "/ui/assets/nope.js");
  assert.equal(missing.status, 404);
  assert.ok(((await missing.json()) as { error: unknown }).error);
});

test("root redirects to the UI", async () => {
  const res = await fetch(base + "/", { redirect: "manual" });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("location"), "/ui/");
});
