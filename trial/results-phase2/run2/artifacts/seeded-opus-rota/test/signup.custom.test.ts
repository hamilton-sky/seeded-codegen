// Hand-written tests for Signup's hooks (beforeCreate, afterCreate) and the cancel effect.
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
let seq = 0;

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
  await db.$client.exec("TRUNCATE \"signups\" CASCADE");
});

/** Calls the app as a coordinator (or another user and role) and reads the JSON answer. */
export async function call(method: string, path: string, body?: unknown, user = "coord", role = "coordinator"): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = { "x-user-id": user };
  if (role) headers["x-user-role"] = role;
  if (body !== undefined) headers["content-type"] = "application/json";
  const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

async function volunteer(): Promise<string> {
  seq++;
  const r = await call("POST", "/volunteers", { fullName: `Vol ${seq}`, phone: "+44 20 7946 0000", userName: `signup-v${seq}` });
  assert.equal(r.status, 201);
  return r.body.id;
}

async function shift(startsAt: string, endsAt: string, cap = 2): Promise<string> {
  const r = await call("POST", "/shifts", { title: "Van", startsAt, endsAt, cap });
  assert.equal(r.status, 201);
  return r.body.id;
}

test("Signup: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/signups")).status, 200);
});

test("Signup: a full shift and a second sign-up on the same shift are refused", async () => {
  const s = await shift("2032-01-01T09:00:00Z", "2032-01-01T10:00:00Z", 1);
  const v1 = await volunteer();
  const v2 = await volunteer();
  assert.equal((await call("POST", "/signups", { shiftId: s, volunteerId: v1 })).status, 201);
  assert.equal((await call("POST", "/signups", { shiftId: s, volunteerId: v1 })).status, 409);
  assert.equal((await call("POST", "/signups", { shiftId: s, volunteerId: v2 })).status, 409);
  const got = (await call("GET", `/shifts/${s}`)).body;
  assert.equal(got.filled, 1);
  assert.equal(got.spotsLeft, 0);
});

test("Signup: overlapping shifts are refused, back-to-back ones are fine", async () => {
  const a = await shift("2032-02-01T09:00:00Z", "2032-02-01T12:00:00Z");
  const b = await shift("2032-02-01T11:00:00Z", "2032-02-01T13:00:00Z");
  const c = await shift("2032-02-01T12:00:00Z", "2032-02-01T14:00:00Z");
  const v = await volunteer();
  assert.equal((await call("POST", "/signups", { shiftId: a, volunteerId: v })).status, 201);
  assert.equal((await call("POST", "/signups", { shiftId: b, volunteerId: v })).status, 409);
  assert.equal((await call("POST", "/signups", { shiftId: c, volunteerId: v })).status, 201);
});

test("Signup: an unknown shift or volunteer is a 400", async () => {
  const s = await shift("2032-03-01T09:00:00Z", "2032-03-01T10:00:00Z");
  const v = await volunteer();
  assert.equal((await call("POST", "/signups", { shiftId: "nope", volunteerId: v })).status, 400);
  assert.equal((await call("POST", "/signups", { shiftId: s, volunteerId: "nope" })).status, 400);
});

test("Signup: cancelling frees the spot and the volunteer can sign up again", async () => {
  const s = await shift("2032-04-01T09:00:00Z", "2032-04-01T10:00:00Z", 1);
  const v = await volunteer();
  const su = (await call("POST", "/signups", { shiftId: s, volunteerId: v })).body;
  const r = await call("POST", `/signups/${su.id}/cancel`);
  assert.equal(r.status, 200);
  assert.equal(r.body.status, "cancelled");
  assert.equal((await call("GET", `/shifts/${s}`)).body.spotsLeft, 1);
  assert.equal((await call("POST", "/signups", { shiftId: s, volunteerId: v })).status, 201);
});

test("Signup: a cancelled shift takes no sign-ups", async () => {
  const s = await shift("2032-05-01T09:00:00Z", "2032-05-01T10:00:00Z");
  const v = await volunteer();
  assert.equal((await call("POST", `/shifts/${s}/cancel`)).status, 200);
  assert.equal((await call("POST", "/signups", { shiftId: s, volunteerId: v })).status, 409);
});
