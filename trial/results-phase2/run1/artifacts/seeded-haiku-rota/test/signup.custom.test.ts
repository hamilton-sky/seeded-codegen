// Hand-written tests for Signup's hooks (beforeCreate, afterCreate, cancel effect).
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
  await db.$client.exec('TRUNCATE "signups", "shifts", "volunteers" CASCADE');
});

const COORDINATOR = { "x-user-id": "coordinator-1", "x-user-role": "coordinator" };
const ANN = { "x-user-id": "ann" };

/** Calls the app and reads the JSON answer. */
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

const HOUR = 3600_000;

function shiftBody(startInHours: number, lengthHours: number) {
  const start = Date.now() + startInHours * HOUR;
  return {
    title: "Saturday sorting",
    startsAt: new Date(start).toISOString(),
    endsAt: new Date(start + lengthHours * HOUR).toISOString(),
    cap: 4,
  };
}

async function makeAnn() {
  const r = await call("POST", "/volunteers", { fullName: "Ann Lee", phone: "+44 20 7946 0000", userName: "ann" });
  assert.equal(r.status, 201);
  return r.body.id as string;
}

test("Signup: a sign-up takes a spot on its shift", async () => {
  const shift = await call("POST", "/shifts", shiftBody(24, 2));
  const volunteerId = await makeAnn();
  const signup = await call("POST", "/signups", { shiftId: shift.body.id, volunteerId }, ANN);
  assert.equal(signup.status, 201);
  const after = await call("GET", `/shifts/${shift.body.id}`);
  assert.equal(after.body.filled, 1);
  assert.equal(after.body.spotsLeft, 3);
});

test("Signup: a volunteer may not hold two overlapping shifts", async () => {
  const first = await call("POST", "/shifts", shiftBody(24, 2));
  const second = await call("POST", "/shifts", shiftBody(25, 2));
  const volunteerId = await makeAnn();
  assert.equal((await call("POST", "/signups", { shiftId: first.body.id, volunteerId }, ANN)).status, 201);
  const clash = await call("POST", "/signups", { shiftId: second.body.id, volunteerId }, ANN);
  assert.equal(clash.status, 409);
});

test("Signup: cancelling a sign-up gives its spot back", async () => {
  const shift = await call("POST", "/shifts", shiftBody(24, 2));
  const volunteerId = await makeAnn();
  const signup = await call("POST", "/signups", { shiftId: shift.body.id, volunteerId }, ANN);
  const cancelled = await call("POST", `/signups/${signup.body.id}/cancel`, undefined, ANN);
  assert.equal(cancelled.status, 200);
  const after = await call("GET", `/shifts/${shift.body.id}`);
  assert.equal(after.body.filled, 0);
  assert.equal(after.body.spotsLeft, 4);
});
