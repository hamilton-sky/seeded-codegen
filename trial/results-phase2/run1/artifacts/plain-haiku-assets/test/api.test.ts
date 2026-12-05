import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDatabase } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base = "";

before(async () => {
  const db = await openDatabase();
  const app = createApp(db, "/nonexistent-dist");
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

const IT = { "x-user-id": "ada", "x-user-role": "it" };
const USER = { "x-user-id": "sam" };

async function call(method: string, path: string, headers: Record<string, string>, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: { ...headers, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

async function makePerson(name: string, email: string) {
  const r = await call("POST", "/people", USER, { fullName: name, email, department: "engineering" });
  assert.equal(r.status, 201);
  return r.body as { id: string };
}

async function makeLaptop(serial: string, assignedToId: string | null = null) {
  const r = await call("POST", "/laptops", IT, {
    serial,
    model: "ThinkPad T14",
    purchasedOn: "2025-01-10",
    warrantyEnds: "2028-01-10",
    assignedToId,
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body as { id: string; status: string };
}

test("anyone signed in may add a person; no sign-in is 401", async () => {
  const anon = await call("POST", "/people", {}, { fullName: "Ann Lee", email: "ann@example.com", department: "sales" });
  assert.equal(anon.status, 401);
  const p = await makePerson("Ann Lee", "ann.lee@example.com");
  assert.equal(typeof p.id, "string");
});

test("people: bad email is 400, duplicate email is 409, non-IT edit is 403", async () => {
  const bad = await call("POST", "/people", USER, { fullName: "Bo Li", email: "not-an-email", department: "sales" });
  assert.equal(bad.status, 400);
  await makePerson("Cy Dee", "cy@example.com");
  const dup = await call("POST", "/people", USER, { fullName: "Cy Two", email: "CY@example.com", department: "sales" });
  assert.equal(dup.status, 409);
  const p = await makePerson("Di Ray", "di@example.com");
  const edit = await call("PATCH", `/people/${p.id}`, USER, { fullName: "Di Rae" });
  assert.equal(edit.status, 403);
});

test("laptops: case-insensitive serial, future purchase, third laptop, retire and delete rules", async () => {
  const person = await makePerson("Eve Holt", "eve@example.com");
  const l1 = await makeLaptop("ABC123", person.id);
  assert.equal(l1.status, "assigned");

  const dupSerial = await call("POST", "/laptops", IT, {
    serial: "abc123", model: "Dell", purchasedOn: "2025-01-10", warrantyEnds: "2028-01-10",
  });
  assert.equal(dupSerial.status, 409);

  const future = await call("POST", "/laptops", IT, {
    serial: "FUT12345", model: "Dell", purchasedOn: "2999-01-01", warrantyEnds: "3000-01-01",
  });
  assert.equal(future.status, 400);

  await makeLaptop("LAP00002", person.id);
  const third = await call("POST", "/laptops", IT, {
    serial: "LAP00003", model: "Dell", purchasedOn: "2025-01-10", warrantyEnds: "2028-01-10", assignedToId: person.id,
  });
  assert.equal(third.status, 409);

  const stock = await makeLaptop("STK00001");
  assert.equal(stock.status, "in-stock");
  const retired = await call("POST", `/laptops/${stock.id}/retire`, IT);
  assert.equal(retired.body.status, "retired");
  const notStock = await call("POST", `/laptops/${l1.id}/retire`, IT);
  assert.equal(notStock.status, 409);
  const delAssigned = await call("DELETE", `/laptops/${l1.id}`, IT);
  assert.equal(delAssigned.status, 409);
  const delRetired = await call("DELETE", `/laptops/${stock.id}`, IT);
  assert.equal(delRetired.status, 204);

  const holdsLaptop = await call("DELETE", `/people/${person.id}`, IT);
  assert.equal(holdsLaptop.status, 409);
});

test("repair keeps the holder; repaired returns the laptop to them", async () => {
  const person = await makePerson("Fay Moss", "fay@example.com");
  const l = await makeLaptop("REP00001", person.id);
  const rep = await call("POST", `/laptops/${l.id}/repair`, IT);
  assert.equal(rep.body.status, "repair");
  const give = await call("PATCH", `/laptops/${l.id}`, IT, { assignedToId: null });
  assert.equal(give.status, 409);
  const back = await call("POST", `/laptops/${l.id}/repaired`, IT);
  assert.equal(back.body.status, "assigned");
  assert.equal(back.body.assignedToId, person.id);
});

test("laptop list pages and filters by status", async () => {
  const r = await call("GET", "/laptops?status=assigned&limit=2&offset=0", {});
  assert.equal(r.status, 200);
  assert.ok(typeof r.body.total === "number");
  assert.ok(r.body.items.length <= 2);
  const bad = await call("GET", "/laptops?limit=0", {});
  assert.equal(bad.status, 400);
});

test("licence seats: duplicate and over-count are 409", async () => {
  const lic = await call("POST", "/licences", IT, { product: "Figma", seats: 1 });
  assert.equal(lic.status, 201);
  const a = await makePerson("Gus Park", "gus@example.com");
  const b = await makePerson("Hal Kim", "hal@example.com");
  const s1 = await call("POST", "/licence-seats", IT, { licenceId: lic.body.id, personId: a.id });
  assert.equal(s1.status, 201);
  const over = await call("POST", "/licence-seats", IT, { licenceId: lic.body.id, personId: b.id });
  assert.equal(over.status, 409);
  const lower = await call("PATCH", `/licences/${lic.body.id}`, IT, { seats: 0 });
  assert.equal(lower.status, 400);
  const seen = await call("GET", `/licences/${lic.body.id}`, {});
  assert.equal(seen.body.seatsUsed, 1);
});

test("unknown ids are 404 and unknown routes are JSON 404", async () => {
  assert.equal((await call("GET", "/people/nope", {})).status, 404);
  assert.equal((await call("GET", "/people/nope/laptops", {})).status, 404);
  const route = await call("GET", "/nothing-here", {});
  assert.equal(route.status, 404);
  assert.ok(typeof route.body.error === "string");
});
