import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { after, before, test } from "node:test";
import { openDb } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base = "";
const IT = { "x-user-id": "ines", "x-user-role": "it" };

before(async () => {
  const { db } = await openDb();
  server = createApp(db).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = IT) {
  const res = await fetch(base + path, {
    method,
    headers: { ...headers, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
}

const person = (email: string) => ({ fullName: "Ada Park", email, department: "engineering" });
const laptop = (serial: string, extra: object = {}) => ({
  serial,
  model: "ThinkPad X1",
  purchasedOn: "2024-01-10",
  warrantyEnds: "2027-01-10",
  ...extra,
});

test("anyone may add a person, emails are unique", async () => {
  const a = await call("POST", "/people", person("ada@example.com"), {});
  assert.equal(a.status, 201);
  assert.equal(a.body.laptopCount, 0);
  assert.equal((await call("POST", "/people", person("ADA@example.com"), {})).status, 409);
  assert.equal((await call("POST", "/people", { ...person("x@example.com"), department: "hr" })).status, 400);
  assert.equal((await call("PATCH", `/people/${a.body.id}`, { fullName: "Ada" }, {})).status, 401);
  assert.equal((await call("PATCH", `/people/${a.body.id}`, { fullName: "Ada" }, { "x-user-id": "bob" })).status, 403);
  assert.equal((await call("GET", "/people/nope")).status, 404);
});

test("laptop lifecycle and rules", async () => {
  const p = (await call("POST", "/people", person("lap@example.com"))).body;
  assert.equal((await call("POST", "/laptops", laptop("ab12", { purchasedOn: "2999-01-01" }))).status, 400);
  assert.equal((await call("POST", "/laptops", laptop("ab12", { warrantyEnds: "2023-01-01" }))).status, 400);
  const l1 = await call("POST", "/laptops", laptop("ABC123", { assignedToId: p.id, status: "retired" }));
  assert.equal(l1.status, 201);
  assert.equal(l1.body.status, "assigned");
  assert.equal((await call("POST", "/laptops", laptop("abc123"))).status, 409);
  await call("POST", "/laptops", laptop("DEF456", { assignedToId: p.id }));
  const l3 = (await call("POST", "/laptops", laptop("GHI789"))).body;
  assert.equal((await call("PATCH", `/laptops/${l3.id}`, { assignedToId: p.id })).status, 409);
  assert.equal((await call("DELETE", `/people/${p.id}`)).status, 409);

  const r = await call("POST", `/laptops/${l1.body.id}/repair`);
  assert.equal(r.body.status, "repair");
  assert.equal((await call("POST", `/laptops/${l1.body.id}/retire`)).status, 409);
  const back = await call("POST", `/laptops/${l1.body.id}/repaired`);
  assert.equal(back.body.status, "assigned");
  assert.equal(back.body.assignedToId, p.id);

  const returned = await call("PATCH", `/laptops/${l1.body.id}`, { assignedToId: null });
  assert.equal(returned.body.status, "in-stock");
  assert.equal((await call("DELETE", `/laptops/${l1.body.id}`)).status, 409);
  assert.equal((await call("POST", `/laptops/${l1.body.id}/retire`)).body.status, "retired");
  assert.equal((await call("PATCH", `/laptops/${l1.body.id}`, { model: "Other" })).status, 409);
  assert.equal((await call("PATCH", `/laptops/${l1.body.id}`, { assignedToId: p.id })).status, 409);
  assert.equal((await call("DELETE", `/laptops/${l1.body.id}`)).status, 204);

  const page = await call("GET", "/laptops?q=def&limit=1");
  assert.equal(page.body.total, 1);
  assert.equal(page.body.items[0].serial, "DEF456");
  const range = await call("GET", "/laptops?warrantyEnds.gte=2027-01-01&warrantyEnds.lt=2027-02-01");
  assert.equal(range.body.total, 2);
  assert.equal((await call("GET", `/people/${p.id}/laptops`)).body.length, 1);
});

test("licences and seats", async () => {
  const p1 = (await call("POST", "/people", person("s1@example.com"))).body;
  const p2 = (await call("POST", "/people", person("s2@example.com"))).body;
  assert.equal((await call("POST", "/licences", { product: "Figma", seats: 1, vendorUrl: "ftp://x" })).status, 400);
  const lic = (await call("POST", "/licences", { product: "Figma", seats: 1, vendorUrl: "https://figma.com" })).body;
  assert.equal(lic.seatsUsed, 0);
  assert.equal((await call("POST", "/licence-seats", { licenceId: lic.id, personId: "nope" })).status, 400);
  assert.equal((await call("POST", "/licence-seats", { licenceId: lic.id, personId: p1.id })).status, 201);
  assert.equal((await call("POST", "/licence-seats", { licenceId: lic.id, personId: p1.id })).status, 409);
  assert.equal((await call("POST", "/licence-seats", { licenceId: lic.id, personId: p2.id })).status, 409);
  assert.equal((await call("PATCH", `/licences/${lic.id}`, { seats: 3 })).body.seats, 3);
  await call("POST", "/licence-seats", { licenceId: lic.id, personId: p2.id });
  assert.equal((await call("PATCH", `/licences/${lic.id}`, { seats: 1 })).status, 409);
  assert.equal((await call("GET", `/people/${p1.id}`)).body.seatCount, 1);
  assert.equal((await call("DELETE", `/people/${p1.id}`)).status, 204);
  assert.equal((await call("GET", `/licences/${lic.id}/licence-seats`)).body.length, 1);
  assert.equal((await call("DELETE", `/licences/${lic.id}`)).status, 204);
  assert.equal((await call("GET", `/licence-seats?personId=${p2.id}`)).body.length, 0);
});
