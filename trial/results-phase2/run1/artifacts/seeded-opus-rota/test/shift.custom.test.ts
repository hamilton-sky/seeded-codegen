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
  await db.$client.exec("TRUNCATE \"shifts\" CASCADE");
});

export async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: unknown }> {
  const headers: Record<string, string> = { "x-user-id": "coord", "x-user-role": "coordinator" };
  if (body !== undefined) headers["content-type"] = "application/json";
  const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

test("Shift: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/shifts")).status, 200);
});

test("Shift: a new shift can't start in the past", async () => {
  const r = await call("POST", "/shifts", { title: "Sorting", startsAt: "2020-01-01T09:00:00Z", endsAt: "2020-01-01T12:00:00Z", cap: 3 });
  assert.equal(r.status, 400);
});

test("Shift: ends after it starts and lasts at most 12 hours", async () => {
  const a = await call("POST", "/shifts", { title: "Sorting", startsAt: "2031-05-03T12:00:00Z", endsAt: "2031-05-03T09:00:00Z", cap: 3 });
  assert.equal(a.status, 400);
  const b = await call("POST", "/shifts", { title: "Sorting", startsAt: "2031-05-03T06:00:00Z", endsAt: "2031-05-03T18:30:00Z", cap: 3 });
  assert.equal(b.status, 400);
  const c = await call("POST", "/shifts", { title: "Sorting", startsAt: "2031-05-03T06:00:00Z", endsAt: "2031-05-03T18:00:00Z", cap: 3 });
  assert.equal(c.status, 201);
});
