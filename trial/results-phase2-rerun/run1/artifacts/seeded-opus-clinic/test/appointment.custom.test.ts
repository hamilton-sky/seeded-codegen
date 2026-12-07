// Hand-written tests for Appointment's hooks (beforeCreate, beforeUpdate) and the no-show effect.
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
  await db.$client.exec("TRUNCATE \"appointments\", \"patients\", \"practitioners\" CASCADE");
});

type Who = { id: string; role?: string };
const manager: Who = { id: "mia", role: "manager" };
const reception: Who = { id: "rita", role: "reception" };

/** Calls the app and reads the JSON answer. */
export async function call(method: string, path: string, body?: unknown, who?: Who): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (who) {
    headers["x-user-id"] = who.id;
    if (who.role) headers["x-user-role"] = who.role;
  }
  const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

async function setup() {
  const p1 = await call("POST", "/practitioners", { fullName: "Ana Silva", specialty: "physio", phone: "+351 912 345 678" }, manager);
  const p2 = await call("POST", "/practitioners", { fullName: "Rui Costa", specialty: "dental", phone: "+351 912 345 679" }, manager);
  const pa = await call("POST", "/patients", { fullName: "João Sousa", phone: "+351 913 000 111" });
  const pb = await call("POST", "/patients", { fullName: "Maria Reis", phone: "+351 913 000 222" });
  assert.equal(p1.status, 201);
  assert.equal(pa.status, 201);
  return { p1: p1.body.id, p2: p2.body.id, pa: pa.body.id, pb: pb.body.id };
}

test("Appointment: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/appointments")).status, 200);
});

test("Appointment: endsAt is startsAt plus the length, in UTC", async () => {
  const s = await setup();
  const r = await call("POST", "/appointments", { practitionerId: s.p1, patientId: s.pa, startsAt: "2031-04-10T10:30:00+01:00", minutes: 45 }, reception);
  assert.equal(r.status, 201);
  assert.equal(r.body.startsAt, "2031-04-10T09:30:00.000Z");
  assert.equal(r.body.endsAt, "2031-04-10T10:15:00.000Z");
  assert.equal(r.body.status, "booked");
  assert.equal(r.body.bookedBy, "rita");
});

test("Appointment: a length other than 15, 30, 45 or 60 is refused", async () => {
  const s = await setup();
  const r = await call("POST", "/appointments", { practitionerId: s.p1, patientId: s.pa, startsAt: "2031-04-10T09:30:00Z", minutes: 20 }, reception);
  assert.equal(r.status, 400);
});

test("Appointment: a time in the past is refused", async () => {
  const s = await setup();
  const r = await call("POST", "/appointments", { practitionerId: s.p1, patientId: s.pa, startsAt: "2020-01-01T09:00:00Z", minutes: 30 }, reception);
  assert.equal(r.status, 400);
});

test("Appointment: an unknown practitioner is a 400", async () => {
  const s = await setup();
  const r = await call("POST", "/appointments", { practitionerId: "nope", patientId: s.pa, startsAt: "2031-04-10T09:30:00Z", minutes: 30 }, reception);
  assert.equal(r.status, 400);
});

test("Appointment: no double booking for a practitioner or a patient; touching is fine; cancelled frees the slot", async () => {
  const s = await setup();
  const a = await call("POST", "/appointments", { practitionerId: s.p1, patientId: s.pa, startsAt: "2031-04-10T09:00:00Z", minutes: 60 }, reception);
  assert.equal(a.status, 201);
  const samePractitioner = await call("POST", "/appointments", { practitionerId: s.p1, patientId: s.pb, startsAt: "2031-04-10T09:30:00Z", minutes: 30 }, reception);
  assert.equal(samePractitioner.status, 409);
  const samePatient = await call("POST", "/appointments", { practitionerId: s.p2, patientId: s.pa, startsAt: "2031-04-10T09:45:00Z", minutes: 30 }, reception);
  assert.equal(samePatient.status, 409);
  const touching = await call("POST", "/appointments", { practitionerId: s.p1, patientId: s.pb, startsAt: "2031-04-10T10:00:00Z", minutes: 30 }, reception);
  assert.equal(touching.status, 201);
  assert.equal((await call("POST", `/appointments/${a.body.id}/cancel`, undefined, reception)).status, 200);
  const again = await call("POST", "/appointments", { practitionerId: s.p1, patientId: s.pb, startsAt: "2031-04-10T09:00:00Z", minutes: 30 }, reception);
  assert.equal(again.status, 201);
});

test("Appointment: moving keeps endsAt in step and still refuses a double booking", async () => {
  const s = await setup();
  const a = await call("POST", "/appointments", { practitionerId: s.p1, patientId: s.pa, startsAt: "2031-04-10T09:00:00Z", minutes: 30 }, reception);
  const b = await call("POST", "/appointments", { practitionerId: s.p1, patientId: s.pb, startsAt: "2031-04-10T11:00:00Z", minutes: 30 }, reception);
  const moved = await call("PATCH", `/appointments/${a.body.id}`, { minutes: 60 }, reception);
  assert.equal(moved.status, 200);
  assert.equal(moved.body.endsAt, "2031-04-10T10:00:00.000Z");
  const clash = await call("PATCH", `/appointments/${b.body.id}`, { startsAt: "2031-04-10T09:30:00Z" }, reception);
  assert.equal(clash.status, 409);
});

test("Appointment: time can't change once it is no longer booked", async () => {
  const s = await setup();
  const a = await call("POST", "/appointments", { practitionerId: s.p1, patientId: s.pa, startsAt: "2031-04-10T09:00:00Z", minutes: 30 }, reception);
  assert.equal((await call("POST", `/appointments/${a.body.id}/cancel`, undefined, reception)).status, 200);
  const r = await call("PATCH", `/appointments/${a.body.id}`, { minutes: 45 }, reception);
  assert.equal(r.status, 409);
});

test("Appointment: a no-show before the start time is refused", async () => {
  const s = await setup();
  const a = await call("POST", "/appointments", { practitionerId: s.p1, patientId: s.pa, startsAt: "2031-04-10T09:00:00Z", minutes: 30 }, reception);
  const r = await call("POST", `/appointments/${a.body.id}/no-show`, undefined, reception);
  assert.equal(r.status, 409);
});
