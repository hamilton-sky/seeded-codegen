// Hand-written tests for Shift's hooks (beforeCreate, beforeUpdate, cancel effect).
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

test("Shift: a new shift may not start in the past", async () => {
  const r = await call("POST", "/shifts", shiftBody(-1, 2));
  assert.equal(r.status, 400);
  assert.ok(r.body.error);
});

test("Shift: a shift longer than 12 hours is refused", async () => {
  const r = await call("POST", "/shifts", shiftBody(24, 13));
  assert.equal(r.status, 400);
});

test("Shift: a new shift starts with every spot free", async () => {
  const r = await call("POST", "/shifts", shiftBody(24, 2));
  assert.equal(r.status, 201);
  assert.equal(r.body.filled, 0);
  assert.equal(r.body.spotsLeft, 4);
});

test("Shift: a cancelled shift can't be changed", async () => {
  const created = await call("POST", "/shifts", shiftBody(24, 2));
  const cancelled = await call("POST", `/shifts/${created.body.id}/cancel`);
  assert.equal(cancelled.status, 200);
  const changed = await call("PATCH", `/shifts/${created.body.id}`, { title: "Changed" });
  assert.equal(changed.status, 409);
});
