// Hand-written tests for Appointment's hooks (beforeCreate, beforeUpdate, the no-show effect). seeded-codegen wrote this file once and never touches it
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
  await db.$client.exec('TRUNCATE "appointments", "practitioners", "patients" CASCADE');
});

type User = { id: string; role: string };
const MANAGER: User = { id: "maria", role: "manager" };
const RECEPTION: User = { id: "ana", role: "reception" };
const PRACTITIONER: User = { id: "joao", role: "practitioner" };

/** Calls the app with optional sign-in headers and reads the JSON answer. */
export async function call(method: string, path: string, body?: unknown, user?: User): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (user) {
    headers["x-user-id"] = user.id;
    headers["x-user-role"] = user.role;
  }
  const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

/** A start time far in the future, `h` hours after a fixed day. */
const at = (h: number) => new Date(Date.UTC(2099, 0, 10, 9, 0) + h * 3_600_000).toISOString();

async function makePractitioner(): Promise<string> {
  const r = await call("POST", "/practitioners", { fullName: "Dr Lima", specialty: "physio", phone: "+351 21 000 0000" }, MANAGER);
  assert.equal(r.status, 201);
  return r.body.id;
}

async function makePatient(name: string): Promise<string> {
  const r = await call("POST", "/patients", { fullName: name, phone: "+351 91 000 0000" });
  assert.equal(r.status, 201);
  return r.body.id;
}

test("Appointment: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/appointments")).status, 200);
});

test("Appointment: booking sets endsAt from the start and the length", async () => {
  const p = await makePractitioner();
  const pt = await makePatient("Rui");
  const r = await call("POST", "/appointments", { practitionerId: p, patientId: pt, startsAt: at(0), minutes: 45 }, RECEPTION);
  assert.equal(r.status, 201);
  assert.equal(r.body.endsAt, at(0.75));
  assert.equal(r.body.status, "booked");
});

test("Appointment: a booking in the past is refused with 400", async () => {
  const p = await makePractitioner();
  const pt = await makePatient("Rui");
  const r = await call("POST", "/appointments", { practitionerId: p, patientId: pt, startsAt: "2000-01-01T09:00:00Z", minutes: 30 }, RECEPTION);
  assert.equal(r.status, 400);
  assert.ok(r.body.error);
});

test("Appointment: a length other than 15, 30, 45 or 60 is refused with 400", async () => {
  const p = await makePractitioner();
  const pt = await makePatient("Rui");
  const r = await call("POST", "/appointments", { practitionerId: p, patientId: pt, startsAt: at(0), minutes: 20 }, RECEPTION);
  assert.equal(r.status, 400);
});

test("Appointment: an unknown practitioner is refused with 400", async () => {
  const pt = await makePatient("Rui");
  const r = await call("POST", "/appointments", { practitionerId: "nobody", patientId: pt, startsAt: at(0), minutes: 30 }, RECEPTION);
  assert.equal(r.status, 400);
});

test("Appointment: a practitioner cannot have two overlapping appointments (409)", async () => {
  const p = await makePractitioner();
  const a = await makePatient("Rui");
  const b = await makePatient("Ines");
  assert.equal((await call("POST", "/appointments", { practitionerId: p, patientId: a, startsAt: at(0), minutes: 60 }, RECEPTION)).status, 201);
  const r = await call("POST", "/appointments", { practitionerId: p, patientId: b, startsAt: at(0.5), minutes: 30 }, RECEPTION);
  assert.equal(r.status, 409);
});

test("Appointment: a patient cannot have overlapping appointments with two practitioners (409)", async () => {
  const p1 = await makePractitioner();
  const p2 = await makePractitioner();
  const pt = await makePatient("Rui");
  assert.equal((await call("POST", "/appointments", { practitionerId: p1, patientId: pt, startsAt: at(0), minutes: 60 }, RECEPTION)).status, 201);
  const r = await call("POST", "/appointments", { practitionerId: p2, patientId: pt, startsAt: at(0.25), minutes: 15 }, RECEPTION);
  assert.equal(r.status, 409);
});

