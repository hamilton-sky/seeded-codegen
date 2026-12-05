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

/** Calls the app and reads the JSON answer, as the given role (default: manager). */
export async function call(method: string, path: string, body?: unknown, role = "manager"): Promise<{ status: number; body: unknown }> {
  const headers: Record<string, string> = { "x-user-id": `${role}-1`, "x-user-role": role };
  if (body !== undefined) headers["content-type"] = "application/json";
  const r = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

const day = new Date(Date.now() + 3 * 86_400_000);
day.setUTCHours(9, 0, 0, 0);
const at = (minutesAfter: number) => new Date(day.getTime() + minutesAfter * 60_000).toISOString();

async function people(): Promise<{ pr: string; pr2: string; pa: string; pa2: string }> {
  const mk = async (path: string, body: unknown) => ((await call("POST", path, body)).body as { id: string }).id;
  return {
    pr: await mk("/practitioners", { fullName: "Ana Silva", specialty: "physio", phone: "+351 210 000 001" }),
    pr2: await mk("/practitioners", { fullName: "Rui Costa", specialty: "dental", phone: "+351 210 000 002" }),
    pa: await mk("/patients", { fullName: "Joao Pereira", phone: "+351 910 000 001" }),
    pa2: await mk("/patients", { fullName: "Maria Santos", phone: "+351 910 000 002" }),
  };
}

test("Appointment: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/appointments")).status, 200);
});

test("Appointment: endsAt is worked out from the start and the length", async () => {
  const { pr, pa } = await people();
  const r = await call("POST", "/appointments", { practitionerId: pr, patientId: pa, startsAt: at(0), minutes: 45 }, "reception");
  assert.equal(r.status, 201);
  assert.equal(Date.parse((r.body as { endsAt: string }).endsAt), Date.parse(at(45)));
});

test("Appointment: a length other than 15, 30, 45 or 60 is refused", async () => {
  const { pr, pa } = await people();
  const r = await call("POST", "/appointments", { practitionerId: pr, patientId: pa, startsAt: at(0), minutes: 20 }, "reception");
  assert.equal(r.status, 400);
});

test("Appointment: a start in the past is refused", async () => {
  const { pr, pa } = await people();
  const r = await call("POST", "/appointments", { practitionerId: pr, patientId: pa, startsAt: "2020-01-01T09:00:00Z", minutes: 30 }, "reception");
  assert.equal(r.status, 400);
});

test("Appointment: no double booking for a practitioner or a patient; back to back is fine; cancelled frees the time", async () => {
  const { pr, pr2, pa, pa2 } = await people();
  const first = await call("POST", "/appointments", { practitionerId: pr, patientId: pa, startsAt: at(0), minutes: 60 }, "reception");
  assert.equal(first.status, 201);
  assert.equal((await call("POST", "/appointments", { practitionerId: pr, patientId: pa2, startsAt: at(30), minutes: 30 }, "reception")).status, 409);
  assert.equal((await call("POST", "/appointments", { practitionerId: pr2, patientId: pa, startsAt: at(30), minutes: 30 }, "reception")).status, 409);
  assert.equal((await call("POST", "/appointments", { practitionerId: pr, patientId: pa2, startsAt: at(60), minutes: 30 }, "reception")).status, 201);
  const id = (first.body as { id: string }).id;
  assert.equal((await call("POST", `/appointments/${id}/cancel`, undefined, "reception")).status, 200);
  assert.equal((await call("POST", "/appointments", { practitionerId: pr2, patientId: pa, startsAt: at(0), minutes: 30 }, "reception")).status, 201);
});

test("Appointment: moving keeps endsAt and the no-double-booking rule", async () => {
  const { pr, pa, pa2 } = await people();
  await call("POST", "/appointments", { practitionerId: pr, patientId: pa, startsAt: at(0), minutes: 30 }, "reception");
  const b = await call("POST", "/appointments", { practitionerId: pr, patientId: pa2, startsAt: at(60), minutes: 30 }, "reception");
  const id = (b.body as { id: string }).id;
  assert.equal((await call("PATCH", `/appointments/${id}`, { startsAt: at(15) }, "reception")).status, 409);
  const ok = await call("PATCH", `/appointments/${id}`, { minutes: 60 }, "reception");
  assert.equal(ok.status, 200);
  assert.equal(Date.parse((ok.body as { endsAt: string }).endsAt), Date.parse(at(120)));
});

test("Appointment: a cancelled appointment can't be changed", async () => {
  const { pr, pa } = await people();
  const a = await call("POST", "/appointments", { practitionerId: pr, patientId: pa, startsAt: at(0), minutes: 30 }, "reception");
  const id = (a.body as { id: string }).id;
  await call("POST", `/appointments/${id}/cancel`, undefined, "reception");
  assert.equal((await call("PATCH", `/appointments/${id}`, { minutes: 60 }, "reception")).status, 409);
});

test("Appointment: no-show before the start time is refused", async () => {
  const { pr, pa } = await people();
  const a = await call("POST", "/appointments", { practitionerId: pr, patientId: pa, startsAt: at(0), minutes: 30 }, "reception");
  const id = (a.body as { id: string }).id;
  assert.equal((await call("POST", `/appointments/${id}/no-show`, undefined, "reception")).status, 409);
  assert.equal(((await call("GET", `/appointments/${id}`)).body as { status: string }).status, "booked");
});
