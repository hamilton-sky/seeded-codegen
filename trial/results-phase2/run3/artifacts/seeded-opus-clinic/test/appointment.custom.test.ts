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
  await db.$client.exec("TRUNCATE \"appointments\" CASCADE");
});

/** Calls the app as a user with a role and reads the JSON answer. */
export async function call(method: string, path: string, body?: unknown, role = "reception"): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = { "x-user-id": `${role}-1`, "x-user-role": role };
  if (body !== undefined) headers["content-type"] = "application/json";
  const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

const FUTURE = "2031-04-10T09:00:00Z";

async function parents(): Promise<{ practitionerId: string; patientId: string }> {
  const pr = await call("POST", "/practitioners", { fullName: "Ana Costa", specialty: "physio", phone: "+351 912 345 678" }, "manager");
  assert.equal(pr.status, 201);
  const pa = await call("POST", "/patients", { fullName: "Rui Silva", phone: "+351 913 000 111" });
  assert.equal(pa.status, 201);
  return { practitionerId: pr.body.id, patientId: pa.body.id };
}

test("Appointment: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/appointments")).status, 200);
});

test("Appointment: endsAt is startsAt plus the length, in UTC", async () => {
  const p = await parents();
  const r = await call("POST", "/appointments", { ...p, startsAt: "2031-04-10T10:30:00+01:00", minutes: 45 });
  assert.equal(r.status, 201);
  assert.equal(new Date(r.body.endsAt).toISOString(), "2031-04-10T10:15:00.000Z");
  assert.match(r.body.endsAt, /Z$/);
});

test("Appointment: a length other than 15, 30, 45 or 60 is refused", async () => {
  const p = await parents();
  const r = await call("POST", "/appointments", { ...p, startsAt: FUTURE, minutes: 20 });
  assert.equal(r.status, 400);
  assert.equal(typeof r.body.error, "string");
});

test("Appointment: a start in the past is refused", async () => {
  const p = await parents();
  const r = await call("POST", "/appointments", { ...p, startsAt: "2020-01-01T09:00:00Z", minutes: 30 });
  assert.equal(r.status, 400);
});

test("Appointment: no double booking, back to back is fine, a cancelled slot is free", async () => {
  const p = await parents();
  const first = await call("POST", "/appointments", { ...p, startsAt: FUTURE, minutes: 30 });
  assert.equal(first.status, 201);
  const clash = await call("POST", "/appointments", { ...p, startsAt: "2031-04-10T09:15:00Z", minutes: 15 });
  assert.equal(clash.status, 409);
  const next = await call("POST", "/appointments", { ...p, startsAt: "2031-04-10T09:30:00Z", minutes: 15 });
  assert.equal(next.status, 201);
  assert.equal((await call("POST", `/appointments/${first.body.id}/cancel`)).status, 200);
  const again = await call("POST", "/appointments", { ...p, startsAt: FUTURE, minutes: 30 });
  assert.equal(again.status, 201);
});

test("Appointment: a patient can't be double-booked with two practitioners", async () => {
  const p = await parents();
  const other = await call("POST", "/practitioners", { fullName: "Marta Reis", specialty: "dental", phone: "+351 914 222 333" }, "manager");
  assert.equal((await call("POST", "/appointments", { ...p, startsAt: FUTURE, minutes: 60 })).status, 201);
  const r = await call("POST", "/appointments", { patientId: p.patientId, practitionerId: other.body.id, startsAt: "2031-04-10T09:30:00Z", minutes: 30 });
  assert.equal(r.status, 409);
});

test("Appointment: changing the length keeps endsAt and refuses an overlap", async () => {
  const p = await parents();
  const a = await call("POST", "/appointments", { ...p, startsAt: FUTURE, minutes: 15 });
  await call("POST", "/appointments", { ...p, startsAt: "2031-04-10T09:30:00Z", minutes: 15 });
  const ok = await call("PATCH", `/appointments/${a.body.id}`, { minutes: 30 });
  assert.equal(ok.status, 200);
  assert.equal(new Date(ok.body.endsAt).toISOString(), "2031-04-10T09:30:00.000Z");
  const bad = await call("PATCH", `/appointments/${a.body.id}`, { minutes: 45 });
  assert.equal(bad.status, 409);
});

test("Appointment: a cancelled appointment can't be changed", async () => {
  const p = await parents();
  const a = await call("POST", "/appointments", { ...p, startsAt: FUTURE, minutes: 15 });
  await call("POST", `/appointments/${a.body.id}/cancel`);
  const r = await call("PATCH", `/appointments/${a.body.id}`, { minutes: 30 });
  assert.equal(r.status, 409);
});

test("Appointment: no-show is refused before the start time", async () => {
  const p = await parents();
  const a = await call("POST", "/appointments", { ...p, startsAt: FUTURE, minutes: 15 });
  const r = await call("POST", `/appointments/${a.body.id}/no-show`);
  assert.equal(r.status, 409);
  assert.equal((await call("GET", `/appointments/${a.body.id}`)).body.status, "booked");
});