test("Appointment: one may start the minute the last one ends", async () => {
  const p = await makePractitioner();
  const a = await makePatient("Rui");
  const b = await makePatient("Ines");
  assert.equal((await call("POST", "/appointments", { practitionerId: p, patientId: a, startsAt: at(0), minutes: 60 }, RECEPTION)).status, 201);
  const r = await call("POST", "/appointments", { practitionerId: p, patientId: b, startsAt: at(1), minutes: 30 }, RECEPTION);
  assert.equal(r.status, 201);
});

test("Appointment: a cancelled appointment frees its time", async () => {
  const p = await makePractitioner();
  const a = await makePatient("Rui");
  const b = await makePatient("Ines");
  const first = await call("POST", "/appointments", { practitionerId: p, patientId: a, startsAt: at(0), minutes: 60 }, RECEPTION);
  assert.equal(first.status, 201);
  assert.equal((await call("POST", `/appointments/${first.body.id}/cancel`, undefined, RECEPTION)).status, 200);
  const r = await call("POST", "/appointments", { practitionerId: p, patientId: b, startsAt: at(0), minutes: 60 }, RECEPTION);
  assert.equal(r.status, 201);
});

test("Appointment: a moved time that overlaps another booking is refused (409)", async () => {
  const p = await makePractitioner();
  const a = await makePatient("Rui");
  const b = await makePatient("Ines");
  await call("POST", "/appointments", { practitionerId: p, patientId: a, startsAt: at(0), minutes: 60 }, RECEPTION);
  const second = await call("POST", "/appointments", { practitionerId: p, patientId: b, startsAt: at(3), minutes: 60 }, RECEPTION);
  assert.equal(second.status, 201);
  const r = await call("PATCH", `/appointments/${second.body.id}`, { startsAt: at(0.5) }, RECEPTION);
  assert.equal(r.status, 409);
});

test("Appointment: a time change on a booked appointment moves endsAt", async () => {
  const p = await makePractitioner();
  const a = await makePatient("Rui");
  const created = await call("POST", "/appointments", { practitionerId: p, patientId: a, startsAt: at(0), minutes: 30 }, RECEPTION);
  const r = await call("PATCH", `/appointments/${created.body.id}`, { minutes: 60 }, RECEPTION);
  assert.equal(r.status, 200);
  assert.equal(r.body.endsAt, at(1));
});

test("Appointment: a cancelled appointment cannot be changed (409)", async () => {
  const p = await makePractitioner();
  const a = await makePatient("Rui");
  const created = await call("POST", "/appointments", { practitionerId: p, patientId: a, startsAt: at(0), minutes: 30 }, RECEPTION);
  await call("POST", `/appointments/${created.body.id}/cancel`, undefined, RECEPTION);
  const r = await call("PATCH", `/appointments/${created.body.id}`, { minutes: 45 }, RECEPTION);
  assert.equal(r.status, 409);
});

test("Appointment: no-show is refused before the start time (409) and the appointment stays booked", async () => {
  const p = await makePractitioner();
  const a = await makePatient("Rui");
  const created = await call("POST", "/appointments", { practitionerId: p, patientId: a, startsAt: at(0), minutes: 30 }, RECEPTION);
  const r = await call("POST", `/appointments/${created.body.id}/no-show`, undefined, RECEPTION);
  assert.equal(r.status, 409);
  const after = await call("GET", `/appointments/${created.body.id}`, undefined, RECEPTION);
  assert.equal(after.body.status, "booked");
});

test("Appointment: a practitioner cannot mark a booked appointment done (it must arrive first)", async () => {
  const p = await makePractitioner();
  const a = await makePatient("Rui");
  const created = await call("POST", "/appointments", { practitionerId: p, patientId: a, startsAt: at(0), minutes: 30 }, RECEPTION);
  const r = await call("POST", `/appointments/${created.body.id}/finish`, undefined, PRACTITIONER);
  assert.equal(r.status, 409);
});
