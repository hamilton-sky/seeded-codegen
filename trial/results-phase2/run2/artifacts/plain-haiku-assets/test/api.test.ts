import assert from "node:assert/strict";
import type { Server } from "node:http";
import { after, before, test } from "node:test";
import { openDatabase } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base = "";

before(async () => {
  const { db } = await openDatabase();
  server = createApp(db).listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  base = `http://127.0.0.1:${address.port}`;
});

after(() => new Promise<void>((resolve) => server.close(() => resolve())));

interface Who {
  id?: string;
  it?: boolean;
}

async function call(method: string, path: string, who: Who = {}, body?: unknown) {
  const headers: Record<string, string> = {};
  if (who.id) headers["x-user-id"] = who.id;
  if (who.it) headers["x-user-role"] = "it";
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(base + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
}

const IT: Who = { id: "it-1", it: true };
const STAFF: Who = { id: "staff-1", it: false };
const mkPerson = (fullName: string, email: string, department = "engineering") =>
  call("POST", "/people", STAFF, { fullName, email, department });
const mkLaptop = (serial: string, extra: Record<string, unknown> = {}) =>
  call("POST", "/laptops", IT, {
    serial,
    model: "ThinkPad T14",
    purchasedOn: "2025-01-10",
    warrantyEnds: "2028-01-10",
    ...extra,
  });

test("writes need a signed-in user; unknown routes answer JSON", async () => {
  const r = await call("POST", "/people", {}, { fullName: "Ada Park", email: "ada@example.com", department: "engineering" });
  assert.equal(r.status, 401);
  assert.ok(r.body.error);
  const missing = await call("GET", "/nope");
  assert.equal(missing.status, 404);
  assert.ok(missing.body.error);
});

test("anyone signed in can add a person; emails are unique and departments checked", async () => {
  const made = await mkPerson("Ada Park", "ada@example.com");
  assert.equal(made.status, 201);
  assert.equal(made.body.laptopCount, 0);
  const dup = await mkPerson("Ada Two", "ADA@example.com");
  assert.equal(dup.status, 409);
  const bad = await call("POST", "/people", STAFF, { fullName: "Bo Bee", email: "bo@example.com", department: "legal" });
  assert.equal(bad.status, 400);
});

test("only IT changes laptops; serials ignore case; dates are checked", async () => {
  assert.equal((await mkLaptop("ABC123")).status, 201);
  const laptopAsStaff = await call("POST", "/laptops", STAFF, {
    serial: "STF1",
    model: "ThinkPad T14",
    purchasedOn: "2025-01-10",
    warrantyEnds: "2028-01-10",
  });
  assert.equal(laptopAsStaff.status, 403);
  assert.equal((await mkLaptop("abc123")).status, 409);
  assert.equal((await mkLaptop("NEW1", { purchasedOn: "2999-01-01", warrantyEnds: "3000-01-01" })).status, 400);
  assert.equal((await mkLaptop("NEW2", { warrantyEnds: "2024-01-01" })).status, 400);
});

test("a person holds at most two laptops; repair and retire follow the rules", async () => {
  const grace = (await mkPerson("Grace Hopper", "grace@example.com", "finance")).body;
  const a = (await mkLaptop("LAP1", { assignedToId: grace.id })).body;
  const b = (await mkLaptop("LAP2", { assignedToId: grace.id })).body;
  assert.equal(a.status, "assigned");
  assert.equal((await mkLaptop("LAP3", { assignedToId: grace.id })).status, 409);
  assert.equal((await call("GET", `/people/${grace.id}`)).body.laptopCount, 2);
  assert.equal((await call("DELETE", `/people/${grace.id}`, IT)).status, 409);

  const stock = (await mkLaptop("LAP4")).body;
  assert.equal((await call("POST", `/laptops/${stock.id}/retire`, IT)).body.status, "retired");
  assert.equal((await call("POST", `/laptops/${stock.id}/repair`, IT)).status, 409);
  assert.equal((await call("POST", `/laptops/${b.id}/repair`, IT)).body.status, "repair");
  assert.equal((await call("PATCH", `/laptops/${b.id}`, IT, { assignedToId: null })).status, 409);
  assert.equal((await call("POST", `/laptops/${b.id}/repaired`, IT)).body.status, "assigned");
  assert.equal((await call("DELETE", `/laptops/${a.id}`, IT)).status, 409);
  assert.equal((await call("DELETE", `/laptops/${stock.id}`, IT)).status, 204);
  assert.equal((await call("GET", `/laptops/${stock.id}`)).status, 404);
});

test("laptops list pages and filters by query", async () => {
  const r = await call("GET", "/laptops?q=thinkpad&limit=2&offset=0");
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.body.items));
  assert.ok(r.body.items.length <= 2);
  assert.ok(typeof r.body.total === "number");
  const none = await call("GET", "/laptops?status=bogus");
  assert.equal(none.status, 400);
});

test("seats never exceed the count or repeat a person", async () => {
  const lic = (await call("POST", "/licences", IT, { product: "Figma", seats: 2 })).body;
  const p1 = (await mkPerson("Linus Torvalds", "linus@example.com", "operations")).body;
  const p2 = (await mkPerson("Mary Kay", "mary@example.com", "sales")).body;
  const p3 = (await mkPerson("Kay Three", "kay@example.com", "sales")).body;
  const seat = (personId: string, who: Who = IT) =>
    call("POST", "/licence-seats", who, { licenceId: lic.id, personId });

  assert.equal((await seat(p1.id, STAFF)).status, 403);
  assert.equal((await seat(p1.id)).status, 201);
  assert.equal((await seat(p1.id)).status, 409);
  assert.equal((await seat(p2.id)).status, 201);
  assert.equal((await seat(p3.id)).status, 409);
  assert.equal((await call("PATCH", `/licences/${lic.id}`, IT, { seats: 1 })).status, 409);
  assert.equal((await call("GET", `/licences/${lic.id}`)).body.seatsUsed, 2);
  assert.equal((await call("GET", `/licence-seats?licenceId=${lic.id}`)).body.length, 2);
  assert.equal((await call("DELETE", `/licences/${lic.id}`, IT)).status, 204);
});
