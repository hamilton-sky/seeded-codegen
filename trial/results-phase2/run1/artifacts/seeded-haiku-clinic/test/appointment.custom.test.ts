// Hand-written tests for Appointment's hooks (beforeCreate, beforeUpdate) and its no-show effect. seeded-codegen wrote
// this file once and never touches it again; the gate runs it (npm test). The generated tests in test/app.test.ts only
// assert what no hook can change (hookSets: endsAt): pin here what your hooks do.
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

const RECEPTION = { "x-user-id": "rita", "x-user-role": "reception" };
const MANAGER = { "x-user-id": "joao", "x-user-role": "manager" };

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
): Promise<{ status: number; body: unknown }> {
  const r = await fetch(base + path, {
    method,
    headers: body === undefined ? headers : { ...headers, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

async function practitioner(name: string): Promise<string> {
  const r = await call("POST", "/practitioners", { fullName: name, specialty: "physio", phone: "+351 21 000 0000" }, MANAGER);
  assert.equal(r.status, 201);
  return (r.body as { id: string }).id;
}

async function patient(name: string): Promise<string> {
  const r = await call("POST", "/patients", { fullName: name, phone: "+351 21 111 1111" });
  assert.equal(r.status, 201);
  return (r.body as { id: string }).id;
}

async function book(practitionerId: string, patientId: string, startsAt: string, minutes: number) {
  return call("POST", "/appointments", { practitionerId, patientId, startsAt, minutes }, RECEPTION);
}

test("Appointment: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/appointments")).status, 200);
});

test("Appointment: booking sets endsAt to start plus length", async () => {
  const p = await practitioner("Ana Lopes");
  const q = await patient("Rui Costa");
  const r = await book(p, q, "2031-04-10T09:00:00Z", 30);
  assert.equal(r.status, 201);
  const a = r.body as { startsAt: string; endsAt: string; status: string; bookedBy: string };
  assert.equal(new Date(a.endsAt).getTime() - new Date(a.startsAt).getTime(), 30 * 60_000);
  assert.equal(a.status, "booked");
  assert.equal(a.bookedBy, "rita");
});

test("Appointment: a length other than 15, 30, 45 or 60 is refused", async () => {
  const p = await practitioner("Ana Lopes");
  const q = await patient("Rui Costa");
  const r = await book(p, q, "2031-04-10T09:00:00Z", 20);
  assert.equal(r.status, 400);
});

test("Appointment: a start in the past is refused", async () => {
  const p = await practitioner("Ana Lopes");
  const q = await patient("Rui Costa");
  const r = await book(p, q, "2020-01-01T09:00:00Z", 30);
  assert.equal(r.status, 400);
});

test("Appointment: a practitioner cannot be double-booked, but back-to-back is fine", async () => {
  const p = await practitioner("Ana Lopes");
  const q1 = await patient("Rui Costa");
  const q2 = await patient("Sofia Dias");
  assert.equal((await book(p, q1, "2031-04-10T09:00:00Z", 30)).status, 201);
  assert.equal((await book(p, q2, "2031-04-10T09:15:00Z", 30)).status, 409);
  assert.equal((await book(p, q2, "2031-04-10T09:30:00Z", 30)).status, 201);
});

test("Appointment: a patient cannot be double-booked with another practitioner", async () => {
  const p1 = await practitioner("Ana Lopes");
  const p2 = await practitioner("Bruno Reis");
  const q = await patient("Rui Costa");
  assert.equal((await book(p1, q, "2031-04-10T09:00:00Z", 60)).status, 201);
  assert.equal((await book(p2, q, "2031-04-10T09:30:00Z", 30)).status, 409);
});

test("Appointment: a cancelled appointment frees its time", async () => {
  const p = await practitioner("Ana Lopes");
  const q = await patient("Rui Costa");
  const first = (await book(p, q, "2031-04-10T09:00:00Z", 30)).body as { id: string };
  assert.equal((await call("POST", `/appointments/${first.id}/cancel`, undefined, RECEPTION)).status, 200);
  assert.equal((await book(p, q, "2031-04-10T09:00:00Z", 30)).status, 201);
});

test("Appointment: no-show is refused before the start time has passed", async () => {
  const p = await practitioner("Ana Lopes");
  const q = await patient("Rui Costa");
  const a = (await book(p, q, "2031-04-10T09:00:00Z", 30)).body as { id: string };
  assert.equal((await call("POST", `/appointments/${a.id}/no-show`, undefined, RECEPTION)).status, 409);
  const now = (await call("GET", `/appointments/${a.id}`, undefined, RECEPTION)).body as { status: string };
  assert.equal(now.status, "booked");
});

test("Appointment: a moved booked appointment keeps endsAt in step and still cannot overlap", async () => {
  const p = await practitioner("Ana Lopes");
  const q1 = await patient("Rui Costa");
  const q2 = await patient("Sofia Dias");
  const a = (await book(p, q1, "2031-04-10T09:00:00Z", 30)).body as { id: string };
  await book(p, q2, "2031-04-10T10:00:00Z", 30);
  const clash = await call("PATCH", `/appointments/${a.id}`, { startsAt: "2031-04-10T09:45:00Z" }, RECEPTION);
  assert.equal(clash.status, 409);
  const moved = await call("PATCH", `/appointments/${a.id}`, { startsAt: "2031-04-10T09:30:00Z", minutes: 45 }, RECEPTION);
  assert.equal(moved.status, 200);
  const b = moved.body as { startsAt: string; endsAt: string };
  assert.equal(new Date(b.endsAt).getTime() - new Date(b.startsAt).getTime(), 45 * 60_000);
});

test("Appointment: a cancelled appointment cannot be changed", async () => {
  const p = await practitioner("Ana Lopes");
  const q = await patient("Rui Costa");
  const a = (await book(p, q, "2031-04-10T09:00:00Z", 30)).body as { id: string };
  await call("POST", `/appointments/${a.id}/cancel`, undefined, RECEPTION);
  assert.equal((await call("PATCH", `/appointments/${a.id}`, { minutes: 60 }, RECEPTION)).status, 409);
});
