import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDb } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base = "";

const manager = { "x-user-id": "maria", "x-user-role": "manager" };
const reception = { "x-user-id": "rita", "x-user-role": "reception" };
const practitioner = { "x-user-id": "joao", "x-user-role": "practitioner" };

async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
}

before(async () => {
  const { db } = await openDb();
  server = createApp(db).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

describe("clinic API", () => {
  let doctorId = "";
  let otherDoctorId = "";
  let patientId = "";

  it("lets only the manager add practitioners", async () => {
    const body = { fullName: "Ana Costa", specialty: "physio", phone: "+351 911 000 000" };
    assert.equal((await call("POST", "/practitioners", body)).status, 401);
    assert.equal((await call("POST", "/practitioners", body, reception)).status, 403);
    const bad = await call("POST", "/practitioners", { ...body, specialty: "surgery" }, manager);
    assert.equal(bad.status, 400);
    assert.equal(typeof bad.body.error, "string");
    const ok = await call("POST", "/practitioners", body, manager);
    assert.equal(ok.status, 201);
    doctorId = ok.body.id;
    const other = await call("POST", "/practitioners", { ...body, fullName: "Rui Dias", specialty: "dental" }, manager);
    otherDoctorId = other.body.id;
    assert.equal((await call("GET", "/practitioners/nope")).status, 404);
  });

  it("lets anyone register a patient", async () => {
    const res = await call("POST", "/patients", { fullName: "Pedro Alves", phone: "912345678" });
    assert.equal(res.status, 201);
    assert.equal(res.body.email, null);
    patientId = res.body.id;
    assert.equal((await call("PATCH", `/patients/${patientId}`, { phone: "1" })).status, 401);
    assert.equal((await call("PATCH", `/patients/${patientId}`, { phone: "1" }, practitioner)).status, 403);
    assert.equal((await call("PATCH", `/patients/${patientId}`, { phone: "1" }, reception)).status, 200);
    assert.equal((await call("POST", "/patients", { fullName: "X", phone: "1", notes: "a".repeat(2001) })).status, 400);
  });

  it("books, refuses double booking and converts to UTC", async () => {
    const res = await call(
      "POST",
      "/appointments",
      { practitionerId: doctorId, patientId, startsAt: "2031-04-10T10:30:00+01:00", minutes: 30, status: "done", bookedBy: "x" },
      reception,
    );
    assert.equal(res.status, 201);
    assert.equal(res.body.startsAt, "2031-04-10T09:30:00Z");
    assert.equal(res.body.endsAt, "2031-04-10T10:00:00Z");
    assert.equal(res.body.status, "booked");
    assert.equal(res.body.bookedBy, "rita");

    const clash = await call(
      "POST",
      "/appointments",
      { practitionerId: otherDoctorId, patientId, startsAt: "2031-04-10T09:45:00Z", minutes: 15 },
      reception,
    );
    assert.equal(clash.status, 409);

    const adjacent = await call(
      "POST",
      "/appointments",
      { practitionerId: doctorId, patientId, startsAt: "2031-04-10T10:00:00Z", minutes: 15 },
      reception,
    );
    assert.equal(adjacent.status, 201);

    const noZone = await call(
      "POST",
      "/appointments",
      { practitionerId: doctorId, patientId, startsAt: "2031-04-10T12:00:00", minutes: 15 },
      reception,
    );
    assert.equal(noZone.status, 400);
    const badLength = await call(
      "POST",
      "/appointments",
      { practitionerId: doctorId, patientId, startsAt: "2031-04-10T12:00:00Z", minutes: 20 },
      reception,
    );
    assert.equal(badLength.status, 400);
    const past = await call(
      "POST",
      "/appointments",
      { practitionerId: doctorId, patientId, startsAt: "2001-04-10T12:00:00Z", minutes: 15 },
      reception,
    );
    assert.equal(past.status, 400);

    const cancelled = await call("POST", `/appointments/${res.body.id}/cancel`, undefined, reception);
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.status, "cancelled");
    assert.equal((await call("POST", `/appointments/${res.body.id}/arrive`, undefined, reception)).status, 409);
    const rebooked = await call(
      "POST",
      "/appointments",
      { practitionerId: otherDoctorId, patientId, startsAt: "2031-04-10T09:45:00Z", minutes: 15 },
      reception,
    );
    assert.equal(rebooked.status, 201);
  });

  it("moves through arrive and finish, and refuses an early no-show", async () => {
    const res = await call(
      "POST",
      "/appointments",
      { practitionerId: doctorId, patientId, startsAt: "2031-05-01T09:00:00Z", minutes: 60 },
      manager,
    );
    const id = res.body.id;
    assert.equal((await call("POST", `/appointments/${id}/no-show`, undefined, reception)).status, 409);
    assert.equal((await call("POST", `/appointments/${id}/finish`, undefined, practitioner)).status, 409);
    assert.equal((await call("POST", `/appointments/${id}/arrive`, undefined, reception)).status, 200);
    assert.equal((await call("POST", `/appointments/${id}/finish`, undefined, reception)).status, 403);
    const done = await call("POST", `/appointments/${id}/finish`, undefined, practitioner);
    assert.equal(done.body.status, "done");
    assert.equal((await call("PATCH", `/appointments/${id}`, { minutes: 15 }, reception)).status, 409);
    assert.equal((await call("POST", "/appointments/nope/arrive", undefined, reception)).status, 404);
  });

  it("filters, sorts and pages", async () => {
    const all = await call("GET", "/appointments");
    assert.equal(all.status, 200);
    const starts = all.body.items.map((a: { startsAt: string }) => a.startsAt);
    assert.deepEqual(starts, [...starts].sort());
    const page = await call("GET", "/appointments?limit=1&offset=1");
    assert.equal(page.body.items.length, 1);
    assert.equal(page.body.total, all.body.total);
    const ranged = await call(
      "GET",
      `/appointments?practitionerId=${doctorId}&startsAt.gte=2031-04-10T10:00:00Z&startsAt.lt=2031-04-11T00:00:00Z`,
    );
    assert.equal(ranged.body.total, 1);
    assert.equal((await call("GET", "/appointments?status=done")).body.total, 1);
  });

  it("refuses removing people with appointments", async () => {
    assert.equal((await call("DELETE", `/practitioners/${doctorId}`, undefined, manager)).status, 409);
    assert.equal((await call("DELETE", `/patients/${patientId}`, undefined, reception)).status, 403);
    assert.equal((await call("DELETE", `/patients/${patientId}`, undefined, manager)).status, 409);
    const fresh = await call("POST", "/patients", { fullName: "Temp", phone: "1" });
    const del = await fetch(`${base}/patients/${fresh.body.id}`, { method: "DELETE", headers: manager });
    assert.equal(del.status, 204);
    assert.equal(await del.text(), "");
  });

  it("answers unknown routes with JSON and redirects / to /ui/", async () => {
    const res = await call("GET", "/nothing-here");
    assert.equal(res.status, 404);
    assert.ok(res.body.error);
    const root = await fetch(base + "/", { redirect: "manual" });
    assert.equal(root.status, 302);
    assert.equal(root.headers.get("location"), "/ui/");
  });

  it("serves the built UI for client routes", { skip: !existsSync("dist/web/index.html") && "UI not built" }, async () => {
    for (const path of ["/ui/", "/ui/appointments", "/ui/patients/new", "/ui/practitioners/abc/edit"]) {
      const res = await fetch(base + path);
      assert.equal(res.status, 200, path);
      assert.match(await res.text(), /<div id="root">/);
    }
    assert.equal((await fetch(base + "/ui/missing.js")).status, 404);
  });
});
