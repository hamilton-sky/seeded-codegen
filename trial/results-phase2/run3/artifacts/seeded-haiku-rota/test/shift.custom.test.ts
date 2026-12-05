// Hand-written tests for Shift's hooks (beforeCreate, beforeUpdate, cancel). seeded-codegen wrote this file once and never touches it
// again; the gate runs it (npm test). The generated tests in test/app.test.ts only assert what no hook can change
// (hookSets: spotsLeft): pin here what your hooks do.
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

const COORD = { "x-user-id": "coordinator-1", "x-user-role": "coordinator" };
const as = (id: string) => ({ "x-user-id": id });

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
  await db.$client.exec("TRUNCATE \"volunteers\", \"shifts\" CASCADE");
});

/** Calls the app and reads the JSON answer. */
async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: any }> {
  const r = await fetch(base + path, {
    method,
    headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

const SHIFT = { title: "Saturday sorting", startsAt: "2031-05-03T09:00:00Z", endsAt: "2031-05-03T12:00:00Z", cap: 2 };

async function newShift(over: Record<string, unknown> = {}): Promise<any> {
  const r = await call("POST", "/shifts", { ...SHIFT, ...over }, COORD);
  assert.equal(r.status, 201);
  return r.body;
}

async function newVolunteer(userName: string): Promise<any> {
  const r = await call("POST", "/volunteers", { fullName: "Ann Lee", phone: "+44 20 7946 0000", userName }, COORD);
  assert.equal(r.status, 201);
  return r.body;
}

test("Shift: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/shifts")).status, 200);
});

test("Shift: a new shift starts with every spot left", async () => {
  const s = await newShift();
  assert.equal(s.filled, 0);
  assert.equal(s.spotsLeft, 2);
});

test("Shift: refuses a shift that starts in the past", async () => {
  const r = await call("POST", "/shifts", { ...SHIFT, startsAt: "2020-01-01T09:00:00Z", endsAt: "2020-01-01T12:00:00Z" }, COORD);
  assert.equal(r.status, 400);
  assert.ok(r.body.error);
});

test("Shift: refuses a shift longer than 12 hours", async () => {
  const r = await call("POST", "/shifts", { ...SHIFT, endsAt: "2031-05-03T22:00:00Z" }, COORD);
  assert.equal(r.status, 400);
});

test("Shift: refuses an end that is not after the start", async () => {
  const r = await call("POST", "/shifts", { ...SHIFT, endsAt: "2031-05-03T08:00:00Z" }, COORD);
  assert.equal(r.status, 400);
});

test("Shift: refuses moving the times once someone has signed up", async () => {
  const s = await newShift();
  const v = await newVolunteer("ann");
  assert.equal((await call("POST", "/signups", { shiftId: s.id, volunteerId: v.id }, as("ann"))).status, 201);
  const r = await call("PATCH", `/shifts/${s.id}`, { startsAt: "2031-05-03T10:00:00Z" }, COORD);
  assert.equal(r.status, 409);
});

test("Shift: refuses a cap below the people already signed up", async () => {
  const s = await newShift({ cap: 2 });
  const a = await newVolunteer("ann");
  const b = await newVolunteer("bo");
  assert.equal((await call("POST", "/signups", { shiftId: s.id, volunteerId: a.id }, as("ann"))).status, 201);
  assert.equal((await call("POST", "/signups", { shiftId: s.id, volunteerId: b.id }, as("bo"))).status, 201);
  const r = await call("PATCH", `/shifts/${s.id}`, { cap: 1 }, COORD);
  assert.equal(r.status, 409);
});

test("Shift: cancelling cancels every sign-up and frees the spots", async () => {
  const s = await newShift({ cap: 2 });
  const a = await newVolunteer("ann");
  assert.equal((await call("POST", "/signups", { shiftId: s.id, volunteerId: a.id }, as("ann"))).status, 201);
  const r = await call("POST", `/shifts/${s.id}/cancel`, undefined, COORD);
  assert.equal(r.status, 200);
  assert.equal(r.body.status, "cancelled");
  assert.equal(r.body.spotsLeft, 2);
  const list = await call("GET", `/signups?shiftId=${s.id}`);
  assert.equal(list.body.every((x: any) => x.status === "cancelled"), true);
});
