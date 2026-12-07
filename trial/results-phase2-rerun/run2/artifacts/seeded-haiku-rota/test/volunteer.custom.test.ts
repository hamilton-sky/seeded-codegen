// Hand-written tests for Volunteer's hooks (beforeCreate, beforeDelete). seeded-codegen wrote this file once and never touches it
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

test("Volunteer: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/volunteers")).status, 200);
});

test("Volunteer: removing a volunteer removes their sign-ups and gives the spots back", async () => {
  const v = (await call("POST", "/volunteers", { fullName: "Ann Lee", phone: "+44 20 7946 0000", userName: "ann" }, COORD)).body.id;
  const s = (
    await call("POST", "/shifts", { title: "Saturday sort", startsAt: "2031-05-03T09:00:00Z", endsAt: "2031-05-03T13:00:00Z", cap: 2 }, COORD)
  ).body.id;
  assert.equal((await call("POST", "/signups", { shiftId: s, volunteerId: v }, COORD)).status, 201);
  assert.equal((await call("DELETE", `/volunteers/${v}`, undefined, COORD)).status, 204);
  assert.equal((await call("GET", `/shifts/${s}`)).body.spotsLeft, 2);
});
