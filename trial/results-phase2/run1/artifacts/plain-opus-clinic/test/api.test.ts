import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDb } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base = "";

const manager = { "x-user-id": "maria", "x-user-role": "manager" };
const reception = { "x-user-id": "rita", "x-user-role": "reception" };
const doctor = { "x-user-id": "joao", "x-user-role": "practitioner" };

async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { ...headers, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined, headers: res.headers };
}

before(async () => {
  const db = await openDb();
  server = createApp(db).listen(0);
  await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.closeAllConnections();
  server.close();
});

const future = (days: number, time: string) => {
  const d = new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  return `${d}T${time}`;
};

test("redirects / to /ui/ and answers unknown routes with JSON", async () => {
  const root = await call("GET", "/");
  assert.equal(root.status, 302);
  assert.equal(root.headers.get("location"), "/ui/");
  const missing = await call("GET", "/nope");
  assert.equal(missing.status, 404);
  assert.ok(missing.body.error);
});

test("practitioners: only the manager changes them", async () => {
  const body = { fullName: "Ana Costa", specialty: "physio", phone: "+351 912 000 111" };
  assert.equal((await call("POST", "/practitioners", body)).status, 401);
  assert.equal((await call("POST", "/practitioners", body, reception)).status, 403);
  assert.equal((await call("POST", "/practitioners", { ...body, specialty: "surgery" }, manager)).status, 400);
  const created = await call("POST", "/practitioners", body, manager);
  assert.equal(created.status, 201);
  assert.equal(created.body.fullName, "Ana Costa");
  assert.equal((await call("GET", "/practitioners/nope")).status, 404);
  const patched = await call("PATCH", `/practitioners/${created.body.id}`, { phone: "210000000" }, manager);
  assert.equal(patched.status, 200);
  assert.equal(patched.body.phone, "210000000");
  assert.equal((await call("DELETE", `/practitioners/${created.body.id}`, undefined, manager)).status, 204);
});

test("patients: anyone registers, reception edits, manager removes", async () => {
  const created = await call("POST", "/patients", { fullName: "Rui Lopes", phone: "913 222 333" });
  assert.equal(created.status, 201);
  assert.equal(created.body.email, null);
  assert.equal((await call("POST", "/patients", { fullName: "X", phone: "1", notes: "a".repeat(2001) })).status, 400);
  assert.equal((await call("PATCH", `/patients/${created.body.id}`, { email: "rui@example.pt" })).status, 401);
  const patched = await call("PATCH", `/patients/${created.body.id}`, { email: "rui@example.pt" }, reception);
  assert.equal(patched.status, 200);
  assert.equal(patched.body.email, "rui@example.pt");
  assert.equal((await call("DELETE", `/patients/${created.body.id}`, undefined, reception)).status, 403);
  assert.equal((await call("DELETE", `/patients/${created.body.id}`, undefined, manager)).status, 204);
});

