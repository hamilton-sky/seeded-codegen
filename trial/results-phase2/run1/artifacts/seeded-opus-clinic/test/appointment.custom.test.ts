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

/** Calls the app and reads the JSON answer. */
export async function call(method: string, path: string, body?: unknown, role = "manager"): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = { "x-user-id": "desk", "x-user-role": role };
  if (body !== undefined) headers["content-type"] = "application/json";
  const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

async function people(): Promise<{ pr: string; pr2: string; pa: string; pa2: string }> {
  const mk = async (path: string, body: unknown) => {
    const r = await call("POST", path, body);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return r.body.id as string;
  };
  return {
    pr: await mk("/practitioners", { fullName: "Ana Silva", specialty: "physio", phone: "+351 912 345 678" }),
    pr2: await mk("/practitioners", { fullName: "Rui Costa", specialty: "dental", phone: "+351 912 345 679" }),
    pa: await mk("/patients", { fullName: "João Pereira", phone: "+351 913 000 111" }),
    pa2: await mk("/patients", { fullName: "Maria Santos", phone: "+351 913 000 222" }),
  };
}

const book = (practitionerId: string, patientId: string, startsAt: string, minutes = 30) =>
  call("POST", "/appointments", { practitionerId, patientId, startsAt, minutes }, "reception");

test("Appointment: endsAt is worked out and answered in UTC", async () => {
  const { pr, pa } = await people();
  const r = await book(pr, pa, "2031-04-10T10:30:00+01:00", 45);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(new Date(r.body.endsAt).toISOString(), "2031-04-10T10:15:00.000Z");
  assert.equal(r.body.status, "booked");
});

test("Appointment: a length other than 15, 30, 45 or 60 is refused", async () => {
  const { pr, pa } = await people();
  assert.equal((await book(pr, pa, "2031-04-10T09:00:00Z", 20)).status, 400);
});

test("Appointment: a booking in the past is refused", async () => {
  const { pr, pa } = await people();
  assert.equal((await book(pr, pa, "2020-01-01T09:00:00Z")).status, 400);
});

test("Appointment: no double booking for a practitioner or a patient; back to back is fine", async () => {
  const { pr, pr2, pa, pa2 } = await people();
  assert.equal((await book(pr, pa, "2031-04-10T09:00:00Z")).status, 201);
  assert.equal((await book(pr, pa2, "2031-04-10T09:15:00Z")).status, 409);
  assert.equal((await book(pr2, pa, "2031-04-10T09:15:00Z")).status, 409);
  assert.equal((await book(pr, pa2, "2031-04-10T09:30:00Z")).status, 201);
});

test("Appointment: a cancelled appointment frees its time", async () => {
  const { pr, pa, pa2 } = await people();
  const a = await book(pr, pa, "2031-04-10T09:00:00Z");
  assert.equal((await call("POST", `/appointments/${a.body.id}/cancel`, undefined, "reception")).status, 200);
  assert.equal((await book(pr, pa2, "2031-04-10T09:00:00Z")).status, 201);
});

test("Appointment: a move keeps the no-double-booking rule and recomputes endsAt", async () => {
  const { pr, pa, pa2 } = await people();
  await book(pr, pa, "2031-04-10T09:00:00Z");
  const b = await book(pr, pa2, "2031-04-10T10:00:00Z");
  assert.equal((await call("PATCH", `/appointments/${b.body.id}`, { startsAt: "2031-04-10T09:15:00Z" }, "reception")).status, 409);
  const ok = await call("PATCH", `/appointments/${b.body.id}`, { minutes: 60 }, "reception");
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(new Date(ok.body.endsAt).toISOString(), "2031-04-10T11:00:00.000Z");
});

test("Appointment: no-show is refused before the start time", async () => {
  const { pr, pa } = await people();
  const a = await book(pr, pa, "2031-04-10T09:00:00Z");
  assert.equal((await call("POST", `/appointments/${a.body.id}/no-show`, undefined, "reception")).status, 409);
});
