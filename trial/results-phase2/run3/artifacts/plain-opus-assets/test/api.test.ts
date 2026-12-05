import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base = "";
let close: () => Promise<void>;

const IT = { "x-user-id": "ops", "x-user-role": "it" };

async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = IT) {
  const res = await fetch(base + path, {
    method,
    headers: { ...headers, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
}

before(async () => {
  const opened = await openDb();
  close = opened.close;
  server = createApp(opened.db).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise((r) => server.close(r));
  await close();
});

describe("people", () => {
  test("anyone may add a person; only IT changes one", async () => {
    const created = await call("POST", "/people", { fullName: "Ada Park", email: "ada@example.com", department: "engineering" }, {});
    assert.equal(created.status, 201);
    assert.equal(created.body.laptopCount, 0);
    assert.equal(created.body.seatCount, 0);
    const dup = await call("POST", "/people", { fullName: "Ada Two", email: "ADA@example.com", department: "sales" }, {});
    assert.equal(dup.status, 409);
    assert.equal((await call("PATCH", `/people/${created.body.id}`, { fullName: "X Y" }, {})).status, 401);
    assert.equal((await call("PATCH", `/people/${created.body.id}`, { fullName: "X Y" }, { "x-user-id": "bob" })).status, 403);
    assert.equal((await call("PATCH", `/people/${created.body.id}`, { department: "finance" })).body.department, "finance");
    assert.equal((await call("GET", "/people/nope")).status, 404);
    assert.equal((await call("POST", "/people", { fullName: "A", email: "a@b.co", department: "sales" })).status, 400);
    const filtered = await call("GET", "/people?department=finance");
    assert.equal(filtered.body.length, 1);
  });
});

describe("laptops and seats", () => {
  test("assignment, repair, retire and limits", async () => {
    const p = (await call("POST", "/people", { fullName: "Lin Ho", email: "lin@example.com", department: "sales" })).body;
    const mk = (serial: string, extra: object = {}) =>
      call("POST", "/laptops", { serial, model: "ThinkPad X1", purchasedOn: "2024-01-10", warrantyEnds: "2027-01-10", ...extra });
    const a = await mk("ABC123", { assignedToId: p.id, status: "retired" });
    assert.equal(a.status, 201);
    assert.equal(a.body.status, "assigned");
    assert.equal((await mk("abc123")).status, 409);
    assert.equal((await mk("AB")).status, 400);
    assert.equal((await mk("FUT1", { purchasedOn: "2999-01-01", warrantyEnds: "3000-01-01" })).status, 400);
    assert.equal((await mk("WAR1", { warrantyEnds: "2023-01-01" })).status, 400);
    assert.equal((await mk("UNK1", { assignedToId: "nope" })).status, 400);
    await mk("SECOND2", { assignedToId: p.id });
    assert.equal((await mk("THIRD3", { assignedToId: p.id })).status, 409);
    const c = (await mk("STOCK4")).body;
    assert.equal(c.status, "in-stock");
    assert.equal((await call("PATCH", `/laptops/${c.id}`, { assignedToId: p.id })).status, 409);

    assert.equal((await call("GET", `/people/${p.id}`)).body.laptopCount, 2);
    assert.equal((await call("DELETE", `/people/${p.id}`)).status, 409);

    const repaired = await call("POST", `/laptops/${a.body.id}/repair`);
    assert.equal(repaired.body.status, "repair");
    assert.equal((await call("POST", `/laptops/${a.body.id}/retire`)).status, 409);
    const back = await call("POST", `/laptops/${a.body.id}/repaired`);
    assert.equal(back.body.status, "assigned");
    assert.equal(back.body.assignedToId, p.id);

    const stock = await call("PATCH", `/laptops/${a.body.id}`, { assignedToId: null });
    assert.equal(stock.body.status, "in-stock");
    assert.equal((await call("DELETE", `/laptops/${c.id}`)).status, 409);
    assert.equal((await call("POST", `/laptops/${c.id}/retire`)).body.status, "retired");
    assert.equal((await call("PATCH", `/laptops/${c.id}`, { model: "New model" })).status, 409);
    assert.equal((await call("PATCH", `/laptops/${c.id}`, { assignedToId: p.id })).status, 409);
    assert.equal((await call("DELETE", `/laptops/${c.id}`)).status, 204);

    const page = await call("GET", "/laptops?q=abc&limit=1");
    assert.equal(page.body.total, 1);
    assert.equal(page.body.items.length, 1);
    const ranged = await call("GET", "/laptops?warrantyEnds.gte=2027-01-01&warrantyEnds.lt=2027-02-01&status=assigned");
    assert.equal(ranged.body.total, 1);
  });

  test("licence seats", async () => {
    const p1 = (await call("POST", "/people", { fullName: "Sam One", email: "s1@example.com", department: "operations" })).body;
    const p2 = (await call("POST", "/people", { fullName: "Sam Two", email: "s2@example.com", department: "operations" })).body;
    assert.equal((await call("POST", "/licences", { product: "Figma", seats: 1, vendorUrl: "ftp://x" })).status, 400);
    const lic = (await call("POST", "/licences", { product: "Figma", seats: 1, vendorUrl: "https://figma.com" })).body;
    assert.equal(lic.seatsUsed, 0);
    const seat = await call("POST", "/licence-seats", { licenceId: lic.id, personId: p1.id });
    assert.equal(seat.status, 201);
    assert.equal((await call("POST", "/licence-seats", { licenceId: lic.id, personId: p1.id })).status, 409);
    assert.equal((await call("POST", "/licence-seats", { licenceId: lic.id, personId: p2.id })).status, 409);
    assert.equal((await call("POST", "/licence-seats", { licenceId: "nope", personId: p2.id })).status, 400);
    assert.equal((await call("PATCH", `/licences/${lic.id}`, { seats: 0 })).status, 400);
    assert.equal((await call("GET", `/licences/${lic.id}`)).body.seatsUsed, 1);
    assert.equal((await call("GET", `/licences/${lic.id}/licence-seats`)).body.length, 1);
    assert.equal((await call("DELETE", `/people/${p1.id}`)).status, 204);
    assert.equal((await call("GET", `/licences/${lic.id}`)).body.seatsUsed, 0);
    await call("POST", "/licence-seats", { licenceId: lic.id, personId: p2.id });
    assert.equal((await call("DELETE", `/licences/${lic.id}`)).status, 204);
    assert.equal((await call("GET", `/licence-seats?personId=${p2.id}`)).body.length, 0);
  });
});
