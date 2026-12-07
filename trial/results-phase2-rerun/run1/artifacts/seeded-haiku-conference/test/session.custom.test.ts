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
export async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: unknown }> {
  const r = await fetch(base + path, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

let seq = 0;

async function newSpeaker(): Promise<string> {
  seq += 1;
  const r = await call("POST", "/speakers", { fullName: `Speaker ${seq}`, email: `speaker${seq}@example.com` });
  return (r.body as { id: string }).id;
}

async function newRoom(): Promise<string> {
  seq += 1;
  const r = await call("POST", "/rooms", { name: `Room ${seq}`, capacity: 50 });
  return (r.body as { id: string }).id;
}

function sessionBody(roomId: string, speakerIds: string[], startsAt = "2031-09-15T09:00:00Z", endsAt = "2031-09-15T10:00:00Z", abstract: string | null = "An abstract.") {
  return { title: `Talk number ${seq}`, abstract, roomId, startsAt, endsAt, level: "intro", tracks: ["web"], speakerIds };
}

test("Session: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/sessions")).status, 200);
});

test("Session: a window shorter than 15 minutes is a 400", async () => {
  const r = await call("POST", "/sessions", sessionBody(await newRoom(), [await newSpeaker()], "2031-09-15T09:00:00Z", "2031-09-15T09:10:00Z"));
  assert.equal(r.status, 400);
});

test("Session: a room never hosts two sessions at once, but one may start as the last ends", async () => {
  const room = await newRoom();
  assert.equal((await call("POST", "/sessions", sessionBody(room, [await newSpeaker()]))).status, 201);
  const clash = await call("POST", "/sessions", sessionBody(room, [await newSpeaker()], "2031-09-15T09:30:00Z", "2031-09-15T10:30:00Z"));
  assert.equal(clash.status, 409);
  const touching = await call("POST", "/sessions", sessionBody(room, [await newSpeaker()], "2031-09-15T10:00:00Z", "2031-09-15T11:00:00Z"));
  assert.equal(touching.status, 201);
});

test("Session: a speaker is never in two sessions at once", async () => {
  const speaker = await newSpeaker();
  assert.equal((await call("POST", "/sessions", sessionBody(await newRoom(), [speaker]))).status, 201);
  const clash = await call("POST", "/sessions", sessionBody(await newRoom(), [speaker], "2031-09-15T09:30:00Z", "2031-09-15T10:30:00Z"));
  assert.equal(clash.status, 409);
});

test("Session: a session with more than four speakers is refused", async () => {
  const ids = [await newSpeaker(), await newSpeaker(), await newSpeaker(), await newSpeaker(), await newSpeaker()];
  assert.equal((await call("POST", "/sessions", sessionBody(await newRoom(), ids))).status, 409);
});

test("Session: publishing needs an abstract", async () => {
  const created = await call("POST", "/sessions", sessionBody(await newRoom(), [await newSpeaker()], undefined, undefined, null));
  assert.equal(created.status, 201);
  const id = (created.body as { id: string }).id;
  assert.equal((await call("POST", `/sessions/${id}/publish`)).status, 409);
});

test("Session: a cancelled session can't be changed", async () => {
  const created = await call("POST", "/sessions", sessionBody(await newRoom(), [await newSpeaker()]));
  const id = (created.body as { id: string }).id;
  assert.equal((await call("POST", `/sessions/${id}/cancel`)).status, 200);
  assert.equal((await call("PATCH", `/sessions/${id}`, { title: "A new title" })).status, 409);
});

test("Session: cancelled sessions leave a speaker's sessionCount", async () => {
  const speaker = await newSpeaker();
  const created = await call("POST", "/sessions", sessionBody(await newRoom(), [speaker]));
  const id = (created.body as { id: string }).id;
  assert.equal(((await call("GET", `/speakers/${speaker}`)).body as { sessionCount: number }).sessionCount, 1);
  assert.equal((await call("POST", `/sessions/${id}/cancel`)).status, 200);
  assert.equal(((await call("GET", `/speakers/${speaker}`)).body as { sessionCount: number }).sessionCount, 0);
});
