// Hand-written tests for Signup's hooks (beforeCreate, afterCreate) and its cancel effect. seeded-codegen wrote this file once and never touches it
// again; the gate runs it (npm test). The generated tests in test/app.test.ts only assert what no hook can change
// (every server-set and defaulted field is treated as hook-settable, because hookSets is absent): pin here what your hooks do.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDb, type Db } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let db: Db;
let server: Server;
let base: string;

const COORDINATOR = { "x-user-id": "coordinator-1", "x-user-role": "coordinator" };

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

/** Calls the app as a coordinator by default and reads the JSON answer. */
export async function call(
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = COORDINATOR,
): Promise<{ status: number; body: any }> {
  const r = await fetch(base + path, {
    method,
    headers: body === undefined ? headers : { ...headers, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

async function makeShift(cap: number, startsAt: string, endsAt: string): Promise<string> {
  const r = await call("POST", "/shifts", { title: "Saturday sort", startsAt, endsAt, cap });
  assert.equal(r.status, 201);
  return r.body.id;
}

async function makeVolunteer(): Promise<string> {
  const r = await call("POST", "/volunteers", {
    fullName: "Ann Lee",
    phone: "+44 20 7946 0000",
    userName: `vol-${randomUUID()}`,
  });
  assert.equal(r.status, 201);
  return r.body.id;
}

test("Signup: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/signups")).status, 200);
});

test("Signup: a volunteer can't work two overlapping shifts", async () => {
  const volunteer = await makeVolunteer();
  const first = await makeShift(5, "2031-05-03T09:00:00Z", "2031-05-03T10:00:00Z");
  const overlapping = await makeShift(5, "2031-05-03T09:30:00Z", "2031-05-03T11:00:00Z");
  assert.equal((await call("POST", "/signups", { shiftId: first, volunteerId: volunteer })).status, 201);
  assert.equal((await call("POST", "/signups", { shiftId: overlapping, volunteerId: volunteer })).status, 409);
});

test("Signup: a shift may start the minute the other ends", async () => {
  const volunteer = await makeVolunteer();
  const first = await makeShift(5, "2031-05-04T09:00:00Z", "2031-05-04T10:00:00Z");
  const next = await makeShift(5, "2031-05-04T10:00:00Z", "2031-05-04T11:00:00Z");
  assert.equal((await call("POST", "/signups", { shiftId: first, volunteerId: volunteer })).status, 201);
  assert.equal((await call("POST", "/signups", { shiftId: next, volunteerId: volunteer })).status, 201);
});

test("Signup: a full shift takes no more sign-ups", async () => {
  const shift = await makeShift(1, "2031-05-05T09:00:00Z", "2031-05-05T10:00:00Z");
  const first = await makeVolunteer();
  const second = await makeVolunteer();
  assert.equal((await call("POST", "/signups", { shiftId: shift, volunteerId: first })).status, 201);
  const r = await call("POST", "/signups", { shiftId: shift, volunteerId: second });
  assert.equal(r.status, 409);
  assert.equal(r.body.error, "This shift is full");
});

test("Signup: a sign-up count follows the shift, and cancelling frees the spot", async () => {
  const shift = await makeShift(2, "2031-05-06T09:00:00Z", "2031-05-06T10:00:00Z");
  const volunteer = await makeVolunteer();
  const signup = await call("POST", "/signups", { shiftId: shift, volunteerId: volunteer });
  assert.equal(signup.status, 201);

  let s = await call("GET", `/shifts/${shift}`);
  assert.equal(s.body.filled, 1);
  assert.equal(s.body.spotsLeft, 1);

  const cancelled = await call("POST", `/signups/${signup.body.id}/cancel`);
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.status, "cancelled");

  s = await call("GET", `/shifts/${shift}`);
  assert.equal(s.body.filled, 0);
  assert.equal(s.body.spotsLeft, 2);

  const again = await call("POST", "/signups", { shiftId: shift, volunteerId: volunteer });
  assert.equal(again.status, 201);
});
