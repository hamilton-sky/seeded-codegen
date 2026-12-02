import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDatabase, type Db } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let db: Db;
let server: Server;
let base: string;

before(async () => {
  db = await openDatabase();
  server = createApp(db).listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  server.close();
  await db.$client.close();
});

async function call(method: string, path: string, body?: unknown) {
  const hasBody = body !== undefined;
  const res = await fetch(base + path, {
    method,
    headers: hasBody ? { "Content-Type": "application/json" } : {},
    body: hasBody ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });
  const text = await res.text();
  return { status: res.status, text, body: text ? (JSON.parse(text) as Record<string, unknown>) : undefined };
}

describe("todos API", () => {
  it("adds a todo that is not completed unless asked", async () => {
    const res = await call("POST", "/todos", { title: "  buy milk  " });
    assert.equal(res.status, 201);
    assert.equal(typeof res.body?.id, "string");
    assert.equal(res.body?.title, "buy milk");
    assert.equal(res.body?.completed, false);
  });

  it("adds a todo that is completed when asked", async () => {
    const res = await call("POST", "/todos", { title: "done already", completed: true });
    assert.equal(res.status, 201);
    assert.equal(res.body?.completed, true);
  });

  it("refuses a blank or missing title with 400 and an error", async () => {
    for (const body of [{ title: "" }, { title: "   " }, {}, { title: 5 }]) {
      const res = await call("POST", "/todos", body);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.match(String(res.body?.error), /^bad request/);
    }
  });

  it("refuses malformed JSON with 400 and a JSON error", async () => {
    const res = await fetch(base + "/todos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{not json",
    });
    assert.equal(res.status, 400);
    assert.ok(((await res.json()) as { error: unknown }).error);
  });

  it("lists todos and looks one up by id", async () => {
    const created = await call("POST", "/todos", { title: "look me up" });
    const id = String(created.body?.id);

    const list = await call("GET", "/todos");
    assert.equal(list.status, 200);
    assert.ok((list.body as unknown as Array<{ id: string }>).some((t) => t.id === id));

    const one = await call("GET", `/todos/${id}`);
    assert.equal(one.status, 200);
    assert.equal(one.body?.title, "look me up");
  });

  it("answers 404 with an error for an unknown id", async () => {
    const res = await call("GET", "/todos/nope");
    assert.equal(res.status, 404);
    assert.equal(res.body?.error, "not found");
  });

  it("replaces title and completed; both are required", async () => {
    const created = await call("POST", "/todos", { title: "old" });
    const id = String(created.body?.id);

    const missing = await call("PUT", `/todos/${id}`, { title: "new" });
    assert.equal(missing.status, 400);

    const res = await call("PUT", `/todos/${id}`, { title: "new", completed: true });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { id, title: "new", completed: true });

    const blank = await call("PUT", `/todos/${id}`, { title: " ", completed: true });
    assert.equal(blank.status, 400);
  });

  it("answers 404 when replacing an unknown todo", async () => {
    const res = await call("PUT", "/todos/nope", { title: "x", completed: false });
    assert.equal(res.status, 404);
  });

  it("deletes a todo with 204 and no body, then it is gone", async () => {
    const created = await call("POST", "/todos", { title: "bye" });
    const id = String(created.body?.id);

    const res = await call("DELETE", `/todos/${id}`);
    assert.equal(res.status, 204);
    assert.equal(res.text, "");

    assert.equal((await call("GET", `/todos/${id}`)).status, 404);
    assert.equal((await call("DELETE", `/todos/${id}`)).status, 404);
  });

  it("answers unknown routes with a JSON 404", async () => {
    const res = await call("GET", "/nothing-here");
    assert.equal(res.status, 404);
    assert.equal(res.body?.error, "not found");
  });

  it("redirects / to /ui/", async () => {
    const res = await call("GET", "/");
    assert.equal(res.status, 302);
  });
});
