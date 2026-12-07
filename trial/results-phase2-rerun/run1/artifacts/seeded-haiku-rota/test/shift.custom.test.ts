// Hand-written tests for Shift's hooks (beforeCreate, beforeUpdate) and its cancel effect. seeded-codegen wrote this file once and never touches it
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
  await db.$client.exec("TRUNCATE \"shifts\" CASCADE");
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

function shiftBody(over: Record<string, unknown> = {}) {
  return { title: "Saturday sort", startsAt: "2031-05-03T09:00:00Z", endsAt: "2031-05-03T13:00:00Z", cap: 3, ...over };
}

test("Shift: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/shifts")).status, 200);
});

test("Shift: a new shift can't start in the past", async () => {
  const r = await call("POST", "/shifts", shiftBody({ startsAt: "2020-01-04T09:00:00Z", endsAt: "2020-01-04T10:00:00Z" }));
  assert.equal(r.status, 400);
});

test("Shift: a shift longer than 12 hours is refused", async () => {
  const r = await call("POST", "/shifts", shiftBody({ endsAt: "2031-05-03T22:00:00Z" }));
  assert.equal(r.status, 400);
});

test("Shift: an end that is not after the start is refused", async () => {
  const r = await call("POST", "/shifts", shiftBody({ endsAt: "2031-05-03T08:00:00Z" }));
  assert.equal(r.status, 400);
});

test("Shift: times can't change once someone has signed up", async () => {
  const shift = await call("POST", "/shifts", shiftBody());
  assert.equal(shift.status, 201);
  const volunteer = await call("POST", "/volunteers", {
    fullName: "Ann Lee",
    phone: "+44 20 7946 0000",
    userName: `ann-${randomUUID()}`,
  });
  assert.equal(volunteer.status, 201);
  const signup = await call("POST", "/signups", { shiftId: shift.body.id, volunteerId: volunteer.body.id });
  assert.equal(signup.status, 201);

  const moved = await call("PATCH", `/shifts/${shift.body.id}`, { startsAt: "2031-05-03T08:00:00Z" });
  assert.equal(moved.status, 409);
});

test("Shift: cancelling it cancels every sign-up on it", async () => {
  const shift = await call("POST", "/shifts", shiftBody());
  const volunteer = await call("POST", "/volunteers", {
    fullName: "Ben Ortiz",
    phone: "+44 20 7946 0001",
    userName: `ben-${randomUUID()}`,
  });
  await call("POST", "/signups", { shiftId: shift.body.id, volunteerId: volunteer.body.id });

  const cancelled = await call("POST", `/shifts/${shift.body.id}/cancel`);
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.status, "cancelled");
  assert.equal(cancelled.body.filled, 0);

  const signups = await call("GET", `/signups?shiftId=${shift.body.id}`);
  assert.equal(signups.status, 200);
  assert.ok(signups.body.length > 0);
  for (const s of signups.body) assert.equal(s.status, "cancelled");
});