test("appointments: booking rules, moves and listing", async () => {
  const pr = (await call("POST", "/practitioners", { fullName: "Dr. Sofia", specialty: "dental", phone: "211111111" }, manager)).body;
  const pr2 = (await call("POST", "/practitioners", { fullName: "Dr. Pedro", specialty: "general", phone: "212222222" }, manager)).body;
  const pa = (await call("POST", "/patients", { fullName: "Inês", phone: "914444444" })).body;
  const pa2 = (await call("POST", "/patients", { fullName: "Tiago", phone: "915555555" })).body;

  const startsAt = future(30, "10:30:00+01:00");
  const slot = { practitionerId: pr.id, patientId: pa.id, startsAt, minutes: 30 };
  assert.equal((await call("POST", "/appointments", slot)).status, 401);
  assert.equal((await call("POST", "/appointments", slot, doctor)).status, 403);
  assert.equal((await call("POST", "/appointments", { ...slot, minutes: 20 }, reception)).status, 400);
  assert.equal((await call("POST", "/appointments", { ...slot, startsAt: future(30, "10:30:00") }, reception)).status, 400);
  assert.equal((await call("POST", "/appointments", { ...slot, startsAt: "2020-01-01T10:00:00Z" }, reception)).status, 400);
  assert.equal((await call("POST", "/appointments", { ...slot, practitionerId: "nope" }, reception)).status, 400);

  const a = await call("POST", "/appointments", { ...slot, status: "done", bookedBy: "someone" }, reception);
  assert.equal(a.status, 201);
  assert.equal(a.body.startsAt, future(30, "09:30:00Z"));
  assert.equal(a.body.endsAt, future(30, "10:00:00Z"));
  assert.equal(a.body.status, "booked");
  assert.equal(a.body.bookedBy, "rita");

  // Overlaps: same practitioner, and same patient with another practitioner.
  const clash = await call("POST", "/appointments", { ...slot, patientId: pa2.id, startsAt: future(30, "09:45:00Z") }, reception);
  assert.equal(clash.status, 409);
  const clash2 = await call("POST", "/appointments", { ...slot, practitionerId: pr2.id, startsAt: future(30, "09:45:00Z") }, reception);
  assert.equal(clash2.status, 409);
  // Back to back is fine.
  const b = await call("POST", "/appointments", { ...slot, startsAt: future(30, "10:00:00Z"), minutes: 15 }, manager);
  assert.equal(b.status, 201);

  // Cancelling frees the time.
  assert.equal((await call("POST", `/appointments/${b.body.id}/cancel`, undefined, reception)).status, 200);
  assert.equal((await call("POST", `/appointments/${b.body.id}/arrive`, undefined, reception)).status, 409);
  const c = await call("POST", "/appointments", { ...slot, patientId: pa2.id, startsAt: future(30, "10:00:00Z") }, reception);
  assert.equal(c.status, 201);

  // Changing time keeps the rule.
  assert.equal((await call("PATCH", `/appointments/${c.body.id}`, { startsAt: future(30, "09:40:00Z") }, reception)).status, 409);
  const moved = await call("PATCH", `/appointments/${c.body.id}`, { minutes: 60 }, reception);
  assert.equal(moved.status, 200);
  assert.equal(moved.body.endsAt, future(30, "11:00:00Z"));

  // No-show only after the start.
  assert.equal((await call("POST", `/appointments/${a.body.id}/no-show`, undefined, reception)).status, 409);
  // Arrive, then finish by a practitioner.
  assert.equal((await call("POST", `/appointments/${a.body.id}/finish`, undefined, doctor)).status, 409);
  assert.equal((await call("POST", `/appointments/${a.body.id}/arrive`, undefined, reception)).status, 200);
  assert.equal((await call("POST", `/appointments/${a.body.id}/finish`, undefined, reception)).status, 403);
  const done = await call("POST", `/appointments/${a.body.id}/finish`, undefined, doctor);
  assert.equal(done.status, 200);
  assert.equal(done.body.status, "done");
  assert.equal((await call("PATCH", `/appointments/${a.body.id}`, { minutes: 15 }, reception)).status, 409);

  const list = await call("GET", `/appointments?practitionerId=${pr.id}&limit=2`);
  assert.equal(list.status, 200);
  assert.equal(list.body.total, 3);
  assert.equal(list.body.items.length, 2);
  assert.ok(list.body.items[0].startsAt <= list.body.items[1].startsAt);
  const ranged = await call("GET", `/appointments?startsAt.gte=${encodeURIComponent(future(30, "10:00:00Z"))}&status=booked`);
  assert.equal(ranged.body.total, 1);
  assert.equal((await call("GET", "/appointments?startsAt.gte=2031-01-01T00:00:00")).status, 400);

  assert.equal((await call("DELETE", `/practitioners/${pr.id}`, undefined, manager)).status, 409);
  assert.equal((await call("DELETE", `/patients/${pa.id}`, undefined, manager)).status, 409);
});
