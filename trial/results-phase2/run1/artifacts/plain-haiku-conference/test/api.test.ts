import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { createServer } from "node:http";
import { openDatabase } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base: string;

before(async () => {
  const db = await openDatabase();
  server = createServer(createApp(db));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as AddressInfo;
  base = `http://127.0.0.1:${port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
}

let seq = 0;
const uniq = (label: string) => `${label} ${++seq}`;

async function speaker(name = "Ada Park") {
  const r = await call("POST", "/speakers", { fullName: name, email: `${uniq("e").replace(" ", "")}@example.com` });
  assert.equal(r.status, 201);
  return r.body as { id: string };
}

async function room(capacity = 50) {
  const r = await call("POST", "/rooms", { name: uniq("Room"), capacity });
  assert.equal(r.status, 201);
  return r.body as { id: string };
}

function slot(startHour: number, minutes = 60, day = 15) {
  const start = new Date(Date.UTC(2031, 8, day, startHour, 0, 0));
  const end = new Date(start.getTime() + minutes * 60000);
  return { startsAt: start.toISOString(), endsAt: end.toISOString() };
}

async function session(roomId: string, speakerIds: string[], when = slot(9), extra: Record<string, unknown> = {}) {
  return call("POST", "/sessions", {
    title: uniq("A session"),
    abstract: "About the talk",
    roomId,
    ...when,
    level: "intro",
    tracks: ["ai"],
    speakerIds,
    ...extra,
  });
}

test("speaker validation and email uniqueness", async () => {
  const bad = await call("POST", "/speakers", { fullName: "A", email: "a@example.com" });
  assert.equal(bad.status, 400);
  assert.ok(typeof bad.body.error === "string");

  const badSite = await call("POST", "/speakers", { fullName: "Ada Park", email: "ada@example.com", website: "example.com" });
  assert.equal(badSite.status, 400);

  const ok = await call("POST", "/speakers", { fullName: "Ada Park", email: "dup@example.com", website: "https://ada.dev" });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.sessionCount, 0);

  const dup = await call("POST", "/speakers", { fullName: "Other Person", email: "DUP@example.com" });
  assert.equal(dup.status, 409);
});

test("room names are unique, capacity is bounded, and a room with sessions can't be removed", async () => {
  const r = await call("POST", "/rooms", { name: "Hall A", capacity: 120 });
  assert.equal(r.status, 201);
  assert.equal((await call("POST", "/rooms", { name: "Hall A", capacity: 120 })).status, 409);
  assert.equal((await call("POST", "/rooms", { name: "Tiny", capacity: 5 })).status, 400);

  const sp = await speaker();
  const s = await call("POST", "/sessions", { title: "Room removal check", roomId: r.body.id, ...slot(13), level: "advanced", tracks: ["web"], speakerIds: [sp.id] });
  assert.equal(s.status, 201);
  assert.equal((await call("DELETE", `/rooms/${r.body.id}`)).status, 409);
});

test("a room and a speaker can't be double-booked; touching sessions are fine", async () => {
  const rm = await room();
  const sp = await speaker();
  assert.equal((await session(rm.id, [sp.id], slot(9))).status, 201);
  assert.equal((await session(rm.id, [(await speaker()).id], slot(9, 30))).status, 409, "same room overlaps");
  assert.equal((await session(await room().then((x) => x.id), [sp.id], slot(9, 30))).status, 409, "same speaker overlaps");
  assert.equal((await session((await room()).id, [(await speaker()).id], slot(10))).status, 201, "starts as the last ends");
});

test("a time with no zone is refused, and a session's length is 15 minutes to 3 hours", async () => {
  const rm = await room();
  const sp = await speaker();
  const noZone = await call("POST", "/sessions", {
    title: "No zone here", roomId: rm.id, startsAt: "2031-09-15T09:30:00", endsAt: "2031-09-15T10:30:00",
    level: "intro", tracks: ["ai"], speakerIds: [sp.id],
  });
  assert.equal(noZone.status, 400);
  const short = await session(rm.id, [sp.id], slot(9, 10));
  assert.equal(short.status, 400);
  const long = await session(rm.id, [sp.id], slot(9, 200));
  assert.equal(long.status, 400);
});

test("tracks and speakers are answered without repeats; the status sent is ignored", async () => {
  const rm = await room();
  const sp = await speaker();
  const r = await call("POST", "/sessions", {
    title: "Repeats are fine", roomId: rm.id, ...slot(14), level: "intermediate",
    tracks: ["ai", "ai", "data"], speakerIds: [sp.id, sp.id], status: "published",
  });
  assert.equal(r.status, 201);
  assert.deepEqual(r.body.tracks, ["ai", "data"]);
  assert.deepEqual(r.body.speakerIds, [sp.id]);
  assert.equal(r.body.status, "draft");
});

test("publishing needs an abstract; cancel and reopen follow the rules", async () => {
  const rm = await room();
  const sp = await speaker();
  const noAbstract = await call("POST", "/sessions", {
    title: "Needs an abstract", roomId: rm.id, ...slot(15), level: "intro", tracks: ["web"], speakerIds: [sp.id],
  });
  assert.equal(noAbstract.status, 201);
  const id = noAbstract.body.id;
  assert.equal((await call("POST", `/sessions/${id}/publish`)).status, 409);
  assert.equal((await call("PATCH", `/sessions/${id}`, { abstract: "Now written" })).status, 200);
  assert.equal((await call("POST", `/sessions/${id}/publish`)).body.status, "published");

  const cancelled = await call("POST", `/sessions/${id}/cancel`);
  assert.equal(cancelled.body.status, "cancelled");
  assert.equal((await call("PATCH", `/sessions/${id}`, { title: "Changed while cancelled" })).status, 409);

  // Someone else takes the slot while it is cancelled; reopening is then refused.
  const other = await session(rm.id, [(await speaker()).id], slot(15));
  assert.equal(other.status, 201);
  assert.equal((await call("POST", `/sessions/${id}/reopen`)).status, 409);
});

test("speakers are added and removed one at a time, with the four and one limits", async () => {
  const rm = await room();
  const first = await speaker();
  const created = await session(rm.id, [first.id], slot(16));
  const id = created.body.id;

  const extra = [await speaker(), await speaker(), await speaker()];
  for (const s of extra) assert.equal((await call("PUT", `/sessions/${id}/speakers/${s.id}`)).status, 200);
  const fifth = await speaker();
  assert.equal((await call("PUT", `/sessions/${id}/speakers/${fifth.id}`)).status, 409);

  assert.equal((await call("PUT", `/sessions/${id}/speakers/${first.id}`)).status, 200, "already on it changes nothing");
  assert.equal((await call("PUT", `/sessions/${id}/speakers/nope`)).status, 404);
  assert.equal((await call("PUT", `/sessions/nope/speakers/${first.id}`)).status, 404);

  for (const s of extra) await call("DELETE", `/sessions/${id}/speakers/${s.id}`);
  const last = await call("DELETE", `/sessions/${id}/speakers/${first.id}`);
  assert.equal(last.status, 409, "the last speaker can't be removed");
});

test("removing a speaker is refused when a live session would be left with none", async () => {
  const rm = await room();
  const solo = await speaker("Solo Speaker");
  const made = await session(rm.id, [solo.id], slot(17));
  assert.equal(made.status, 201);
  assert.equal((await call("DELETE", `/speakers/${solo.id}`)).status, 409);
  const still = await call("GET", `/speakers/${solo.id}`);
  assert.equal(still.status, 200);
  assert.equal(still.body.sessionCount, 1);
});

test("session search and filters, sorted by start, a page at a time", async () => {
  const rm = await room();
  const sp = await speaker();
  const tag = `zebrafish${++seq}`;
  await call("POST", "/sessions", {
    title: `Deep ${tag} notes`, abstract: "Intro to Cats and dogs", roomId: rm.id, ...slot(8), level: "intro", tracks: ["ai", "data"], speakerIds: [sp.id],
  });
  await call("POST", "/sessions", {
    title: `Second ${tag}`, abstract: null, roomId: rm.id, ...slot(10), level: "advanced", tracks: ["ai"], speakerIds: [sp.id],
  });

  const byWords = await call("GET", `/sessions?q=${encodeURIComponent(`notes ${tag}`.toUpperCase())}&roomId=${rm.id}`);
  assert.equal(byWords.status, 200);
  assert.equal(byWords.body.total, 1);

  const both = await call("GET", `/sessions?roomId=${rm.id}&tracks=ai&tracks=data`);
  assert.equal(both.body.total, 1);

  const ordered = await call("GET", `/sessions?roomId=${rm.id}`);
  assert.deepEqual(
    ordered.body.items.map((s: { startsAt: string }) => s.startsAt),
    [...ordered.body.items.map((s: { startsAt: string }) => s.startsAt)].sort(),
  );

  const page = await call("GET", `/sessions?roomId=${rm.id}&limit=1&offset=1`);
  assert.equal(page.body.items.length, 1);
  assert.equal(page.body.total, 2);

  const badTime = await call("GET", "/sessions?startsAt.gte=2031-09-15T09:00:00");
  assert.equal(badTime.status, 400);
});

test("unknown routes and ids answer JSON", async () => {
  assert.equal((await call("GET", "/sessions/nope")).status, 404);
  assert.equal((await call("GET", "/nothing-here")).status, 404);
  assert.ok((await call("GET", "/speakers/nope/sessions")).status === 404);
});
