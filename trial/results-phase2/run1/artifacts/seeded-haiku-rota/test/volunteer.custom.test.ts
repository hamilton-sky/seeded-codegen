// Hand-written tests for Volunteer's hooks (beforeCreate).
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

test("Volunteer: a volunteer is created with its user name", async () => {
  const r = await call("POST", "/volunteers", { fullName: "Ann Lee", phone: "+44 20 7946 0000", userName: "ann" });
  assert.equal(r.status, 201);
  assert.equal(r.body.userName, "ann");
});

test("Volunteer: a second volunteer with the same user name is refused", async () => {
  await call("POST", "/volunteers", { fullName: "Ann Lee", phone: "+44 20 7946 0000", userName: "ann" });
  const r = await call("POST", "/volunteers", { fullName: "Ann Other", phone: "+44 20 7946 0001", userName: "ann" });
  assert.equal(r.status, 409);
});
