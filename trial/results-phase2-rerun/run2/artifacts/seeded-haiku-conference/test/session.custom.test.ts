// Hand-written tests for Session's hooks (beforeCreate, afterCreate, beforeUpdate, afterUpdate, beforeDelete). seeded-codegen wrote this file once and never touches it
// again; the gate runs it (npm test). The generated tests in test/app.test.ts only assert what no hook can change
// (every server-set and defaulted field is treated as hook-settable, because hookSets is absent): pin here what your hooks do.
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDb, type Db } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let db: Db;
let server: Server;
let base: string;

before(async () => {
  db = await openDb();
  server = createApp(db).listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  server.close();
  await db.$client.close();
});

beforeEach(async () => {
  await db.$client.exec("TRUNCATE \"sessions\" CASCADE");
});

/** Calls the app and reads the JSON answer. */
async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
  const r = await fetch(base + path, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

let counter = 0;

/** A fresh room and speaker, so each test starts from free ones. */
async function people(): Promise<{ roomId: string; speakerId: string }> {
  counter++;
  const stamp = `${Date.now()}-${counter}`;
  const room = await call("POST", "/rooms", { name: `Hall ${stamp}`, capacity: 50 });
  const speaker = await call("POST", "/speakers", { fullName: "Ann Lee", email: `ann-${stamp}@example.com` });
  return { roomId: room.body.id, speakerId: speaker.body.id };
}

function talk(p: { roomId: string; speakerId: string }, extra: Record<string, unknown> = {}) {
  return {
    title: "A talk about things",
    abstract: "What the talk covers.",
    startsAt: "2031-09-15T09:00:00Z",
    endsAt: "2031-09-15T10:00:00Z",
    level: "intro",
    tracks: ["ai"],
    roomId: p.roomId,
    speakerIds: [p.speakerId],
    ...extra,
  };
}

test("Session: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/sessions")).status, 200);
});

test("Session: the end must be after the start, and the length 15 minutes to 3 hours", async () => {
  const p = await people();
  const backwards = await call("POST", "/sessions", talk(p, { startsAt: "2031-09-15T10:00:00Z", endsAt: "2031-09-15T09:00:00Z" }));
  assert.equal(backwards.status, 400);
  const short = await call("POST", "/sessions", talk(p, { endsAt: "2031-09-15T09:10:00Z" }));
  assert.equal(short.status, 400);
});

test("Session: a speaker cannot be in two sessions at once, in different rooms", async () => {
  const p = await people();
  const other = await call("POST", "/rooms", { name: `Other ${Date.now()}-${counter}`, capacity: 40 });
  const otherRoom = { roomId: other.body.id, speakerId: p.speakerId };
  assert.equal((await call("POST", "/sessions", talk(p))).status, 201);
  const clash = await call("POST", "/sessions", talk(otherRoom, { startsAt: "2031-09-15T09:30:00Z", endsAt: "2031-09-15T10:30:00Z" }));
  assert.equal(clash.status, 409);
  // one session may start the minute the last ends
  const next = await call("POST", "/sessions", talk(otherRoom, { startsAt: "2031-09-15T10:00:00Z", endsAt: "2031-09-15T11:00:00Z" }));
  assert.equal(next.status, 201);
});

test("Session: a session cannot be published without an abstract", async () => {
  const p = await people();
  const created = await call("POST", "/sessions", talk(p, { abstract: undefined }));
  const id = created.body.id;
  assert.equal((await call("POST", `/sessions/${id}/publish`)).status, 409);
  assert.equal((await call("GET", `/sessions/${id}`)).body.status, "draft");
});

test("Session: a cancelled session cannot be changed until it is reopened", async () => {
  const p = await people();
  const id = (await call("POST", "/sessions", talk(p))).body.id;
  assert.equal((await call("POST", `/sessions/${id}/cancel`)).status, 200);
  assert.equal((await call("PATCH", `/sessions/${id}`, { title: "Renamed talk" })).status, 409);
  assert.equal((await call("POST", `/sessions/${id}/reopen`)).status, 200);
  assert.equal((await call("PATCH", `/sessions/${id}`, { title: "Renamed talk" })).status, 200);
});
