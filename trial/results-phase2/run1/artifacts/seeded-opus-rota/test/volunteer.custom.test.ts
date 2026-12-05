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
});

export async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: unknown }> {
  const headers: Record<string, string> = { "x-user-id": "coord", "x-user-role": "coordinator" };
  if (body !== undefined) headers["content-type"] = "application/json";
  const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

test("Volunteer: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/volunteers")).status, 200);
});

test("Volunteer: one volunteer per user name", async () => {
  const body = { fullName: "Ann Example", phone: "+44 20 7946 0000", userName: "ann" };
  assert.equal((await call("POST", "/volunteers", body)).status, 201);
  assert.equal((await call("POST", "/volunteers", body)).status, 409);
});
