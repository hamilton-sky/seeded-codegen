import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDb } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base = "";

const coord = { "x-user-id": "boss", "x-user-role": "coordinator" };

async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = coord) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });
  const text = await res.text();
  const json = (res.headers.get("content-type") ?? "").includes("json");
  return { status: res.status, body: text && json ? JSON.parse(text) : null, headers: res.headers };
}

const future = (hours: number) => {
  const d = new Date(Date.UTC(2031, 4, 3, 9, 0, 0));
  return new Date(d.getTime() + hours * 3600_000).toISOString().replace(".000Z", "Z");
};

before(async () => {
  const db = await openDb();
  server = createApp(db).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => new Promise<void>((r) => server.close(() => r())));

describe("rota API", () => {
  it("redirects / to /ui/", async () => {
    const res = await call("GET", "/");
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("location"), "/ui/");
  });

  it("serves the UI for client routes and JSON errors elsewhere", async () => {
    const page = await fetch(base + "/ui/shifts/new");
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<div id="root">/);
    const missing = await call("GET", "/nope");
    assert.equal(missing.status, 404);
    assert.equal(typeof missing.body.error, "string");
    const bad = await fetch(base + "/shifts", { method: "POST", headers: { ...coord, "content-type": "application/json" }, body: "{" });
    assert.equal(bad.status, 400);
    assert.equal(typeof (await bad.json()).error, "string");
    const shift = { title: "Van run", startsAt: future(0), endsAt: future(2) };
    assert.equal((await call("POST", "/shifts", { ...shift, cap: "2" })).status, 400);
    assert.equal((await call("POST", "/shifts", shift)).status, 400);
    assert.equal((await call("POST", "/shifts", { ...shift, cap: 51 })).status, 400);
    assert.equal((await call("POST", "/shifts", { ...shift, cap: 2 }, {})).status, 401);
    assert.equal((await call("POST", "/shifts", { ...shift, cap: 2 }, { "x-user-id": "z" })).status, 403);
    const email = await call("POST", "/volunteers", { fullName: "Dee", phone: "555 0100", email: "bad", userName: "dee" });
    assert.equal(email.status, 400);
    assert.match(email.body.error, /email/i);
  });

  it("checks who may add volunteers", async () => {
    const body = { fullName: "Ada Park", phone: "+44 7700 900123", userName: "ada" };
    assert.equal((await call("POST", "/volunteers", body, {})).status, 401);
    assert.equal((await call("POST", "/volunteers", body, { "x-user-id": "bob" })).status, 403);
    const ok = await call("POST", "/volunteers", body, { "x-user-id": "ada" });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.shiftCount, 0);
    assert.equal(ok.body.email, null);
    assert.equal((await call("POST", "/volunteers", body)).status, 409);
    assert.equal((await call("POST", "/volunteers", { ...body, fullName: "A", userName: "x" })).status, 400);
    assert.equal((await call("PATCH", `/volunteers/${ok.body.id}`, { phone: "555 0100" }, { "x-user-id": "ada" })).status, 403);
    assert.equal((await call("GET", "/volunteers/nope")).status, 404);
  });

  it("runs the shift and sign-up rules", async () => {
    const shift = await call("POST", "/shifts", {
      title: "Saturday distribution",
      startsAt: "2031-05-03T10:00:00+01:00",
      endsAt: future(4),
      cap: 1,
      status: "cancelled",
    });
    assert.equal(shift.status, 201);
    assert.equal(shift.body.startsAt, "2031-05-03T09:00:00Z");
    assert.equal(shift.body.status, "open");
    assert.equal(shift.body.spotsLeft, 1);

    assert.equal((await call("POST", "/shifts", { title: "x", startsAt: future(0), endsAt: future(1), cap: 1 })).status, 400);
    assert.equal((await call("POST", "/shifts", { title: "Sort", startsAt: "2031-05-03T09:00:00", endsAt: future(1), cap: 1 })).status, 400);
    assert.equal((await call("POST", "/shifts", { title: "Sort", startsAt: future(0), endsAt: future(13), cap: 1 })).status, 400);
    assert.equal((await call("POST", "/shifts", { title: "Sort", startsAt: "2020-01-01T09:00:00Z", endsAt: "2020-01-01T10:00:00Z", cap: 1 })).status, 400);

    const vol = await call("POST", "/volunteers", { fullName: "Ben Okafor", phone: "555-0100", userName: "ben" });
    const other = await call("POST", "/volunteers", { fullName: "Cy Lee", phone: "555-0101", userName: "cy" });
    const s = await call("POST", "/signups", { shiftId: shift.body.id, volunteerId: vol.body.id }, { "x-user-id": "ben" });
    assert.equal(s.status, 201);
    assert.equal(s.body.signedUpBy, "ben");
    assert.equal(s.body.status, "confirmed");
    assert.equal((await call("POST", "/signups", { shiftId: shift.body.id, volunteerId: other.body.id })).status, 409);
    assert.equal((await call("POST", "/signups", { shiftId: "nope", volunteerId: other.body.id })).status, 400);

    const overlapping = await call("POST", "/shifts", { title: "Van run", startsAt: future(3), endsAt: future(5), cap: 5 });
    const adjacent = await call("POST", "/shifts", { title: "Sorting", startsAt: future(4), endsAt: future(6), cap: 5 });
    assert.equal((await call("POST", "/signups", { shiftId: overlapping.body.id, volunteerId: vol.body.id })).status, 409);
    assert.equal((await call("POST", "/signups", { shiftId: adjacent.body.id, volunteerId: vol.body.id })).status, 201);

    assert.equal((await call("PATCH", `/shifts/${shift.body.id}`, { endsAt: future(5) })).status, 409);
    assert.equal((await call("PATCH", `/shifts/${shift.body.id}`, { cap: 3, title: "Sat dist" })).status, 200);
    assert.equal((await call("DELETE", `/shifts/${shift.body.id}`)).status, 409);

    const v = await call("GET", `/volunteers/${vol.body.id}`);
    assert.equal(v.body.shiftCount, 2);

    const list = await call("GET", "/shifts?spotsLeft.gte=3&startsAt.gte=2031-05-03T09:00:00Z");
    assert.deepEqual(
      list.body.map((x: { title: string }) => x.title),
      ["Van run", "Sorting"],
    );

    assert.equal((await call("POST", `/signups/${s.body.id}/cancel`, undefined, { "x-user-id": "cy" })).status, 403);
    const cancelled = await call("POST", `/signups/${s.body.id}/cancel`, undefined, { "x-user-id": "ben" });
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.status, "cancelled");
    assert.equal((await call("GET", `/shifts/${shift.body.id}`)).body.filled, 0);

    await call("POST", "/signups", { shiftId: shift.body.id, volunteerId: vol.body.id });
    const c = await call("POST", `/shifts/${shift.body.id}/cancel`);
    assert.equal(c.body.status, "cancelled");
    const rows = await call("GET", `/shifts/${shift.body.id}/signups`);
    assert.ok(rows.body.every((r: { status: string }) => r.status === "cancelled"));
    assert.equal((await call("POST", "/signups", { shiftId: shift.body.id, volunteerId: other.body.id })).status, 409);
    assert.equal((await call("GET", "/shifts/nope/signups")).status, 404);

    assert.equal((await call("DELETE", `/volunteers/${vol.body.id}`)).status, 204);
    assert.equal((await call("GET", `/signups?volunteerId=${vol.body.id}`)).body.length, 0);
  });
});
