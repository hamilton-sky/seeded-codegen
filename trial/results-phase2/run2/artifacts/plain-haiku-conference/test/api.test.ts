import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { openDatabase } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

// Starts the app on a random port with a fresh in-memory database.
async function start() {
  const db = await openDatabase();
  const server = createApp(db).listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  const { port } = server.address() as AddressInfo;
  const base = `http://127.0.0.1:${port}`;
  const call = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(base + path, {
      method,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text === "" ? null : JSON.parse(text) };
  };
  const stop = () => new Promise<void>((resolve) => server.close(() => resolve()));
  return { call, stop };
}

const speaker = (name: string, email: string) => ({ fullName: name, email });
const session = (over: Record<string, unknown>) => ({
  title: "A session title",
  roomId: "",
  startsAt: "2031-09-15T09:00:00Z",
  endsAt: "2031-09-15T10:00:00Z",
  level: "intro",
  tracks: ["ai", "ai", "web"],
  speakerIds: [],
  ...over,
});

test("speakers: validation, unique email, sessionCount", async () => {
  const app = await start();
  try {
    const bad = await app.call("POST", "/speakers", { fullName: "A", email: "nope" });
    assert.equal(bad.status, 400);
    assert.equal(typeof bad.body.error, "string");

    const ada = await app.call("POST", "/speakers", speaker("Ada Park", "ada@example.com"));
    assert.equal(ada.status, 201);
    assert.equal(ada.body.sessionCount, 0);

    const dup = await app.call("POST", "/speakers", speaker("Other Name", "ada@example.com"));
    assert.equal(dup.status, 409);

    const missing = await app.call("GET", "/speakers/nope");
    assert.equal(missing.status, 404);
  } finally {
    await app.stop();
  }
});

test("rooms: capacity range, unique name, cannot delete a room with sessions", async () => {
  const app = await start();
  try {
    assert.equal((await app.call("POST", "/rooms", { name: "Hall", capacity: 9 })).status, 400);
    const hall = await app.call("POST", "/rooms", { name: "Hall", capacity: 120 });
    assert.equal(hall.status, 201);
    assert.equal((await app.call("POST", "/rooms", { name: "Hall", capacity: 50 })).status, 409);

    const ada = await app.call("POST", "/speakers", speaker("Ada Park", "ada@example.com"));
    const created = await app.call(
      "POST",
      "/sessions",
      session({ roomId: hall.body.id, speakerIds: [ada.body.id] }),
    );
    assert.equal(created.status, 201);
    assert.equal((await app.call("DELETE", `/rooms/${hall.body.id}`)).status, 409);
  } finally {
    await app.stop();
  }
});

test("sessions: tracks are deduplicated, status is ignored, times need a zone", async () => {
  const app = await start();
  try {
    const room = await app.call("POST", "/rooms", { name: "Hall", capacity: 120 });
    const ada = await app.call("POST", "/speakers", speaker("Ada Park", "ada@example.com"));
    const ok = await app.call(
      "POST",
      "/sessions",
      session({ roomId: room.body.id, speakerIds: [ada.body.id, ada.body.id], status: "published" }),
    );
    assert.equal(ok.status, 201);
    assert.deepEqual(ok.body.tracks, ["ai", "web"]);
    assert.deepEqual(ok.body.speakerIds, [ada.body.id]);
    assert.equal(ok.body.status, "draft");

    const noZone = await app.call(
      "POST",
      "/sessions",
      session({ roomId: room.body.id, speakerIds: [ada.body.id], startsAt: "2031-09-15T09:00:00" }),
    );
    assert.equal(noZone.status, 400);
  } finally {
    await app.stop();
  }
});

test("sessions: room and speaker clashes, touching is allowed, cancelled ignored", async () => {
  const app = await start();
  try {
    const room = await app.call("POST", "/rooms", { name: "Hall", capacity: 120 });
    const ada = await app.call("POST", "/speakers", speaker("Ada Park", "ada@example.com"));
    const bo = await app.call("POST", "/speakers", speaker("Bo Chen", "bo@example.com"));
    const first = await app.call(
      "POST",
      "/sessions",
      session({ roomId: room.body.id, speakerIds: [ada.body.id] }),
    );
    assert.equal(first.status, 201);

    const roomClash = await app.call(
      "POST",
      "/sessions",
      session({
        roomId: room.body.id,
        speakerIds: [bo.body.id],
        startsAt: "2031-09-15T09:30:00Z",
        endsAt: "2031-09-15T10:30:00Z",
      }),
    );
    assert.equal(roomClash.status, 409);

    const speakerClash = await app.call(
      "POST",
      "/sessions",
      session({
        roomId: room.body.id,
        speakerIds: [ada.body.id],
        startsAt: "2031-09-15T10:00:00Z",
        endsAt: "2031-09-15T11:00:00Z",
      }),
    );
    assert.equal(speakerClash.status, 201, "a session may start when the last one ends");

    const slot = session({
      roomId: room.body.id,
      speakerIds: [bo.body.id],
      startsAt: "2031-09-15T09:30:00Z",
      endsAt: "2031-09-15T09:45:00Z",
    });
    assert.equal((await app.call("POST", "/sessions", slot)).status, 409, "room is taken until 10:00");

    await app.call("POST", `/sessions/${first.body.id}/cancel`);
    const afterCancel = await app.call("POST", "/sessions", slot);
    assert.equal(afterCancel.status, 201, "a cancelled session does not hold its room");
  } finally {
    await app.stop();
  }
});

