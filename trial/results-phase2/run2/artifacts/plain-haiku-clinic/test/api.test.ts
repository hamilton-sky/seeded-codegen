import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { openDatabase } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base = "";

before(async () => {
  const db = await openDatabase();
  server = createApp(db).listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

interface CallOptions {
  user?: string;
  role?: string;
  body?: unknown;
}

async function call(method: string, path: string, opts: CallOptions = {}) {
  const headers: Record<string, string> = {};
  if (opts.user) headers["x-user-id"] = opts.user;
  if (opts.role) headers["x-user-role"] = opts.role;
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(base + path, {
    method,
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
}

const MANAGER = { user: "mgr", role: "manager" };
const DESK = { user: "anna", role: "reception" };
const DOCTOR = { user: "joao", role: "practitioner" };

async function makePractitioner(): Promise<string> {
  const r = await call("POST", "/practitioners", {
    ...MANAGER,
    body: { fullName: "Ines Pato", specialty: "dental", phone: "+351 210 000 001" },
  });
  assert.equal(r.status, 201);
  return r.body.id;
}

async function makePatient(): Promise<string> {
  const r = await call("POST", "/patients", { body: { fullName: "Rui Silva", phone: "+351 910 000 001" } });
  assert.equal(r.status, 201);
  return r.body.id;
}

test("only the manager adds practitioners", async () => {
  const body = { fullName: "Carla Dias", specialty: "physio", phone: "+351 210 000 002" };
  assert.equal((await call("POST", "/practitioners", { body })).status, 401);
  assert.equal((await call("POST", "/practitioners", { ...DESK, body })).status, 403);
  assert.equal((await call("POST", "/practitioners", { ...MANAGER, body })).status, 201);
});

test("anyone may register a patient, and unknown ids are 404 JSON", async () => {
  const r = await call("POST", "/patients", { body: { fullName: "Ana Lopes", phone: "+351 900", email: "ana@example.pt" } });
  assert.equal(r.status, 201);
  const missing = await call("GET", "/patients/nope");
  assert.equal(missing.status, 404);
  assert.equal(typeof missing.body.error, "string");
});

test("appointments need a zone, a valid length and a free slot", async () => {
  const practitionerId = await makePractitioner();
  const patientId = await makePatient();
  const base = { practitionerId, patientId, minutes: 30 };

  const noZone = await call("POST", "/appointments", { ...DESK, body: { ...base, startsAt: "2031-04-10T09:30:00" } });
  assert.equal(noZone.status, 400);
  const badLength = await call("POST", "/appointments", {
    ...DESK,
    body: { ...base, minutes: 20, startsAt: "2031-04-10T09:30:00Z" },
  });
  assert.equal(badLength.status, 400);

  const first = await call("POST", "/appointments", {
    ...DESK,
    body: { ...base, startsAt: "2031-04-10T09:30:00+01:00", status: "done" },
  });
  assert.equal(first.status, 201);
  assert.equal(first.body.startsAt, "2031-04-10T08:30:00.000Z");
  assert.equal(first.body.endsAt, "2031-04-10T09:00:00.000Z");
  assert.equal(first.body.status, "booked");
  assert.equal(first.body.bookedBy, "anna");

  const clash = await call("POST", "/appointments", { ...DESK, body: { ...base, startsAt: "2031-04-10T08:45:00Z" } });
  assert.equal(clash.status, 409);

  const next = await call("POST", "/appointments", { ...DESK, body: { ...base, startsAt: "2031-04-10T09:00:00Z" } });
  assert.equal(next.status, 201);
});

test("moves follow the status rules and roles", async () => {
  const practitionerId = await makePractitioner();
  const patientId = await makePatient();
  const made = await call("POST", "/appointments", {
    ...DESK,
    body: { practitionerId, patientId, minutes: 45, startsAt: "2031-05-02T10:00:00Z" },
  });
  const id: string = made.body.id;

  assert.equal((await call("POST", `/appointments/${id}/finish`, DOCTOR)).status, 409);
  assert.equal((await call("POST", `/appointments/${id}/arrive`, DOCTOR)).status, 403);
  assert.equal((await call("POST", `/appointments/${id}/arrive`, DESK)).status, 200);
  assert.equal((await call("POST", `/appointments/${id}/finish`, DESK)).status, 403);
  const done = await call("POST", `/appointments/${id}/finish`, DOCTOR);
  assert.equal(done.status, 200);
  assert.equal(done.body.status, "done");
  assert.equal((await call("POST", `/appointments/${id}/cancel`, DESK)).status, 409);

  const future = await call("POST", "/appointments", {
    ...DESK,
    body: { practitionerId, patientId, minutes: 15, startsAt: "2031-05-03T10:00:00Z" },
  });
  assert.equal((await call("POST", `/appointments/${future.body.id}/no-show`, DESK)).status, 409);

  assert.equal((await call("POST", "/appointments/nope/cancel", DESK)).status, 404);
});

test("a patient with appointments cannot be removed; cancelled time is free again", async () => {
  const practitionerId = await makePractitioner();
  const patientId = await makePatient();
  const made = await call("POST", "/appointments", {
    ...DESK,
    body: { practitionerId, patientId, minutes: 30, startsAt: "2031-06-01T09:00:00Z" },
  });
  assert.equal((await call("DELETE", `/patients/${patientId}`, MANAGER)).status, 409);

  assert.equal((await call("POST", `/appointments/${made.body.id}/cancel`, DESK)).status, 200);
  const again = await call("POST", "/appointments", {
    ...DESK,
    body: { practitionerId, patientId, minutes: 30, startsAt: "2031-06-01T09:00:00Z" },
  });
  assert.equal(again.status, 201);
});

test("the day's list filters, sorts and pages", async () => {
  const practitionerId = await makePractitioner();
  const patientId = await makePatient();
  for (const hour of ["11", "09", "10"]) {
    const r = await call("POST", "/appointments", {
      ...DESK,
      body: { practitionerId, patientId, minutes: 30, startsAt: `2031-07-04T${hour}:00:00Z` },
    });
    assert.equal(r.status, 201);
  }
  const list = await call(
    "GET",
    `/appointments?practitionerId=${practitionerId}&startsAt.gte=2031-07-04T00:00:00Z&startsAt.lt=2031-07-05T00:00:00Z&limit=2`,
  );
  assert.equal(list.status, 200);
  assert.equal(list.body.total, 3);
  assert.equal(list.body.items.length, 2);
  assert.equal(list.body.items[0].startsAt, "2031-07-04T09:00:00.000Z");
  assert.equal(list.body.items[1].startsAt, "2031-07-04T10:00:00.000Z");
});
