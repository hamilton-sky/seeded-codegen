import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDatabase } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base = "";

before(async () => {
  const db = await openDatabase();
  server = createServer(createApp(db));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => new Promise<void>((resolve) => server.close(() => resolve())));

interface Caller {
  user?: string;
  role?: string;
}

const MANAGER: Caller = { user: "mara", role: "manager" };
const DESK: Caller = { user: "ines", role: "reception" };
const DOCTOR: Caller = { user: "joao", role: "practitioner" };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function call(method: string, path: string, who: Caller = {}, body?: unknown): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = {};
  if (who.user) headers["x-user-id"] = who.user;
  if (who.role) headers["x-user-role"] = who.role;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(base + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
}

async function makePractitioner(specialty = "physio"): Promise<string> {
  const r = await call("POST", "/practitioners", MANAGER, { fullName: "Dr Rita", specialty, phone: "+351 210 000 001" });
  assert.equal(r.status, 201);
  return r.body.id;
}

async function makePatient(fullName: string): Promise<string> {
  const r = await call("POST", "/patients", {}, { fullName, phone: "+351 910 000 002" });
  assert.equal(r.status, 201);
  return r.body.id;
}

test("practitioners are kept by the manager; patients register openly", async () => {
  const pract = { fullName: "Dr Rita", specialty: "physio", phone: "+351 210 000 001" };
  assert.equal((await call("POST", "/practitioners", {}, pract)).status, 401);
  assert.equal((await call("POST", "/practitioners", DESK, pract)).status, 403);
  const created = await call("POST", "/practitioners", MANAGER, pract);
  assert.equal(created.status, 201);
  assert.equal((await call("GET", `/practitioners/${created.body.id}`)).status, 200);
  assert.equal((await call("GET", "/practitioners/nope")).status, 404);
  assert.equal((await call("POST", "/practitioners", MANAGER, { ...pract, specialty: "surgery" })).status, 400);

  const patient = await call("POST", "/patients", {}, { fullName: "Ada", phone: "+351 9", email: "not-an-email" });
  assert.equal(patient.status, 400);
  assert.equal((await call("POST", "/patients", {}, { fullName: "Ada", phone: "+351 9" })).status, 201);
});

test("appointments: time zones, the past, overlaps and moves", async () => {
  const p = await makePractitioner();
  const p2 = await makePractitioner("dental");
  const a = await makePatient("Ada");
  const b = await makePatient("Bruno");

  // zone-less and past times are refused; so is a length that is not 15, 30, 45 or 60
  const base0 = { practitionerId: p, patientId: a, minutes: 30 };
  assert.equal((await call("POST", "/appointments", DESK, { ...base0, startsAt: "2031-04-10T09:30:00" })).status, 400);
  assert.equal((await call("POST", "/appointments", DESK, { ...base0, startsAt: "2020-01-01T09:00:00Z" })).status, 400);
  assert.equal((await call("POST", "/appointments", DESK, { ...base0, startsAt: "2031-04-10T09:00:00Z", minutes: 20 })).status, 400);
  assert.equal((await call("POST", "/appointments", {}, { ...base0, startsAt: "2031-04-10T09:00:00Z" })).status, 401);
  assert.equal((await call("POST", "/appointments", DOCTOR, { ...base0, startsAt: "2031-04-10T09:00:00Z" })).status, 403);

  // a time with an offset is answered in UTC; the end follows from the length
  const first = await call("POST", "/appointments", DESK, { ...base0, startsAt: "2031-04-10T10:30:00+01:00", reason: "Back pain" });
  assert.equal(first.status, 201);
  assert.equal(first.body.startsAt, "2031-04-10T09:30:00.000Z");
  assert.equal(first.body.endsAt, "2031-04-10T10:00:00.000Z");
  assert.equal(first.body.status, "booked");
  assert.equal(first.body.bookedBy, "ines");

  // no double booking: same practitioner, same patient with another practitioner
  const clash = { practitionerId: p, patientId: b, startsAt: "2031-04-10T09:45:00Z", minutes: 30 };
  assert.equal((await call("POST", "/appointments", DESK, clash)).status, 409);
  const samePatient = { practitionerId: p2, patientId: a, startsAt: "2031-04-10T09:45:00Z", minutes: 30 };
  assert.equal((await call("POST", "/appointments", DESK, samePatient)).status, 409);
  // one may start the minute the last one ends
  const touching = await call("POST", "/appointments", DESK, { practitionerId: p, patientId: b, startsAt: "2031-04-10T10:00:00Z", minutes: 30 });
  assert.equal(touching.status, 201);

  // a cancelled appointment frees its time
  assert.equal((await call("POST", `/appointments/${first.body.id}/cancel`, DESK)).status, 200);
  assert.equal((await call("POST", "/appointments", DESK, samePatient)).status, 201);

  // moves: only the right role, only from the right status
  const id = touching.body.id;
  assert.equal((await call("POST", `/appointments/${id}/finish`, DESK)).status, 403);
  assert.equal((await call("POST", `/appointments/${id}/finish`, DOCTOR)).status, 409);
  assert.equal((await call("POST", `/appointments/${id}/no-show`, DESK)).status, 409);
  assert.equal((await call("POST", `/appointments/${id}/arrive`, DESK)).body.status, "arrived");
  assert.equal((await call("POST", `/appointments/${id}/finish`, DOCTOR)).body.status, "done");
  assert.equal((await call("POST", `/appointments/${id}/cancel`, DESK)).status, 409);
  assert.equal((await call("POST", `/appointments/${id}/fly`, DESK)).status, 404);

  // a done appointment cannot be changed; a booked one can be moved
  assert.equal((await call("PATCH", `/appointments/${id}`, DESK, { minutes: 45 })).status, 409);
  // lists: sorted by start, filtered, paged, with a zone demanded on the range
  const list = await call("GET", `/appointments?practitionerId=${p}&limit=1`);
  assert.equal(list.status, 200);
  assert.equal(list.body.total, 2);
  assert.equal(list.body.items.length, 1);
  assert.equal(list.body.items[0].id, first.body.id);
  const ranged = await call("GET", `/appointments?startsAt.gte=2031-04-10T09:00:00Z&startsAt.lt=2031-04-10T09:40:00Z`);
  assert.equal(ranged.body.total, 1);
  assert.equal((await call("GET", "/appointments?startsAt.gte=2031-04-10T09:00:00")).status, 400);
  assert.equal((await call("GET", "/appointments?status=nope")).status, 400);

  // a practitioner with appointments cannot be removed
  assert.equal((await call("DELETE", `/practitioners/${p}`, MANAGER)).status, 409);
});

test("no-show only after the start, and unknown routes are JSON", async () => {
  const p = await makePractitioner();
  const a = await makePatient("Carla");
  const future = await call("POST", "/appointments", DESK, { practitionerId: p, patientId: a, startsAt: "2031-05-01T09:00:00Z", minutes: 15 });
  assert.equal(future.status, 201);
  assert.equal((await call("POST", `/appointments/${future.body.id}/no-show`, DESK)).status, 409);
  const missing = await call("GET", "/nothing-here");
  assert.equal(missing.status, 404);
  assert.equal(typeof missing.body.error, "string");
  const root = await fetch(base + "/", { redirect: "manual" });
  assert.equal(root.status, 302);
  assert.equal(root.headers.get("location"), "/ui/");
});
