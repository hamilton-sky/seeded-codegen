// Hand-written tests for Volunteer's hooks (beforeCreate, beforeDelete).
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
  await db.$client.exec("TRUNCATE \"volunteers\" CASCADE");
  await db.$client.exec("TRUNCATE \"shifts\" CASCADE");
});

const COORD = { "x-user-id": "coord", "x-user-role": "coordinator" };

/** Calls the app and reads the JSON answer. */
export async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = COORD): Promise<{ status: number; body: any }> {
  const h: Record<string, string> = { ...headers };
  if (body !== undefined) h["content-type"] = "application/json";
  const r = await fetch(base + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

test("Volunteer: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/volunteers")).status, 200);
});

test("Volunteer: removing a volunteer removes their sign-ups and frees the spots", async () => {
  const s = (await call("POST", "/shifts", { title: "Sorting", startsAt: "2031-05-03T09:00:00Z", endsAt: "2031-05-03T12:00:00Z", cap: 3 })).body;
  const v = (await call("POST", "/volunteers", { fullName: "Cy Doe", phone: "+44 20 7946 0000", userName: "cy" })).body;
  assert.equal((await call("POST", "/signups", { shiftId: s.id, volunteerId: v.id })).status, 201);
  assert.equal((await call("GET", `/shifts/${s.id}`)).body.spotsLeft, 2);
  assert.equal((await call("DELETE", `/volunteers/${v.id}`)).status, 204);
  assert.equal((await call("GET", `/shifts/${s.id}`)).body.spotsLeft, 3);
  assert.equal((await call("GET", `/signups?shiftId=${s.id}`)).body.length, 0);
});
