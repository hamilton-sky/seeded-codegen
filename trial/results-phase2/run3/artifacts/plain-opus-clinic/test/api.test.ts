import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base = "";
let closeDb: () => Promise<void>;

const MANAGER = { "x-user-id": "maria", "x-user-role": "manager" };
const RECEPTION = { "x-user-id": "rita", "x-user-role": "reception" };
const PRACTITIONER = { "x-user-id": "pedro", "x-user-role": "practitioner" };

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
  const opened = await openDb();
  closeDb = opened.close;
  server = createApp(opened.db).listen(0);
  await new Promise<void>((r) => server.once("listening", () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  await closeDb();
});

describe("clinic api", () => {
  let practitionerId = "";
  let otherPractitionerId = "";
  let patientId = "";
  let otherPatientId = "";

  it("only the manager adds practitioners", async () => {
    const body = { fullName: "Ana Sousa", specialty: "physio", phone: "+351 912 345 678" };
    assert.equal((await call("POST", "/practitioners", body)).status, 401);
    assert.equal((await call("POST", "/practitioners", body, RECEPTION)).status, 403);
    const bad = await call("POST", "/practitioners", { ...body, specialty: "surgery" }, MANAGER);
    assert.equal(bad.status, 400);
    assert.ok(bad.body.error);
    const ok = await call("POST", "/practitioners", body, MANAGER);
    assert.equal(ok.status, 201);
    practitionerId = ok.body.id;
    const other = await call(
      "POST",
      "/practitioners",
      { fullName: "Rui Lopes", specialty: "dental", phone: "213000000" },
      MANAGER,
    );
    otherPractitionerId = other.body.id;
  });

  it("anyone adds a patient", async () => {
    const res = await call("POST", "/patients", { fullName: "João Silva", phone: "912000000" });
    assert.equal(res.status, 201);
    assert.equal(res.body.email, null);
    patientId = res.body.id;
    const other = await call("POST", "/patients", {
      fullName: "Inês Costa",
      phone: "913000000",
      email: "ines@example.com",
    });
    otherPatientId = other.body.id;
    const long = await call("POST", "/patients", { fullName: "X", phone: "912", notes: "a".repeat(2001) });
    assert.equal(long.status, 400);
    assert.equal((await call("PATCH", `/patients/${patientId}`, { phone: "914" }, PRACTITIONER)).status, 403);
    assert.equal((await call("GET", "/patients/nope")).status, 404);
  });

  it("books, refuses double bookings and answers in UTC", async () => {
    const res = await call(
      "POST",
      "/appointments",
      {
        practitionerId,
        patientId,
        startsAt: "2031-04-10T10:30:00+01:00",
        minutes: 30,
        status: "done",
        bookedBy: "someone",
      },
      RECEPTION,
    );
    assert.equal(res.status, 201);
    assert.equal(res.body.startsAt, "2031-04-10T09:30:00Z");
    assert.equal(res.body.endsAt, "2031-04-10T10:00:00Z");
    assert.equal(res.body.status, "booked");
    assert.equal(res.body.bookedBy, "rita");

    const noZone = await call(
      "POST",
      "/appointments",
      { practitionerId, patientId, startsAt: "2031-04-10T12:00:00", minutes: 30 },
      RECEPTION,
    );
    assert.equal(noZone.status, 400);
    const past = await call(
      "POST",
      "/appointments",
      { practitionerId, patientId, startsAt: "2020-04-10T12:00:00Z", minutes: 30 },
      RECEPTION,
    );
    assert.equal(past.status, 400);
    const badLength = await call(
      "POST",
      "/appointments",
      { practitionerId, patientId, startsAt: "2031-04-10T12:00:00Z", minutes: 20 },
      RECEPTION,
    );
    assert.equal(badLength.status, 400);

    // Patient double-booked with another practitioner.
    const clash = await call(
      "POST",
      "/appointments",
      { practitionerId: otherPractitionerId, patientId, startsAt: "2031-04-10T09:45:00Z", minutes: 15 },
      RECEPTION,
    );
    assert.equal(clash.status, 409);
    // Back to back is fine.
    const next = await call(
      "POST",
      "/appointments",
      { practitionerId, patientId: otherPatientId, startsAt: "2031-04-10T10:00:00Z", minutes: 60 },
      MANAGER,
    );
    assert.equal(next.status, 201);

    // Cancelling frees the time.
    const cancel = await call("POST", `/appointments/${res.body.id}/cancel`, undefined, RECEPTION);
    assert.equal(cancel.status, 200);
    assert.equal(cancel.body.status, "cancelled");
    const again = await call(
      "POST",
      "/appointments",
      { practitionerId: otherPractitionerId, patientId, startsAt: "2031-04-10T09:45:00Z", minutes: 15 },
      RECEPTION,
    );
    assert.equal(again.status, 201);
    assert.equal((await call("POST", `/appointments/${res.body.id}/arrive`, undefined, RECEPTION)).status, 409);

    // Moves follow the rules.
    assert.equal((await call("POST", `/appointments/${next.body.id}/no-show`, undefined, RECEPTION)).status, 409);
    assert.equal((await call("POST", `/appointments/${next.body.id}/finish`, undefined, PRACTITIONER)).status, 409);
    assert.equal((await call("POST", `/appointments/${next.body.id}/arrive`, undefined, PRACTITIONER)).status, 403);
    assert.equal((await call("POST", `/appointments/${next.body.id}/arrive`, undefined, RECEPTION)).status, 200);
    assert.equal((await call("POST", `/appointments/${next.body.id}/finish`, undefined, RECEPTION)).status, 403);
    const done = await call("POST", `/appointments/${next.body.id}/finish`, undefined, PRACTITIONER);
    assert.equal(done.body.status, "done");
    assert.equal((await call("PATCH", `/appointments/${next.body.id}`, { minutes: 15 }, RECEPTION)).status, 409);
  });

  it("changes time with the no-double-booking rule", async () => {
    const a = await call(
      "POST",
      "/appointments",
      { practitionerId, patientId, startsAt: "2031-05-01T09:00:00Z", minutes: 30 },
      RECEPTION,
    );
    await call(
      "POST",
      "/appointments",
      { practitionerId, patientId: otherPatientId, startsAt: "2031-05-01T09:30:00Z", minutes: 30 },
      RECEPTION,
    );
    assert.equal((await call("PATCH", `/appointments/${a.body.id}`, { minutes: 45 }, RECEPTION)).status, 409);
    const moved = await call(
      "PATCH",
      `/appointments/${a.body.id}`,
      { startsAt: "2031-05-01T11:00:00+01:00", minutes: 60 },
      RECEPTION,
    );
    assert.equal(moved.status, 200);
    assert.equal(moved.body.startsAt, "2031-05-01T10:00:00Z");
    assert.equal(moved.body.endsAt, "2031-05-01T11:00:00Z");
  });

  it("lists, filters and pages appointments", async () => {
    const all = await call("GET", "/appointments");
    assert.equal(all.status, 200);
    assert.equal(all.body.total, all.body.items.length);
    const starts = all.body.items.map((i: { startsAt: string }) => i.startsAt);
    assert.deepEqual(starts, [...starts].sort());
    const page = await call("GET", "/appointments?limit=2&offset=1");
    assert.equal(page.body.items.length, 2);
    assert.equal(page.body.total, all.body.total);
    const may = await call(
      "GET",
      `/appointments?practitionerId=${practitionerId}&startsAt.gte=2031-05-01T00:00:00Z&startsAt.lt=2031-05-02T00:00:00Z&status=booked`,
    );
    assert.equal(may.body.total, 2);
  });

  it("never removes someone with appointments", async () => {
    assert.equal((await call("DELETE", `/practitioners/${practitionerId}`, undefined, MANAGER)).status, 409);
    assert.equal((await call("DELETE", `/patients/${patientId}`, undefined, RECEPTION)).status, 403);
    assert.equal((await call("DELETE", `/patients/${patientId}`, undefined, MANAGER)).status, 409);
    const p = await call("POST", "/patients", { fullName: "Temp", phone: "910000000" });
    assert.equal((await call("DELETE", `/patients/${p.body.id}`, undefined, MANAGER)).status, 204);
    assert.equal((await call("GET", `/patients/${p.body.id}`)).status, 404);
  });
});
