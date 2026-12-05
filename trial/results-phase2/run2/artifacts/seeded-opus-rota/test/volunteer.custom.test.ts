// Hand-written tests for Volunteer's hooks (beforeCreate, beforeDelete).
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
  await db.$client.exec("TRUNCATE \"volunteers\" CASCADE");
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

test("Volunteer: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/volunteers")).status, 200);
});

test("Volunteer: a user name is taken once", async () => {
  const body = { fullName: "Ann Lee", phone: "+44 20 7946 0000", userName: "ann" };
  assert.equal((await call("POST", "/volunteers", body)).status, 201);
  assert.equal((await call("POST", "/volunteers", { ...body, fullName: "Other" })).status, 409);
});

test("Volunteer: removing a volunteer removes their sign-ups and frees their spots", async () => {
  const v = (await call("POST", "/volunteers", { fullName: "Bo Ray", phone: "+44 20 7946 0000", userName: "bo" })).body;
  const s = (await call("POST", "/shifts", { title: "Distribution", startsAt: "2033-01-01T09:00:00Z", endsAt: "2033-01-01T11:00:00Z", cap: 3 })).body;
  const su = (await call("POST", "/signups", { shiftId: s.id, volunteerId: v.id })).body;
  assert.equal((await call("GET", `/shifts/${s.id}`)).body.spotsLeft, 2);
  assert.equal((await call("DELETE", `/volunteers/${v.id}`)).status, 204);
  assert.equal((await call("GET", `/signups/${su.id}`)).status, 404);
  assert.equal((await call("GET", `/shifts/${s.id}`)).body.spotsLeft, 3);
});
