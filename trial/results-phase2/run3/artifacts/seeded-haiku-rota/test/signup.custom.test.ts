// Hand-written tests for Signup's hooks (beforeCreate, afterCreate, cancel). seeded-codegen wrote this file once and never touches it
// again; the gate runs it (npm test). The generated tests in test/app.test.ts only assert what no hook can change
// (every server-set and defaulted field is treated as hook-settable, because hookSets is absent): pin here what your hooks do.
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

async function newShift(over: Record<string, unknown> = {}): Promise<any> {
  const defaults = { title: "Saturday sorting", startsAt: "2031-05-03T09:00:00Z", endsAt: "2031-05-03T12:00:00Z", cap: 3 };
  const r = await call("POST", "/shifts", { ...defaults, ...over }, COORD);
  assert.equal(r.status, 201);
  return r.body;
}

async function newVolunteer(userName: string): Promise<any> {
  const r = await call("POST", "/volunteers", { fullName: "Ann Lee", phone: "+44 20 7946 0000", userName }, COORD);
  assert.equal(r.status, 201);
  return r.body;
}

test("Signup: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/signups")).status, 200);
});

test("Signup: refuses a second sign-up for the same shift", async () => {
  const s = await newShift();
  const a = await newVolunteer("ann");
  assert.equal((await call("POST", "/signups", { shiftId: s.id, volunteerId: a.id }, as("ann"))).status, 201);
  const r = await call("POST", "/signups", { shiftId: s.id, volunteerId: a.id }, as("ann"));
  assert.equal(r.status, 409);
  assert.equal(r.body.error, "This volunteer is already signed up for this shift");
});

test("Signup: refuses an overlapping shift, but allows one that starts when the other ends", async () => {
  const first = await newShift({ startsAt: "2031-05-03T09:00:00Z", endsAt: "2031-05-03T12:00:00Z" });
  const overlapping = await newShift({ startsAt: "2031-05-03T11:00:00Z", endsAt: "2031-05-03T13:00:00Z" });
  const next = await newShift({ startsAt: "2031-05-03T12:00:00Z", endsAt: "2031-05-03T14:00:00Z" });
  const a = await newVolunteer("ann");
  assert.equal((await call("POST", "/signups", { shiftId: first.id, volunteerId: a.id }, as("ann"))).status, 201);
  assert.equal((await call("POST", "/signups", { shiftId: overlapping.id, volunteerId: a.id }, as("ann"))).status, 409);
  assert.equal((await call("POST", "/signups", { shiftId: next.id, volunteerId: a.id }, as("ann"))).status, 201);
});

test("Signup: refuses a sign-up for a full shift", async () => {
  const s = await newShift({ cap: 1 });
  const a = await newVolunteer("ann");
  const b = await newVolunteer("bo");
  assert.equal((await call("POST", "/signups", { shiftId: s.id, volunteerId: a.id }, as("ann"))).status, 201);
  const r = await call("POST", "/signups", { shiftId: s.id, volunteerId: b.id }, as("bo"));
  assert.equal(r.status, 409);
});

test("Signup: the shift's spots left follow its sign-ups", async () => {
  const s = await newShift({ cap: 3 });
  const a = await newVolunteer("ann");
  await call("POST", "/signups", { shiftId: s.id, volunteerId: a.id }, as("ann"));
  const shift = await call("GET", `/shifts/${s.id}`);
  assert.equal(shift.body.filled, 1);
  assert.equal(shift.body.spotsLeft, 2);
});

test("Signup: refuses an unknown volunteer", async () => {
  const s = await newShift();
  const r = await call("POST", "/signups", { shiftId: s.id, volunteerId: "no-such-volunteer" }, as("ann"));
  assert.equal(r.status, 400);
});
