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
  await db.$client.exec("TRUNCATE \"sessions\" CASCADE");
});

export async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: unknown }> {
  const r = await fetch(base + path, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

let n = 0;

test("Speaker: the app starts with its hooks loaded", async () => {
  assert.equal((await call("GET", "/speakers")).status, 200);
});

test("Speaker: the only speaker of a live session can't be removed, and counts it", async () => {
  const room = await call("POST", "/rooms", { name: `Hall ${Date.now()}-${n++}`, capacity: 50 });
  const sp = await call("POST", "/speakers", { fullName: "Ada Lovelace", email: `ada${n++}@example.com` });
  const spId = (sp.body as { id: string }).id;
  const s = await call("POST", "/sessions", { title: "Engines of thought", roomId: (room.body as { id: string }).id, startsAt: "2031-09-15T09:00:00Z", endsAt: "2031-09-15T10:00:00Z", level: "intro", tracks: ["ai"], speakerIds: [spId] });
  assert.equal(s.status, 201);
  const got = await call("GET", `/speakers/${spId}`);
  assert.equal((got.body as { sessionCount: number }).sessionCount, 1);
  assert.equal((await call("DELETE", `/speakers/${spId}`)).status, 409);
});
