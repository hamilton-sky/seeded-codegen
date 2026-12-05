import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { test } from "node:test";
import { openDatabase } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

type Who = { id: string; role?: string } | null;

async function start() {
  const db = await openDatabase();
  const server: Server = createApp(db).listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  const { port } = server.address() as AddressInfo;
  const base = `http://127.0.0.1:${port}`;

  async function call(method: string, path: string, body?: unknown, who: Who = { id: "ops", role: "it" }) {
    const headers: Record<string, string> = {};
    if (body !== undefined) headers["content-type"] = "application/json";
    if (who) {
      headers["x-user-id"] = who.id;
      if (who.role) headers["x-user-role"] = who.role;
    }
    const res = await fetch(base + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = res.status === 204 ? null : await res.json();
    return { status: res.status, body: data };
  }

  async function close() {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  return { call, close };
}

test("anyone may add a person; only IT may change one", async () => {
  const app = await start();
  try {
    const body = { fullName: "Ada Park", email: "ada@example.com", department: "engineering" };
    assert.equal((await app.call("POST", "/people", body, null)).status, 401);
    const created = await app.call("POST", "/people", body, { id: "sam" });
    assert.equal(created.status, 201);
    assert.equal(created.body.laptopCount, 0);
    assert.equal((await app.call("PATCH", `/people/${created.body.id}`, { fullName: "Ada P" }, { id: "sam" })).status, 403);
    assert.equal((await app.call("POST", "/people", body, { id: "sam" })).status, 409);
  } finally {
    await app.close();
  }
});

test("laptop serials ignore case; no one holds three laptops", async () => {
  const app = await start();
  try {
    const person = (await app.call("POST", "/people", {
      fullName: "Lin Wu",
      email: "lin@example.com",
      department: "sales",
    })).body;
    const laptop = (serial: string) => ({
      serial,
      model: "ThinkPad T14",
      purchasedOn: "2025-01-10",
      warrantyEnds: "2028-01-10",
      assignedToId: person.id,
    });
    assert.equal((await app.call("POST", "/laptops", laptop("ABC123"), { id: "sam" })).status, 403);
    const first = await app.call("POST", "/laptops", laptop("ABC123"));
    assert.equal(first.status, 201);
    assert.equal(first.body.status, "assigned");
    assert.equal((await app.call("POST", "/laptops", laptop("abc123"))).status, 409);
    assert.equal((await app.call("POST", "/laptops", laptop("XYZ789"))).status, 201);
    assert.equal((await app.call("POST", "/laptops", laptop("QWE456"))).status, 409);
    const future = { ...laptop("FUT111"), assignedToId: null, purchasedOn: "2999-01-01", warrantyEnds: "3000-01-01" };
    assert.equal((await app.call("POST", "/laptops", future)).status, 400);
  } finally {
    await app.close();
  }
});

test("seats never exceed the count and a laptop moves to repair and back", async () => {
  const app = await start();
  try {
    const a = (await app.call("POST", "/people", { fullName: "Ann Lee", email: "ann@example.com", department: "finance" })).body;
    const b = (await app.call("POST", "/people", { fullName: "Bo Chen", email: "bo@example.com", department: "finance" })).body;
    const lic = (await app.call("POST", "/licences", { product: "Office", seats: 1 })).body;
    assert.equal((await app.call("POST", "/licence-seats", { licenceId: lic.id, personId: a.id })).status, 201);
    assert.equal((await app.call("POST", "/licence-seats", { licenceId: lic.id, personId: b.id })).status, 409);
    assert.equal((await app.call("PATCH", `/licences/${lic.id}`, { seats: 0 })).status, 400);

    const laptop = (await app.call("POST", "/laptops", {
      serial: "LAP0001",
      model: "MacBook Air",
      purchasedOn: "2025-02-01",
      warrantyEnds: "2028-02-01",
    })).body;
    assert.equal((await app.call("POST", `/laptops/${laptop.id}/repair`)).status, 200);
    assert.equal((await app.call("POST", `/laptops/${laptop.id}/retire`)).status, 409);
    const back = await app.call("POST", `/laptops/${laptop.id}/repaired`);
    assert.equal(back.body.status, "in-stock");
    assert.equal((await app.call("POST", `/laptops/${laptop.id}/retire`)).body.status, "retired");
    assert.equal((await app.call("DELETE", `/laptops/${laptop.id}`)).status, 204);
  } finally {
    await app.close();
  }
});
