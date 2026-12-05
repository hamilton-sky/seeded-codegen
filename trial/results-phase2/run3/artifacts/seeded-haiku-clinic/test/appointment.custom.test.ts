// Hand-written tests for Appointment's hooks (beforeCreate, beforeUpdate, noShow). seeded-codegen wrote this file once;
// the gate runs it (npm test).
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
  await db.$client.exec('TRUNCATE "appointments", "patients", "practitioners" CASCADE');
});

const MANAGER = { "x-user-id": "manager-1", "x-user-role": "manager" };
const RECEPTION = { "x-user-id": "reception-1", "x-user-role": "reception" };
const PRACTITIONER = { "x-user-id": "practitioner-1", "x-user-role": "practitioner" };

/** Calls the app and reads the JSON answer. */
export async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: any }> {
  const r = await fetch(base + path, {
    method,
    headers: body === undefined ? headers : { ...headers, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

async function makePractitioner(name: string): Promise<string> {
  const r = await call("POST", "/practitioners", { fullName: name, specialty: "physio", phone: "+351 21 000 0001" }, MANAGER);
  assert.equal(r.status, 201);
  return r.body.id;
}

async function makePatient(name: string): Promise<string> {
  const r = await call("POST", "/patients", { fullName: name, phone: "+351 21 000 0002" });
  assert.equal(r.status, 201);
  return r.body.id;
}

// Times well in the future, in UTC.
const T9 = "2031-04-10T09:00:00Z";
const T10 = "2031-04-10T10:00:00Z";
const T1030 = "2031-04-10T10:30:00Z";

async function book(practitionerId: string, patientId: string, startsAt: string, minutes: number) {
  return call("POST", "/appointments", { startsAt, minutes, practitionerId, patientId }, RECEPTION);
}

test("Appointment: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/appointments")).status, 200);
});

test("Appointment: create sets endsAt from the start and the length, in UTC", async () => {
  const p = await makePractitioner("Ana Silva");
  const q = await makePatient("Rui Costa");
  const r = await book(p, q, T9, 45);
  assert.equal(r.status, 201);
  assert.equal(r.body.status, "booked");
  assert.equal(new Date(r.body.endsAt).getTime(), Date.parse("2031-04-10T09:45:00Z"));
  assert.match(r.body.endsAt, /Z$/);
});

test("Appointment: a practitioner cannot have two overlapping appointments", async () => {
  const p = await makePractitioner("Ana Silva");
  const q1 = await makePatient("Rui Costa");
  const q2 = await makePatient("Inês Lopes");
  assert.equal((await book(p, q1, T9, 60)).status, 201);
  assert.equal((await book(p, q2, "2031-04-10T09:30:00Z", 30)).status, 409);
});

test("Appointment: one may start the minute the last one ends", async () => {
  const p = await makePractitioner("Ana Silva");
  const q = await makePatient("Rui Costa");
  assert.equal((await book(p, q, T9, 60)).status, 201);
  assert.equal((await book(p, q, T10, 30)).status, 201);
});

test("Appointment: a patient cannot have two overlapping appointments with different practitioners", async () => {
  const p1 = await makePractitioner("Ana Silva");
  const p2 = await makePractitioner("Bruno Reis");
  const q = await makePatient("Rui Costa");
  assert.equal((await book(p1, q, T9, 60)).status, 201);
  const r = await book(p2, q, "2031-04-10T09:15:00Z", 30);
  assert.equal(r.status, 409);
  assert.match(r.body.error, /patient/);
});

test("Appointment: a cancelled appointment frees its slot", async () => {
  const p = await makePractitioner("Ana Silva");
  const q = await makePatient("Rui Costa");
  const first = await book(p, q, T9, 60);
  assert.equal((await call("POST", `/appointments/${first.body.id}/cancel`, undefined, RECEPTION)).status, 200);
  assert.equal((await book(p, q, T9, 60)).status, 201);
});

test("Appointment: a length other than 15, 30, 45 or 60 is refused", async () => {
  const p = await makePractitioner("Ana Silva");
  const q = await makePatient("Rui Costa");
  assert.equal((await book(p, q, T9, 20)).status, 400);
});

test("Appointment: a start in the past is refused", async () => {
  const p = await makePractitioner("Ana Silva");
  const q = await makePatient("Rui Costa");
  assert.equal((await book(p, q, "2020-01-01T09:00:00Z", 30)).status, 400);
});

test("Appointment: a time with no zone is refused", async () => {
  const p = await makePractitioner("Ana Silva");
  const q = await makePatient("Rui Costa");
  assert.equal((await book(p, q, "2031-04-10T09:00:00", 30)).status, 400);
});

test("Appointment: a move into a slot the practitioner holds is refused", async () => {
  const p = await makePractitioner("Ana Silva");
  const q1 = await makePatient("Rui Costa");
  const q2 = await makePatient("Inês Lopes");
  assert.equal((await book(p, q1, T9, 30)).status, 201);
  const second = await book(p, q2, T10, 30);
  const r = await call("PATCH", `/appointments/${second.body.id}`, { startsAt: "2031-04-10T09:00:00Z" }, RECEPTION);
  assert.equal(r.status, 409);
});

test("Appointment: a move to a free slot recomputes endsAt", async () => {
  const p = await makePractitioner("Ana Silva");
  const q = await makePatient("Rui Costa");
  const a = await book(p, q, T9, 30);
  const r = await call("PATCH", `/appointments/${a.body.id}`, { startsAt: T1030, minutes: 60 }, RECEPTION);
  assert.equal(r.status, 200);
  assert.equal(new Date(r.body.endsAt).getTime(), Date.parse("2031-04-10T11:30:00Z"));
});

test("Appointment: no-show before the start time is refused and the move is undone", async () => {
  const p = await makePractitioner("Ana Silva");
  const q = await makePatient("Rui Costa");
  const a = await book(p, q, T9, 30);
  const r = await call("POST", `/appointments/${a.body.id}/no-show`, undefined, RECEPTION);
  assert.equal(r.status, 409);
  const after = await call("GET", `/appointments/${a.body.id}`);
  assert.equal(after.body.status, "booked");
});
