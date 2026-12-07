// Hand-written tests for Speaker's hooks (beforeDelete). seeded-codegen wrote this file once and never touches it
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
  await db.$client.exec("TRUNCATE \"speakers\" CASCADE");
});

/** Calls the app and reads the JSON answer. */
async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
  const r = await fetch(base + path, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

let counter = 0;

async function speaker(name: string): Promise<string> {
  counter++;
  const r = await call("POST", "/speakers", { fullName: name, email: `${name.replace(/\s/g, ".").toLowerCase()}.${Date.now()}.${counter}@example.com` });
  return r.body.id;
}

test("Speaker: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/speakers")).status, 200);
});

test("Speaker: a speaker who is the only one on a live session cannot be removed", async () => {
  const id = await speaker("Ann Lee");
  const room = await call("POST", "/rooms", { name: `Room ${Date.now()}-${counter}`, capacity: 30 });
  const s = await call("POST", "/sessions", {
    title: "A talk about things",
    abstract: "Text.",
    startsAt: "2031-09-15T09:00:00Z",
    endsAt: "2031-09-15T10:00:00Z",
    level: "intro",
    tracks: ["ai"],
    roomId: room.body.id,
    speakerIds: [id],
  });
  assert.equal(s.status, 201);
  assert.equal((await call("DELETE", `/speakers/${id}`)).status, 409);
  assert.equal((await call("GET", `/speakers/${id}`)).status, 200);
});
