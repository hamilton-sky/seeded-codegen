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
  await db.$client.exec("TRUNCATE \"signups\", \"shifts\", \"volunteers\" CASCADE");
});

export async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = { "x-user-id": "coord", "x-user-role": "coordinator" };
  if (body !== undefined) headers["content-type"] = "application/json";
  const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

async function shift(startsAt: string, endsAt: string, cap = 2): Promise<string> {
  const r = await call("POST", "/shifts", { title: "Distribution", startsAt, endsAt, cap });
  assert.equal(r.status, 201);
  return r.body.id;
}

async function volunteer(userName: string): Promise<string> {
  const r = await call("POST", "/volunteers", { fullName: "Ann Example", phone: "+44 20 7946 0000", userName });
  assert.equal(r.status, 201);
  return r.body.id;
}

test("Signup: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/signups")).status, 200);
});

test("Signup: no overlapping shifts, back to back is fine", async () => {
  const v = await volunteer("ann");
  const a = await shift("2031-05-03T09:00:00Z", "2031-05-03T12:00:00Z");
  const b = await shift("2031-05-03T11:00:00Z", "2031-05-03T13:00:00Z");
  const c = await shift("2031-05-03T12:00:00Z", "2031-05-03T14:00:00Z");
  assert.equal((await call("POST", "/signups", { shiftId: a, volunteerId: v })).status, 201);
  assert.equal((await call("POST", "/signups", { shiftId: b, volunteerId: v })).status, 409);
  assert.equal((await call("POST", "/signups", { shiftId: c, volunteerId: v })).status, 201);
  assert.equal((await call("POST", "/signups", { shiftId: a, volunteerId: v })).status, 409);
});

test("Signup: filled and spots left follow sign-ups and cancels", async () => {
  const v = await volunteer("bob");
  const s = await shift("2031-06-03T09:00:00Z", "2031-06-03T12:00:00Z", 2);
  const su = await call("POST", "/signups", { shiftId: s, volunteerId: v });
  assert.equal(su.status, 201);
  let got = await call("GET", `/shifts/${s}`);
  assert.equal(got.body.filled, 1);
  assert.equal(got.body.spotsLeft, 1);
  assert.equal((await call("POST", `/signups/${su.body.id}/cancel`)).status, 200);
  got = await call("GET", `/shifts/${s}`);
  assert.equal(got.body.filled, 0);
  assert.equal(got.body.spotsLeft, 2);
  assert.equal((await call("POST", "/signups", { shiftId: s, volunteerId: v })).status, 201);
});
