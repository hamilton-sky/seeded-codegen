import { test } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDatabase } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

test("volunteers, shifts and sign-ups follow the rota rules", async () => {
  const app = createApp(await openDatabase());
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, "127.0.0.1", () => resolve(s));
  });
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  async function call(method: string, path: string, opts: { user?: string; role?: string; body?: unknown } = {}) {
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

  const coord = { user: "coord", role: "coordinator" };
  const day = 24 * 60 * 60 * 1000;
  const start = new Date(Date.now() + 2 * day);
  const iso = (d: Date) => d.toISOString();
  const hours = (h: number) => new Date(start.getTime() + h * 60 * 60 * 1000);

  try {
    // Volunteers
    assert.equal((await call("POST", "/volunteers", { body: { fullName: "Ada Park", phone: "1", userName: "ada" } })).status, 401);
    const ada = await call("POST", "/volunteers", { ...coord, body: { fullName: "Ada Park", phone: "0700", email: "ada@example.org", userName: "ada" } });
    assert.equal(ada.status, 201);
    assert.equal(ada.body.shiftCount, 0);
    assert.equal((await call("POST", "/volunteers", { user: "bob", body: { fullName: "Ada Two", phone: "1", userName: "ada" } })).status, 403);
    const bob = await call("POST", "/volunteers", { user: "bob", body: { fullName: "Bob Lee", phone: "2", userName: "bob" } });
    assert.equal(bob.status, 201);
    assert.equal((await call("POST", "/volunteers", { ...coord, body: { fullName: "Ada Again", phone: "3", userName: "ada" } })).status, 409);
    assert.equal((await call("POST", "/volunteers", { ...coord, body: { fullName: "X", phone: "3", userName: "x" } })).status, 400);

    // Shifts
    const shift1 = await call("POST", "/shifts", { ...coord, body: { title: "Sorting", startsAt: iso(start), endsAt: iso(hours(1)), cap: 1 } });
    assert.equal(shift1.status, 201);
    assert.equal(shift1.body.status, "open");
    assert.equal((await call("POST", "/shifts", { ...coord, body: { title: "Van", startsAt: "2031-05-03T09:00:00", endsAt: "2031-05-03T10:00:00Z", cap: 2 } })).status, 400);
    assert.equal((await call("POST", "/shifts", { ...coord, body: { title: "Old", startsAt: "2001-01-01T09:00:00Z", endsAt: "2001-01-01T10:00:00Z", cap: 2 } })).status, 400);
    assert.equal((await call("POST", "/shifts", { user: "bob", body: { title: "Sorting", startsAt: iso(start), endsAt: iso(hours(1)), cap: 1 } })).status, 403);
    const shift2 = await call("POST", "/shifts", { ...coord, body: { title: "Distribution", startsAt: iso(hours(0.5)), endsAt: iso(hours(2)), cap: 5 } });
    const shift3 = await call("POST", "/shifts", { ...coord, body: { title: "Van run", startsAt: iso(hours(1)), endsAt: iso(hours(2)), cap: 5 } });
    assert.equal(shift2.status, 201);
    assert.equal(shift3.status, 201);

    // Sign-ups
    const s1 = { shiftId: shift1.body.id, volunteerId: ada.body.id };
    const adaOn1 = await call("POST", "/signups", { user: "ada", body: s1 });
    assert.equal(adaOn1.status, 201);
    assert.equal(adaOn1.body.signedUpBy, "ada");
    assert.equal((await call("POST", "/signups", { user: "bob", body: { shiftId: shift1.body.id, volunteerId: bob.body.id } })).status, 409);
    assert.equal((await call("POST", "/signups", { user: "ada", body: s1 })).status, 409);
    assert.equal((await call("POST", "/signups", { user: "ada", body: { shiftId: shift2.body.id, volunteerId: ada.body.id } })).status, 409);
    assert.equal((await call("POST", "/signups", { user: "ada", body: { shiftId: shift3.body.id, volunteerId: ada.body.id } })).status, 201);
    assert.equal((await call("POST", "/signups", { user: "bob", body: { shiftId: shift2.body.id, volunteerId: ada.body.id } })).status, 403);

    // Reads
    const adaNow = await call("GET", `/volunteers/${ada.body.id}`);
    assert.equal(adaNow.body.shiftCount, 2);
    const open = await call("GET", "/shifts?status=open&spotsLeft.gte=4");
    assert.deepEqual(open.body.map((s: { title: string }) => s.title), ["Distribution", "Van run"]);
    assert.equal((await call("GET", "/shifts?startsAt.gte=nope")).status, 400);
    assert.equal((await call("GET", "/shifts/nope")).status, 404);
    assert.equal((await call("GET", "/signups?shiftId=" + shift1.body.id)).body.length, 1);

    // Cancelling a sign-up frees the spot
    assert.equal((await call("POST", `/signups/${adaOn1.body.id}/cancel`, { user: "bob" })).status, 403);
    const cancelled = await call("POST", `/signups/${adaOn1.body.id}/cancel`, { user: "ada" });
    assert.equal(cancelled.body.status, "cancelled");
    assert.equal((await call("POST", "/signups", { user: "ada", body: s1 })).status, 201);

    // Shift changes and removal
    assert.equal((await call("DELETE", `/shifts/${shift1.body.id}`, coord)).status, 409);
    assert.equal((await call("PATCH", `/shifts/${shift1.body.id}`, { ...coord, body: { cap: 0 } })).status, 400);
    assert.equal((await call("PATCH", `/shifts/${shift1.body.id}`, { ...coord, body: { endsAt: iso(hours(3)) } })).status, 409);
    const cancelledShift = await call("POST", `/shifts/${shift1.body.id}/cancel`, coord);
    assert.equal(cancelledShift.body.status, "cancelled");
    assert.equal((await call("PATCH", `/shifts/${shift1.body.id}`, { ...coord, body: { title: "Renamed" } })).status, 409);
    assert.equal((await call("GET", `/shifts/${shift1.body.id}/signups`)).body.every((s: { status: string }) => s.status === "cancelled"), true);

    // Removing a volunteer removes their sign-ups
    assert.equal((await call("DELETE", `/volunteers/${bob.body.id}`, coord)).status, 204);
    assert.equal((await call("GET", `/volunteers/${bob.body.id}`)).status, 404);
  } finally {
    server.close();
  }
});
