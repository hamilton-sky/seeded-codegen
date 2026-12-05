import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDb } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base = "";
let closeDb: () => Promise<void>;

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
}

before(async () => {
  const opened = await openDb();
  closeDb = opened.close;
  server = createApp(opened.db).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  server.close();
  await closeDb();
});

describe("conference API", () => {
  let roomA = "";
  let roomB = "";
  let ada = "";
  let bo = "";

  it("creates rooms and speakers", async () => {
    const r1 = await call("POST", "/rooms", { name: "Hall A", capacity: 300 });
    assert.equal(r1.status, 201);
    roomA = r1.body.id;
    roomB = (await call("POST", "/rooms", { name: "Hall B", capacity: 50 })).body.id;
    assert.equal((await call("POST", "/rooms", { name: "Hall A", capacity: 30 })).status, 409);
    assert.equal((await call("POST", "/rooms", { name: "Tiny", capacity: 9 })).status, 400);

    const s1 = await call("POST", "/speakers", { fullName: "Ada Park", email: "ada@example.com", bio: "**Hi**" });
    assert.equal(s1.status, 201);
    assert.equal(s1.body.sessionCount, 0);
    assert.equal(s1.body.website, null);
    ada = s1.body.id;
    bo = (await call("POST", "/speakers", { fullName: "Bo Li", email: "bo@example.com", website: "https://bo.dev" }))
      .body.id;
    assert.equal((await call("POST", "/speakers", { fullName: "X", email: "x@example.com" })).status, 400);
    assert.equal((await call("POST", "/speakers", { fullName: "Dup", email: "ADA@example.com" })).status, 409);
    assert.equal(
      (await call("POST", "/speakers", { fullName: "Web", email: "w@example.com", website: "ftp://x" })).status,
      400,
    );
  });

  it("enforces session rules", async () => {
    const base = {
      title: "Intro to things",
      roomId: roomA,
      startsAt: "2031-09-15T09:30:00Z",
      endsAt: "2031-09-15T10:30:00Z",
      level: "intro",
      tracks: ["ai", "ai", "web"],
      speakerIds: [ada, ada],
      status: "published",
    };
    const s = await call("POST", "/sessions", base);
    assert.equal(s.status, 201);
    assert.equal(s.body.status, "draft");
    assert.deepEqual(s.body.tracks, ["ai", "web"]);
    assert.deepEqual(s.body.speakerIds, [ada]);
    assert.equal(s.body.startsAt, "2031-09-15T09:30:00Z");

    // Same room, overlapping: 409. Back-to-back: fine.
    assert.equal((await call("POST", "/sessions", { ...base, speakerIds: [bo] })).status, 409);
    const next = await call("POST", "/sessions", {
      ...base,
      speakerIds: [bo],
      startsAt: "2031-09-15T11:30:00+01:00",
      endsAt: "2031-09-15T12:00:00+01:00",
    });
    assert.equal(next.status, 201);
    assert.equal(next.body.startsAt, "2031-09-15T10:30:00Z");

    // Speaker clash in another room.
    assert.equal((await call("POST", "/sessions", { ...base, roomId: roomB })).status, 409);
    // Bad input.
    assert.equal((await call("POST", "/sessions", { ...base, startsAt: "2031-09-15T09:30:00" })).status, 400);
    assert.equal((await call("POST", "/sessions", { ...base, tracks: ["cooking"] })).status, 400);
    assert.equal((await call("POST", "/sessions", { ...base, roomId: "nope" })).status, 400);
    assert.equal((await call("POST", "/sessions", { ...base, endsAt: "2031-09-15T09:40:00Z" })).status, 400);

    // Publish needs an abstract.
    assert.equal((await call("POST", `/sessions/${s.body.id}/publish`)).status, 409);
    assert.equal((await call("PATCH", `/sessions/${s.body.id}`, { abstract: "About *things*" })).status, 200);
    const pub = await call("POST", `/sessions/${s.body.id}/publish`);
    assert.equal(pub.status, 200);
    assert.equal(pub.body.status, "published");

    // Speaker links.
    assert.equal((await call("GET", `/speakers/${ada}`)).body.sessionCount, 1);
    const added = await call("PUT", `/sessions/${s.body.id}/speakers/${ada}`);
    assert.deepEqual(added.body.speakerIds, [ada]);
    assert.equal((await call("PUT", `/sessions/${s.body.id}/speakers/nope`)).status, 404);
    assert.equal((await call("DELETE", `/sessions/${s.body.id}/speakers/${ada}`)).status, 409);
    // Bo is in the next session, which doesn't overlap: fine.
    assert.equal((await call("PUT", `/sessions/${s.body.id}/speakers/${bo}`)).body.speakerIds.length, 2);

    // Cancel, then nothing changes; reopen while the room is free.
    assert.equal((await call("POST", `/sessions/${s.body.id}/cancel`)).body.status, "cancelled");
    assert.equal((await call("PATCH", `/sessions/${s.body.id}`, { title: "Changed title" })).status, 409);
    assert.equal((await call("GET", `/speakers/${ada}`)).body.sessionCount, 0);
    const other = await call("POST", "/sessions", { ...base, speakerIds: [ada] });
    assert.equal(other.status, 201);
    assert.equal((await call("POST", `/sessions/${s.body.id}/reopen`)).status, 409);
    assert.equal((await call("DELETE", `/sessions/${other.body.id}`)).status, 204);
    assert.equal((await call("POST", `/sessions/${s.body.id}/reopen`)).body.status, "draft");

    // Search and filters.
    const found = await call("GET", "/sessions?q=THINGS%20about&tracks=ai&tracks=web&level=intro");
    assert.equal(found.body.total, 1);
    assert.equal((await call("GET", `/sessions?speakerIds=${bo}&startsAt.gte=2031-09-15T10:00:00Z`)).body.total, 1);
    assert.equal((await call("GET", "/sessions?tracks=nope")).status, 400);

    // Room with sessions can't go; speaker removal keeps one speaker per session.
    assert.equal((await call("DELETE", `/rooms/${roomA}`)).status, 409);
    assert.equal((await call("DELETE", `/speakers/${bo}`)).status, 409);
    assert.equal((await call("DELETE", `/speakers/${ada}`)).status, 204);
    assert.deepEqual((await call("GET", `/sessions/${s.body.id}`)).body.speakerIds, [bo]);
    assert.equal((await call("GET", `/speakers/${bo}/sessions`)).body.length, 2);
  });

  it("answers JSON errors", async () => {
    const r = await call("GET", "/sessions/nope");
    assert.equal(r.status, 404);
    assert.equal(typeof r.body.error, "string");
    assert.equal((await call("GET", "/nothing-here")).status, 404);
  });
});
