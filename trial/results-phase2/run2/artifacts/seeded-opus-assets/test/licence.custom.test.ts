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
  await db.$client.exec("TRUNCATE \"licences\", \"people\" CASCADE");
});

export async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = { "x-user-id": "admin", "x-user-role": "it" };
  if (body !== undefined) headers["content-type"] = "application/json";
  const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

test("Licence: the seat count can't go below the seats in use", async () => {
  const lic = (await call("POST", "/licences", { product: "Figma", seats: 2 })).body;
  for (const i of [1, 2]) {
    const p = (await call("POST", "/people", { fullName: "Bo Ray", email: `bo${i}@x.io`, department: "finance" })).body;
    assert.equal((await call("POST", "/licence-seats", { licenceId: lic.id, personId: p.id })).status, 201);
  }
  assert.equal((await call("PATCH", `/licences/${lic.id}`, { seats: 1 })).status, 409);
  assert.equal((await call("PATCH", `/licences/${lic.id}`, { seats: 3 })).status, 200);
});
