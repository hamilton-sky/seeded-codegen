import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDatabase } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base: string;

before(async () => {
  const { db } = await openDatabase();
  server = createApp(db).listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const COORD = { "x-user-id": "coord", "x-user-role": "coordinator" };

async function call(
  method: string,
  path: string,
  headers: Record<string, string>,
  body?: unknown,
): Promise<{ status: number; body: any }> {
  const res = await fetch(base + path, {
    method,
    headers: body === undefined ? headers : { ...headers, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const day = (hour: number, extraHours = 0) => {
  const start = new Date(Date.UTC(2031, 4, 3, hour));
  const end = new Date(start.getTime() + (3 + extraHours) * 3600_000);
  return { startsAt: start.toISOString(), endsAt: end.toISOString() };
};

test("a sign-up takes a spot, counts for the volunteer, and is kept with who made it", async () => {
  const v = await call("POST", "/volunteers", COORD, {
    fullName: "Ada Park",
    phone: "555-0100",
    email: "ada@example.org",
    userName: "ada",
  });
  assert.equal(v.status, 201);
  const s = await call("POST", "/shifts", COORD, { title: "Saturday distribution", ...day(9), cap: 2 });
  assert.equal(s.status, 201);
  assert.equal(s.body.spotsLeft, 2);
  assert.match(s.body.startsAt, /Z$/);

  const su = await call("POST", "/signups", { "x-user-id": "ada" }, { shiftId: s.body.id, volunteerId: v.body.id });
  assert.equal(su.status, 201);
  assert.equal(su.body.signedUpBy, "ada");
  assert.equal(su.body.status, "confirmed");

  const vv = await call("GET", `/volunteers/${v.body.id}`, {});
  assert.equal(vv.body.shiftCount, 1);
  const sh = await call("GET", `/shifts/${s.body.id}`, {});
  assert.equal(sh.body.spotsLeft, 1);
  assert.equal(sh.body.filled, 1);
});

test("answers 401, 403, 400, 404 and 409 as the brief asks", async () => {
  const noUser = await call("POST", "/shifts", {}, { title: "Van driving", ...day(9), cap: 1 });
  assert.equal(noUser.status, 401);
  const notCoord = await call("POST", "/shifts", { "x-user-id": "ada" }, { title: "Van driving", ...day(9), cap: 1 });
  assert.equal(notCoord.status, 403);

  const noZone = await call("POST", "/shifts", COORD, {
    title: "Van driving",
    startsAt: "2031-05-03T09:00:00",
    endsAt: "2031-05-03T12:00:00",
    cap: 1,
  });
  assert.equal(noZone.status, 400);
  assert.equal(typeof noZone.body.error, "string");

  const tooLong = await call("POST", "/shifts", COORD, { title: "Van driving", ...day(1, 10), cap: 1 });
  assert.equal(tooLong.status, 400);

  const missing = await call("GET", "/shifts/nope", {});
  assert.equal(missing.status, 404);
  assert.equal(typeof missing.body.error, "string");

  const dupe = await call("POST", "/volunteers", COORD, { fullName: "Ada Again", phone: "555", userName: "ada" });
  assert.equal(dupe.status, 409);
});

test("overlapping shifts are refused, the minute after is allowed, and a shift with sign-ups can't be removed", async () => {
  const v = await call("POST", "/volunteers", COORD, { fullName: "Ben Ortiz", phone: "555-0101", userName: "ben" });
  const first = await call("POST", "/shifts", COORD, { title: "Sorting donations", ...day(9), cap: 3 });
  const overlapping = await call("POST", "/shifts", COORD, { title: "Van run", ...day(10), cap: 3 });
  const after = await call("POST", "/shifts", COORD, { title: "Afternoon pack", ...day(12), cap: 3 });

  const a = await call("POST", "/signups", COORD, { shiftId: first.body.id, volunteerId: v.body.id });
  assert.equal(a.status, 201);
  const clash = await call("POST", "/signups", COORD, { shiftId: overlapping.body.id, volunteerId: v.body.id });
  assert.equal(clash.status, 409);
  const again = await call("POST", "/signups", COORD, { shiftId: first.body.id, volunteerId: v.body.id });
  assert.equal(again.status, 409);
  const adjacent = await call("POST", "/signups", COORD, { shiftId: after.body.id, volunteerId: v.body.id });
  assert.equal(adjacent.status, 201);

  const removal = await call("DELETE", `/shifts/${first.body.id}`, COORD);
  assert.equal(removal.status, 409);

  const cancelled = await call("POST", `/shifts/${first.body.id}/cancel`, COORD);
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.status, "cancelled");
  const signups = await call("GET", `/signups?shiftId=${first.body.id}`, {});
  assert.deepEqual(
    signups.body.map((s: { status: string }) => s.status),
    ["cancelled"],
  );
  const vv = await call("GET", `/volunteers/${v.body.id}`, {});
  assert.equal(vv.body.shiftCount, 1);
});
