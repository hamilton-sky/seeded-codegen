// Hand-written tests for Signup's hooks (beforeCreate, afterCreate) and its cancel effect. seeded-codegen wrote this file
// once and never touches it again; the gate runs it (npm test). The generated tests in test/app.test.ts only assert what no
// hook can change (hookSets: shiftTitle): pin here what your hooks do.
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

const COORD = { "x-user-id": "coord", "x-user-role": "coordinator" };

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

/** Calls the app with optional headers and reads the JSON answer. */
export async function call(
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: any }> {
  const r = await fetch(base + path, {
    method,
    headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

async function volunteer(userName: string): Promise<string> {
  const r = await call("POST", "/volunteers", { fullName: "Ann Lee", phone: "+44 20 7946 0000", userName }, COORD);
  return r.body.id as string;
}

async function shift(startsAt: string, endsAt: string, cap = 2): Promise<string> {
  const r = await call("POST", "/shifts", { title: "Saturday sort", startsAt, endsAt, cap }, COORD);
  return r.body.id as string;
}

test("Signup: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/signups")).status, 200);
});

test("Signup: a volunteer can't work two shifts that overlap, but back to back is fine", async () => {
  const v = await volunteer("ann");
  const a = await shift("2031-05-03T09:00:00Z", "2031-05-03T13:00:00Z");
  const b = await shift("2031-05-03T12:00:00Z", "2031-05-03T14:00:00Z");
  const c = await shift("2031-05-03T13:00:00Z", "2031-05-03T15:00:00Z");
  assert.equal((await call("POST", "/signups", { shiftId: a, volunteerId: v }, COORD)).status, 201);
  assert.equal((await call("POST", "/signups", { shiftId: b, volunteerId: v }, COORD)).status, 409);
  assert.equal((await call("POST", "/signups", { shiftId: c, volunteerId: v }, COORD)).status, 201);
});

test("Signup: nobody is on the same shift twice", async () => {
  const v = await volunteer("ann");
  const s = await shift("2031-05-03T09:00:00Z", "2031-05-03T13:00:00Z");
  assert.equal((await call("POST", "/signups", { shiftId: s, volunteerId: v }, COORD)).status, 201);
  assert.equal((await call("POST", "/signups", { shiftId: s, volunteerId: v }, COORD)).status, 409);
});

test("Signup: nobody signs up for a full shift", async () => {
  const s = await shift("2031-05-03T09:00:00Z", "2031-05-03T13:00:00Z", 1);
  const ann = await volunteer("ann");
  const ben = await volunteer("ben");
  assert.equal((await call("POST", "/signups", { shiftId: s, volunteerId: ann }, COORD)).status, 201);
  assert.equal((await call("POST", "/signups", { shiftId: s, volunteerId: ben }, COORD)).status, 409);
});

test("Signup: a cancelled sign-up frees the spot, and the volunteer may sign up again", async () => {
  const s = await shift("2031-05-03T09:00:00Z", "2031-05-03T13:00:00Z", 1);
  const ann = await volunteer("ann");
  const first = await call("POST", "/signups", { shiftId: s, volunteerId: ann }, COORD);
  assert.equal((await call("POST", `/signups/${first.body.id}/cancel`, undefined, COORD)).status, 200);
  assert.equal((await call("GET", `/shifts/${s}`)).body.spotsLeft, 1);
  assert.equal((await call("POST", "/signups", { shiftId: s, volunteerId: ann }, COORD)).status, 201);
});

test("Signup: a sign-up for an unknown shift is refused with 400", async () => {
  const ann = await volunteer("ann");
  const r = await call("POST", "/signups", { shiftId: "00000000-0000-0000-0000-000000000000", volunteerId: ann }, COORD);
  assert.equal(r.status, 400);
});
