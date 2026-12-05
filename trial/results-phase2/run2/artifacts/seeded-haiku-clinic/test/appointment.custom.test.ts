// Hand-written tests for Appointment's hooks (beforeCreate, beforeUpdate) and the no-show effect. seeded-codegen wrote this
// file once and never touches it again; the gate runs it (npm test). The generated tests in test/app.test.ts only assert what
// no hook can change (hookSets: endsAt): pin here what your hooks do.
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

const MANAGER = { "x-user-id": "mia", "x-user-role": "manager" };
const DESK = { "x-user-id": "rosa", "x-user-role": "reception" };
const DOCTOR = { "x-user-id": "joao", "x-user-role": "practitioner" };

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

/** Calls the app with optional headers and reads the JSON answer. */
export async function call(
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: any }> {
  const h: Record<string, string> = { ...headers };
  if (body !== undefined) h["content-type"] = "application/json";
  const r = await fetch(base + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

async function practitioner(): Promise<string> {
  const r = await call("POST", "/practitioners", { fullName: "Ana Silva", specialty: "physio", phone: "+351 21 000 0001" }, MANAGER);
  assert.equal(r.status, 201);
  return r.body.id;
}

async function patient(name = "Pedro Costa"): Promise<string> {
  const r = await call("POST", "/patients", { fullName: name, phone: "+351 91 000 0002" });
  assert.equal(r.status, 201);
  return r.body.id;
}

function book(practitionerId: string, patientId: string, startsAt: string, minutes: number) {
  return call("POST", "/appointments", { practitionerId, patientId, startsAt, minutes }, DESK);
}

test("Appointment: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/appointments")).status, 200);
});

test("Appointment: a new booking starts booked, with its end time worked out in UTC", async () => {
  const pr = await practitioner();
  const pa = await patient();
  const r = await book(pr, pa, "2099-06-01T09:00:00+01:00", 45);
  assert.equal(r.status, 201);
  assert.equal(r.body.status, "booked");
  assert.equal(r.body.startsAt, "2099-06-01T08:00:00.000Z");
  assert.equal(r.body.endsAt, "2099-06-01T08:45:00.000Z");
  assert.equal(r.body.bookedBy, "rosa");
});

test("Appointment: a booking in the past is refused with 400", async () => {
  const r = await book(await practitioner(), await patient(), "2001-06-01T09:00:00Z", 30);
  assert.equal(r.status, 400);
  assert.ok(r.body.error);
});

test("Appointment: a length other than 15, 30, 45 or 60 is refused with 400", async () => {
  const r = await book(await practitioner(), await patient(), "2099-06-01T09:00:00Z", 20);
  assert.equal(r.status, 400);
});

test("Appointment: a practitioner cannot have two overlapping appointments; back-to-back is fine", async () => {
  const pr = await practitioner();
  assert.equal((await book(pr, await patient("A"), "2099-06-01T09:00:00Z", 30)).status, 201);
  assert.equal((await book(pr, await patient("B"), "2099-06-01T09:15:00Z", 30)).status, 409);
  assert.equal((await book(pr, await patient("C"), "2099-06-01T09:30:00Z", 30)).status, 201);
});

test("Appointment: a patient cannot be booked with two practitioners at once", async () => {
  const pa = await patient();
  assert.equal((await book(await practitioner(), pa, "2099-06-01T09:00:00Z", 60)).status, 201);
  const r = await book(await practitioner(), pa, "2099-06-01T09:30:00Z", 30);
  assert.equal(r.status, 409);
});

test("Appointment: a cancelled appointment frees its time", async () => {
  const pr = await practitioner();
  const pa = await patient();
  const first = await book(pr, pa, "2099-06-01T09:00:00Z", 30);
  assert.equal((await call("POST", `/appointments/${first.body.id}/cancel`, undefined, DESK)).status, 200);
  assert.equal((await book(pr, await patient("Other"), "2099-06-01T09:00:00Z", 30)).status, 201);
});

test("Appointment: moving a booked appointment onto another one is refused; its end time follows the new length", async () => {
  const pr = await practitioner();
  const a = await book(pr, await patient("A"), "2099-06-01T09:00:00Z", 30);
  await book(pr, await patient("B"), "2099-06-01T10:00:00Z", 30);
  const clash = await call("PATCH", `/appointments/${a.body.id}`, { startsAt: "2099-06-01T09:45:00Z", minutes: 30 }, DESK);
  assert.equal(clash.status, 409);
  const ok = await call("PATCH", `/appointments/${a.body.id}`, { minutes: 60 }, DESK);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.endsAt, "2099-06-01T10:00:00.000Z");
});

test("Appointment: a no-show before the start time is refused with 409", async () => {
  const a = await book(await practitioner(), await patient(), "2099-06-01T09:00:00Z", 30);
  const r = await call("POST", `/appointments/${a.body.id}/no-show`, undefined, DESK);
  assert.equal(r.status, 409);
  const row = await call("GET", `/appointments/${a.body.id}`, undefined, DESK);
  assert.equal(row.body.status, "booked");
});
