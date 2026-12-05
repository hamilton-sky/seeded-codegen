// Hand-written tests for Licence's hooks (beforeUpdate). seeded-codegen wrote this file once and never touches it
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
  await db.$client.exec("TRUNCATE \"licences\", \"licence_seats\", \"people\" CASCADE");
});

const IT = { "x-user-id": "it-1", "x-user-role": "it" };

/** Calls the app as IT staff and reads the JSON answer. */
export async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: unknown }> {
  const r = await fetch(base + path, {
    method,
    headers: body === undefined ? IT : { ...IT, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

test("Licence: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/licences")).status, 200);
});

test("Licence: the seat count can't go below the seats in use", async () => {
  const lic = await call("POST", "/licences", { product: "Figma", seats: 3 });
  const licenceId = (lic.body as { id: string }).id;
  for (const email of ["a@example.com", "b@example.com"]) {
    const p = await call("POST", "/people", { fullName: "Ann Lee", email, department: "sales" });
    const seat = await call("POST", "/licence-seats", { licenceId, personId: (p.body as { id: string }).id });
    assert.equal(seat.status, 201);
  }
  assert.equal((await call("PATCH", `/licences/${licenceId}`, { seats: 1 })).status, 409);
  assert.equal((await call("PATCH", `/licences/${licenceId}`, { seats: 2 })).status, 200);
});
