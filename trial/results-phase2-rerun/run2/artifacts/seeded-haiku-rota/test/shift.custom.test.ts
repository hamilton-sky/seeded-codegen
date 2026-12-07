// Hand-written tests for Shift's hooks (beforeCreate, beforeUpdate, beforeDelete) and its cancel effect. seeded-codegen wrote
// this file once and never touches it again; the gate runs it (npm test). The generated tests in test/app.test.ts only assert
// what no hook can change (hookSets: spotsLeft): pin here what your hooks do.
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
const DAY = { startsAt: "2031-05-03T09:00:00Z", endsAt: "2031-05-03T13:00:00Z", cap: 2 };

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

test("Shift: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/shifts")).status, 200);
});

test("Shift: a new shift starts with every spot free", async () => {
  const r = await call("POST", "/shifts", { title: "Saturday sort", ...DAY }, COORD);
  assert.equal(r.status, 201);
  assert.equal(r.body.spotsLeft, 2);
});

test("Shift: a shift can't start in the past", async () => {
  const r = await call("POST", "/shifts", { title: "Old shift", ...DAY, startsAt: "2020-01-01T09:00:00Z", endsAt: "2020-01-01T10:00:00Z" }, COORD);
  assert.equal(r.status, 400);
});

test("Shift: a shift can't be longer than 12 hours", async () => {
  const r = await call("POST", "/shifts", { title: "Long shift", ...DAY, endsAt: "2031-05-03T22:00:00Z" }, COORD);
  assert.equal(r.status, 400);
});

test("Shift: the cap can't drop below the sign-ups, and the spots stay right", async () => {
  const s = (await call("POST", "/shifts", { title: "Saturday sort", ...DAY }, COORD)).body.id;
  for (const u of ["ann", "ben"]) {
    const v = await volunteer(u);
    assert.equal((await call("POST", "/signups", { shiftId: s, volunteerId: v }, COORD)).status, 201);
  }
  assert.equal((await call("PATCH", `/shifts/${s}`, { cap: 1 }, COORD)).status, 409);
  assert.equal((await call("GET", `/shifts/${s}`)).body.spotsLeft, 0);
});

test("Shift: the times can't change once someone has signed up", async () => {
  const s = (await call("POST", "/shifts", { title: "Saturday sort", ...DAY }, COORD)).body.id;
  const v = await volunteer("ann");
  await call("POST", "/signups", { shiftId: s, volunteerId: v }, COORD);
  const r = await call("PATCH", `/shifts/${s}`, { endsAt: "2031-05-03T12:00:00Z" }, COORD);
  assert.equal(r.status, 409);
});

test("Shift: a shift with sign-ups can't be removed", async () => {
  const s = (await call("POST", "/shifts", { title: "Saturday sort", ...DAY }, COORD)).body.id;
  const v = await volunteer("ann");
  await call("POST", "/signups", { shiftId: s, volunteerId: v }, COORD);
  assert.equal((await call("DELETE", `/shifts/${s}`, undefined, COORD)).status, 409);
});

test("Shift: cancelling a shift cancels its sign-ups and frees its spots", async () => {
  const s = (await call("POST", "/shifts", { title: "Saturday sort", ...DAY }, COORD)).body.id;
  const v = await volunteer("ann");
  await call("POST", "/signups", { shiftId: s, volunteerId: v }, COORD);
  const r = await call("POST", `/shifts/${s}/cancel`, undefined, COORD);
  assert.equal(r.status, 200);
  assert.equal(r.body.status, "cancelled");
  const list = await call("GET", `/shifts/${s}/signups`);
  assert.equal(list.body[0].status, "cancelled");
  assert.equal(r.body.spotsLeft, 2);
  assert.equal((await call("PATCH", `/shifts/${s}`, { title: "Renamed" }, COORD)).status, 409);
});
