import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDb, type Db } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let db: Db;
let server: Server;
let base: string;

before(async () => {
  db = await openDb();
  server = createApp(db).listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  server.close();
  await db.$client.close();
});

beforeEach(async () => {
  await db.$client.exec("TRUNCATE \"sessions\" CASCADE");
});

export async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: unknown }> {
  const r = await fetch(base + path, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

let n = 0;
async function room(): Promise<string> {
  const r = await call("POST", "/rooms", { name: `Room ${Date.now()}-${n++}`, capacity: 100 });
  assert.equal(r.status, 201);
  return (r.body as { id: string }).id;
}
async function speaker(): Promise<string> {
  const r = await call("POST", "/speakers", { fullName: `Speaker ${n}`, email: `s${Date.now()}-${n++}@example.com` });
  assert.equal(r.status, 201);
  return (r.body as { id: string }).id;
}
function session(roomId: string, speakerIds: string[], startsAt = "2031-09-15T09:00:00Z", endsAt = "2031-09-15T10:00:00Z") {
  return { title: "A good talk", roomId, startsAt, endsAt, level: "intro", tracks: ["ai"], speakerIds };
}

test("Session: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/sessions")).status, 200);
});

test("Session: a session shorter than 15 minutes is refused", async () => {
  const r = await call("POST", "/sessions", session(await room(), [await speaker()], "2031-09-15T09:00:00Z", "2031-09-15T09:10:00Z"));
  assert.equal(r.status, 400);
});

test("Session: a speaker can't be in two sessions at once", async () => {
  const sp = await speaker();
  assert.equal((await call("POST", "/sessions", session(await room(), [sp]))).status, 201);
  const r = await call("POST", "/sessions", session(await room(), [sp], "2031-09-15T09:30:00Z", "2031-09-15T10:30:00Z"));
  assert.equal(r.status, 409);
  const ok = await call("POST", "/sessions", session(await room(), [sp], "2031-09-15T10:00:00Z", "2031-09-15T11:00:00Z"));
  assert.equal(ok.status, 201);
});

test("Session: publishing without an abstract is refused; a cancelled session can't be changed", async () => {
  const r = await call("POST", "/sessions", session(await room(), [await speaker()]));
  assert.equal(r.status, 201);
  const id = (r.body as { id: string }).id;
  assert.equal((await call("POST", `/sessions/${id}/publish`)).status, 409);
  assert.equal((await call("POST", `/sessions/${id}/cancel`)).status, 200);
  assert.equal((await call("PATCH", `/sessions/${id}`, { title: "Another title" })).status, 409);
});