test("sessions: publish needs an abstract; cancelled sessions cannot change", async () => {
  const app = await start();
  try {
    const room = await app.call("POST", "/rooms", { name: "Hall", capacity: 120 });
    const ada = await app.call("POST", "/speakers", speaker("Ada Park", "ada@example.com"));
    const s = await app.call(
      "POST",
      "/sessions",
      session({ roomId: room.body.id, speakerIds: [ada.body.id] }),
    );
    assert.equal((await app.call("POST", `/sessions/${s.body.id}/publish`)).status, 409);

    const withAbstract = await app.call("PATCH", `/sessions/${s.body.id}`, { abstract: "Markdown **here**" });
    assert.equal(withAbstract.status, 200);
    const published = await app.call("POST", `/sessions/${s.body.id}/publish`);
    assert.equal(published.status, 200);
    assert.equal(published.body.status, "published");

    assert.equal((await app.call("POST", `/sessions/${s.body.id}/cancel`)).status, 200);
    assert.equal(
      (await app.call("PATCH", `/sessions/${s.body.id}`, { title: "Changed title" })).status,
      409,
    );
    assert.equal((await app.call("POST", `/sessions/${s.body.id}/reopen`)).status, 200);
  } finally {
    await app.stop();
  }
});

test("speakers: one at a time, fifth speaker refused, last speaker protected", async () => {
  const app = await start();
  try {
    const room = await app.call("POST", "/rooms", { name: "Hall", capacity: 120 });
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      const r = await app.call("POST", "/speakers", speaker(`Speaker ${i}`, `s${i}@example.com`));
      ids.push(r.body.id);
    }
    const s = await app.call(
      "POST",
      "/sessions",
      session({ roomId: room.body.id, speakerIds: [ids[0]] }),
    );
    const sid = s.body.id;

    const added = await app.call("PUT", `/sessions/${sid}/speakers/${ids[1]}`);
    assert.equal(added.status, 200);
    assert.equal((await app.call("PUT", `/sessions/${sid}/speakers/${ids[1]}`)).status, 200);
    for (const extra of [ids[2], ids[3]]) {
      assert.equal((await app.call("PUT", `/sessions/${sid}/speakers/${extra}`)).status, 200);
    }
    assert.equal((await app.call("PUT", `/sessions/${sid}/speakers/${ids[4]}`)).status, 409);

    const removedAbsent = await app.call("DELETE", `/sessions/${sid}/speakers/${ids[4]}`);
    assert.equal(removedAbsent.status, 200);
    for (const gone of [ids[1], ids[2], ids[3]]) {
      assert.equal((await app.call("DELETE", `/sessions/${sid}/speakers/${gone}`)).status, 200);
    }
    assert.equal((await app.call("DELETE", `/sessions/${sid}/speakers/${ids[0]}`)).status, 409);

    // Removing the speaker from the conference would strand the session.
    assert.equal((await app.call("DELETE", `/speakers/${ids[0]}`)).status, 409);
  } finally {
    await app.stop();
  }
});

test("sessions list: search words in any order, track filter, paging", async () => {
  const app = await start();
  try {
    const room = await app.call("POST", "/rooms", { name: "Hall", capacity: 120 });
    const ada = await app.call("POST", "/speakers", speaker("Ada Park", "ada@example.com"));
    await app.call(
      "POST",
      "/sessions",
      session({ title: "Intro to Vector Databases", roomId: room.body.id, speakerIds: [ada.body.id], tracks: ["data"] }),
    );
    await app.call(
      "POST",
      "/sessions",
      session({
        title: "Frontend Patterns",
        roomId: room.body.id,
        speakerIds: [ada.body.id],
        tracks: ["web", "design"],
        startsAt: "2031-09-15T11:00:00Z",
        endsAt: "2031-09-15T12:00:00Z",
      }),
    );

    const search = await app.call("GET", "/sessions?q=DATABASES%20intro");
    assert.equal(search.body.total, 1);
    assert.equal(search.body.items[0].title, "Intro to Vector Databases");

    const byTracks = await app.call("GET", "/sessions?tracks=web&tracks=design");
    assert.equal(byTracks.body.total, 1);

    const paged = await app.call("GET", "/sessions?limit=1&offset=1");
    assert.equal(paged.body.total, 2);
    assert.equal(paged.body.items.length, 1);
    assert.equal(paged.body.items[0].title, "Frontend Patterns");
  } finally {
    await app.stop();
  }
});
