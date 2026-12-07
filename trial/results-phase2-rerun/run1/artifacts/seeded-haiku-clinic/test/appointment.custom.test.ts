// Hand-written tests for Appointment's hooks (beforeCreate, beforeUpdate, noShow). seeded-codegen wrote this file once and never touches it
// again; the gate runs it (npm test). The generated tests in test/app.test.ts only assert what no hook can change
// (hookSets: endsAt): pin here what your hooks do.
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

const MANAGER = { "x-user-id": "mara", "x-user-role": "manager" };
const RECEPTION = { "x-user-id": "rita", "x-user-role": "reception" };
const PRACTITIONER = { "x-user-id": "pedro", "x-user-role": "practitioner" };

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
  await db.$client.exec("TRUNCATE \"appointments\" CASCADE");
});

/** Calls the app with optional headers and reads the JSON answer. */
export async function call(
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: any }> {
  const r = await fetch(base + path, {
    method,
    headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

let seq = 0;
async function setup() {
  seq++;
  const p = await call("POST", "/practitioners", { fullName: `Ana ${seq}`, specialty: "physio", phone: "+351210000000" }, MANAGER);
  const p2 = await call("POST", "/practitioners", { fullName: `Bruno ${seq}`, specialty: "dental", phone: "+351210000001" }, MANAGER);
  const q = await call("POST", "/patients", { fullName: `Joao ${seq}`, phone: "+351910000000" }, RECEPTION);
  const q2 = await call("POST", "/patients", { fullName: `Inês ${seq}`, phone: "+351910000001" }, RECEPTION);
  return { a: p.body.id as string, b: p2.body.id as string, q: q.body.id as string, q2: q2.body.id as string };
}

function book(s: { a: string; q: string }, startsAt: string, minutes = 30, extra: Partial<{ practitionerId: string; patientId: string }> = {}) {
  return call(
    "POST",
    "/appointments",
    { practitionerId: extra.practitionerId ?? s.a, patientId: extra.patientId ?? s.q, startsAt, minutes },
    RECEPTION,
  );
}

test("Appointment: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/appointments")).status, 200);
});

test("Appointment: a booking in the past is refused with 400", async () => {
  const s = await setup();
  const r = await book(s, "2020-01-10T09:30:00Z");
  assert.equal(r.status, 400);
  assert.ok(r.body.error);
});

test("Appointment: create stores endsAt from the length, in UTC", async () => {
  const s = await setup();
  const r = await book(s, "2031-04-10T10:30:00+01:00", 45);
  assert.equal(r.status, 201);
  assert.equal(Date.parse(r.body.endsAt), Date.parse("2031-04-10T10:15:00Z"));
});

test("Appointment: a practitioner cannot have two overlapping appointments", async () => {
  const s = await setup();
  assert.equal((await book(s, "2031-04-10T09:00:00Z", 30)).status, 201);
  const r = await book(s, "2031-04-10T09:15:00Z", 30);
  assert.equal(r.status, 409);
});

test("Appointment: back-to-back appointments are allowed", async () => {
  const s = await setup();
  assert.equal((await book(s, "2031-04-10T09:00:00Z", 30)).status, 201);
  assert.equal((await book(s, "2031-04-10T09:30:00Z", 30)).status, 201);
});

test("Appointment: a patient cannot overlap with another practitioner", async () => {
  const s = await setup();
  assert.equal((await book(s, "2031-04-10T09:00:00Z", 30)).status, 201);
  const r = await book(s, "2031-04-10T09:10:00Z", 30, { practitionerId: s.b });
  assert.equal(r.status, 409);
});

test("Appointment: a cancelled appointment frees its time", async () => {
  const s = await setup();
  const first = await book(s, "2031-04-10T09:00:00Z", 30);
  assert.equal((await call("POST", `/appointments/${first.body.id}/cancel`, undefined, RECEPTION)).status, 200);
  assert.equal((await book(s, "2031-04-10T09:00:00Z", 30)).status, 201);
});

test("Appointment: a booked appointment can move, and the overlap rule still holds", async () => {
  const s = await setup();
  const first = await book(s, "2031-04-10T09:00:00Z", 30);
  await book(s, "2031-04-10T11:00:00Z", 30);
  const ok = await call("PATCH", `/appointments/${first.body.id}`, { startsAt: "2031-04-10T12:00:00Z" }, RECEPTION);
  assert.equal(ok.status, 200);
  assert.equal(Date.parse(ok.body.endsAt), Date.parse("2031-04-10T12:30:00Z"));
  const clash = await call("PATCH", `/appointments/${first.body.id}`, { startsAt: "2031-04-10T11:10:00Z" }, RECEPTION);
  assert.equal(clash.status, 409);
});

test("Appointment: an arrived appointment cannot be changed", async () => {
  const s = await setup();
  const first = await book(s, "2031-04-10T09:00:00Z", 30);
  assert.equal((await call("POST", `/appointments/${first.body.id}/arrive`, undefined, RECEPTION)).status, 200);
  const r = await call("PATCH", `/appointments/${first.body.id}`, { minutes: 45 }, RECEPTION);
  assert.equal(r.status, 409);
});

test("Appointment: a no-show before the start time is refused and nothing moves", async () => {
  const s = await setup();
  const first = await book(s, "2031-04-10T09:00:00Z", 30);
  const r = await call("POST", `/appointments/${first.body.id}/no-show`, undefined, RECEPTION);
  assert.equal(r.status, 409);
  const after = await call("GET", `/appointments/${first.body.id}`, undefined, RECEPTION);
  assert.equal(after.body.status, "booked");
});

test("Appointment: only a practitioner may mark a visit done", async () => {
  const s = await setup();
  const first = await book(s, "2031-04-10T09:00:00Z", 30);
  await call("POST", `/appointments/${first.body.id}/arrive`, undefined, RECEPTION);
  const refused = await call("POST", `/appointments/${first.body.id}/finish`, undefined, RECEPTION);
  assert.equal(refused.status, 403);
  const done = await call("POST", `/appointments/${first.body.id}/finish`, undefined, PRACTITIONER);
  assert.equal(done.status, 200);
  assert.equal(done.body.status, "done");
});
