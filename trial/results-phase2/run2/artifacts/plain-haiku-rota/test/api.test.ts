import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

async function start() {
  const { db } = await openDb();
  const server: Server = createApp(db).listen(0);
  await once(server, "listening");
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, who?: { id: string; coord?: boolean }, body?: unknown) => {
    const headers: Record<string, string> = {};
    if (who) headers["x-user-id"] = who.id;
    if (who?.coord) headers["x-user-role"] = "coordinator";
    if (body !== undefined) headers["content-type"] = "application/json";
    const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  };
  return { call, close: () => new Promise((done) => server.close(done)) };
}

const later = (hours: number) => new Date(Date.now() + hours * 3600_000).toISOString();

test("unsigned callers get 401 and volunteers cannot add others", async () => {
  const t = await start();
  try {
    const anon = await t.call("POST", "/volunteers", undefined, { fullName: "Ada Park", phone: "123", userName: "ada" });
    assert.equal(anon.status, 401);
    const other = await t.call("POST", "/volunteers", { id: "bob" }, { fullName: "Ada Park", phone: "123", userName: "ada" });
    assert.equal(other.status, 403);
    const self = await t.call("POST", "/volunteers", { id: "ada" }, { fullName: "Ada Park", phone: "123", userName: "ada" });
    assert.equal(self.status, 201);
    const dup = await t.call("POST", "/volunteers", { id: "ada", coord: true }, { fullName: "Ada Two", phone: "1", userName: "ada" });
    assert.equal(dup.status, 409);
  } finally {
    await t.close();
  }
});

test("shift validation: zone, length, past start, cap range", async () => {
  const t = await start();
  try {
    const c = { id: "coord", coord: true };
    const base = { title: "Sorting", startsAt: later(24), endsAt: later(26), cap: 3 };
    const noZone = await t.call("POST", "/shifts", c, { ...base, startsAt: "2031-05-03T09:00:00" });
    assert.equal(noZone.status, 400);
    const long = await t.call("POST", "/shifts", c, { ...base, endsAt: later(40) });
    assert.equal(long.status, 400);
    const past = await t.call("POST", "/shifts", c, { ...base, startsAt: later(-1), endsAt: later(1) });
    assert.equal(past.status, 400);
    const cap = await t.call("POST", "/shifts", c, { ...base, cap: 51 });
    assert.equal(cap.status, 400);
    const ok = await t.call("POST", "/shifts", c, { ...base, status: "cancelled" });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.status, "open");
    assert.equal(ok.body.spotsLeft, 3);
  } finally {
    await t.close();
  }
});

test("sign-ups: overlap, full, duplicate, cancel frees the spot", async () => {
  const t = await start();
  try {
    const c = { id: "coord", coord: true };
    const v = await t.call("POST", "/volunteers", c, { fullName: "Ada Park", phone: "123", userName: "ada" });
    const s1 = await t.call("POST", "/shifts", c, { title: "Morning", startsAt: later(24), endsAt: later(26), cap: 1 });
    const s2 = await t.call("POST", "/shifts", c, { title: "Clash", startsAt: later(25), endsAt: later(27), cap: 5 });
    const s3 = await t.call("POST", "/shifts", c, { title: "After", startsAt: later(26), endsAt: later(28), cap: 5 });

    const first = await t.call("POST", "/signups", { id: "ada" }, { shiftId: s1.body.id, volunteerId: v.body.id });
    assert.equal(first.status, 201);
    assert.equal(first.body.signedUpBy, "ada");

    const dupe = await t.call("POST", "/signups", c, { shiftId: s1.body.id, volunteerId: v.body.id });
    assert.equal(dupe.status, 409);
    const clash = await t.call("POST", "/signups", c, { shiftId: s2.body.id, volunteerId: v.body.id });
    assert.equal(clash.status, 409);
    const touching = await t.call("POST", "/signups", c, { shiftId: s3.body.id, volunteerId: v.body.id });
    assert.equal(touching.status, 201);

    const full = await t.call("GET", `/shifts/${s1.body.id}`);
    assert.equal(full.body.spotsLeft, 0);

    const cancel = await t.call("POST", `/signups/${first.body.id}/cancel`, { id: "ada" });
    assert.equal(cancel.body.status, "cancelled");
    const again = await t.call("POST", "/signups", { id: "ada" }, { shiftId: s1.body.id, volunteerId: v.body.id });
    assert.equal(again.status, 201);

    const volunteer = await t.call("GET", `/volunteers/${v.body.id}`);
    assert.equal(volunteer.body.shiftCount, 2);
  } finally {
    await t.close();
  }
});

test("shift with sign-ups cannot be removed; cancel cancels sign-ups", async () => {
  const t = await start();
  try {
    const c = { id: "coord", coord: true };
    const v = await t.call("POST", "/volunteers", c, { fullName: "Ada Park", phone: "123", userName: "ada" });
    const s = await t.call("POST", "/shifts", c, { title: "Van run", startsAt: later(24), endsAt: later(25), cap: 2 });
    await t.call("POST", "/signups", c, { shiftId: s.body.id, volunteerId: v.body.id });
    const del = await t.call("DELETE", `/shifts/${s.body.id}`, c);
    assert.equal(del.status, 409);
    const cancel = await t.call("POST", `/shifts/${s.body.id}/cancel`, c);
    assert.equal(cancel.body.status, "cancelled");
    const list = await t.call("GET", `/shifts/${s.body.id}/signups`);
    assert.equal(list.body[0].status, "cancelled");
    const edit = await t.call("PATCH", `/shifts/${s.body.id}`, c, { title: "Renamed" });
    assert.equal(edit.status, 409);
    const missing = await t.call("GET", "/shifts/nope");
    assert.equal(missing.status, 404);
  } finally {
    await t.close();
  }
});

test("filters: status, time range and spots left, in time order", async () => {
  const t = await start();
  try {
    const c = { id: "coord", coord: true };
    await t.call("POST", "/shifts", c, { title: "Later one", startsAt: later(50), endsAt: later(51), cap: 2 });
    await t.call("POST", "/shifts", c, { title: "Sooner one", startsAt: later(30), endsAt: later(31), cap: 2 });
    const all = await t.call("GET", "/shifts?status=open");
    assert.equal(all.body.length, 2);
    assert.equal(all.body[0].title, "Sooner one");
    const range = await t.call("GET", `/shifts?startsAt.gte=${encodeURIComponent(later(40))}&startsAt.lt=${encodeURIComponent(later(60))}`);
    assert.equal(range.body.length, 1);
    const spots = await t.call("GET", "/shifts?spotsLeft.gte=3");
    assert.equal(spots.body.length, 0);
    const bad = await t.call("GET", "/shifts?status=nope");
    assert.equal(bad.status, 400);
  } finally {
    await t.close();
  }
});
