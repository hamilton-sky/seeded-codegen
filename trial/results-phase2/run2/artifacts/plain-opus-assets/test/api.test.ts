import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base = "";
const it = { "x-user-id": "ops", "x-user-role": "it" };

before(async () => {
  const db = await openDb();
  server = createApp(db).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = it) {
  const res = await fetch(base + path, {
    method,
    headers: { "content-type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
}

test("people: anyone may add, only IT may change", async () => {
  const p = await call("POST", "/people", { fullName: "Ada Park", email: "ada@x.io", department: "engineering" }, {});
  assert.equal(p.status, 201);
  assert.equal(p.body.laptopCount, 0);
  assert.equal(p.body.seatCount, 0);
  const dup = await call("POST", "/people", { fullName: "Ada Two", email: "ADA@x.io", department: "sales" });
  assert.equal(dup.status, 409);
  assert.equal((await call("POST", "/people", { fullName: "A", email: "a@x.io", department: "sales" })).status, 400);
  assert.equal((await call("PATCH", `/people/${p.body.id}`, { fullName: "Ada P" }, {})).status, 401);
  assert.equal((await call("PATCH", `/people/${p.body.id}`, { fullName: "Ada P" }, { "x-user-id": "bob" })).status, 403);
  assert.equal((await call("PATCH", `/people/${p.body.id}`, { fullName: "Ada P" })).body.fullName, "Ada P");
  assert.equal((await call("GET", "/people/nope")).status, 404);
});

test("laptops: lifecycle and rules", async () => {
  const p = await call("POST", "/people", { fullName: "Bo Li", email: "bo@x.io", department: "sales" }, {});
  const mk = (serial: string, extra: object = {}) =>
    call("POST", "/laptops", { serial, model: "ThinkPad X1", purchasedOn: "2024-01-10", warrantyEnds: "2027-01-10", ...extra });
  const a = await mk("ABC123", { assignedToId: p.body.id, status: "retired" });
  assert.equal(a.status, 201);
  assert.equal(a.body.status, "assigned");
  assert.equal((await mk("abc123")).status, 409);
  assert.equal((await mk("ab-1")).status, 400);
  assert.equal((await mk("ZZZ999", { purchasedOn: "2999-01-01", warrantyEnds: "3000-01-01" })).status, 400);
  assert.equal((await mk("ZZZ998", { warrantyEnds: "2023-01-01" })).status, 400);
  assert.equal((await mk("ZZZ997", { assignedToId: "nope" })).status, 400);
  const b = await mk("DEF456", { assignedToId: p.body.id });
  assert.equal(b.status, 201);
  assert.equal((await mk("GHI789", { assignedToId: p.body.id })).status, 409);
  const c = await mk("GHI789");
  assert.equal(c.body.status, "in-stock");
  assert.equal((await call("PATCH", `/laptops/${c.body.id}`, { assignedToId: p.body.id })).status, 409);

  assert.equal((await call("GET", `/people/${p.body.id}`)).body.laptopCount, 2);
  assert.equal((await call("DELETE", `/people/${p.body.id}`)).status, 409);

  const r = await call("POST", `/laptops/${a.body.id}/repair`);
  assert.equal(r.body.status, "repair");
  assert.equal((await call("PATCH", `/laptops/${a.body.id}`, { assignedToId: null })).status, 409);
  assert.equal((await call("POST", `/laptops/${a.body.id}/retire`)).status, 409);
  const back = await call("POST", `/laptops/${a.body.id}/repaired`);
  assert.equal(back.body.status, "assigned");
  assert.equal(back.body.assignedToId, p.body.id);

  const taken = await call("PATCH", `/laptops/${a.body.id}`, { assignedToId: null });
  assert.equal(taken.body.status, "in-stock");
  assert.equal((await call("DELETE", `/laptops/${a.body.id}`)).status, 409);
  assert.equal((await call("POST", `/laptops/${a.body.id}/retire`)).body.status, "retired");
  assert.equal((await call("PATCH", `/laptops/${a.body.id}`, { model: "New" })).status, 409);
  assert.equal((await call("PATCH", `/laptops/${a.body.id}`, { assignedToId: p.body.id })).status, 409);
  assert.equal((await call("DELETE", `/laptops/${a.body.id}`)).status, 204);

  const page = await call("GET", "/laptops?q=def&limit=1");
  assert.equal(page.body.total, 1);
  assert.equal(page.body.items[0].serial, "DEF456");
  const range = await call("GET", "/laptops?warrantyEnds.gte=2027-01-01&warrantyEnds.lt=2027-02-01&status=in-stock");
  assert.equal(range.body.total, 1);
  assert.equal((await call("GET", `/people/${p.body.id}/laptops`)).body.length, 1);
});

test("licences and seats", async () => {
  const p1 = await call("POST", "/people", { fullName: "Cy One", email: "cy1@x.io", department: "finance" }, {});
  const p2 = await call("POST", "/people", { fullName: "Cy Two", email: "cy2@x.io", department: "finance" }, {});
  assert.equal((await call("POST", "/licences", { product: "Figma", seats: 1, vendorUrl: "ftp://x" })).status, 400);
  assert.equal((await call("POST", "/licences", { product: "Figma", seats: 0 })).status, 400);
  const l = await call("POST", "/licences", { product: "Figma", seats: 1, vendorUrl: "https://figma.com" });
  assert.equal(l.status, 201);
  assert.equal(l.body.seatsUsed, 0);
  const s = await call("POST", "/licence-seats", { licenceId: l.body.id, personId: p1.body.id });
  assert.equal(s.status, 201);
  assert.equal((await call("POST", "/licence-seats", { licenceId: l.body.id, personId: p1.body.id })).status, 409);
  assert.equal((await call("POST", "/licence-seats", { licenceId: l.body.id, personId: p2.body.id })).status, 409);
  assert.equal((await call("POST", "/licence-seats", { licenceId: "nope", personId: p2.body.id })).status, 400);
  await call("PATCH", `/licences/${l.body.id}`, { seats: 2 });
  await call("POST", "/licence-seats", { licenceId: l.body.id, personId: p2.body.id });
  assert.equal((await call("PATCH", `/licences/${l.body.id}`, { seats: 1 })).status, 409);
  assert.equal((await call("GET", `/licences/${l.body.id}`)).body.seatsUsed, 2);
  assert.equal((await call("GET", `/people/${p1.body.id}`)).body.seatCount, 1);
  assert.equal((await call("DELETE", `/people/${p1.body.id}`)).status, 204);
  assert.equal((await call("GET", `/licences/${l.body.id}/licence-seats`)).body.length, 1);
  assert.equal((await call("DELETE", `/licences/${l.body.id}`)).status, 204);
  assert.equal((await call("GET", `/licence-seats?personId=${p2.body.id}`)).body.length, 0);
  const missing = await call("GET", "/licences/nope/licence-seats");
  assert.equal(missing.status, 404);
  assert.ok(missing.body.error);
});
