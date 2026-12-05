import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDb } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base = "";

before(async () => {
  const db = await openDb();
  server = createApp(db).listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

test("rooms, speakers and sessions follow the rules", async () => {
  const room = await call("POST", "/rooms", { name: "Main hall", capacity: 500 });
  assert.equal(room.status, 201);
  assert.equal((await call("POST", "/rooms", { name: "Main hall", capacity: 50 })).status, 409);
  assert.equal((await call("POST", "/rooms", { name: "Tiny", capacity: 5 })).status, 400);

  const ada = await call("POST", "/speakers", { fullName: "Ada Park", email: "ada@example.com" });
  assert.equal(ada.status, 201);
  assert.equal(ada.body.sessionCount, 0);
  assert.equal((await call("POST", "/speakers", { fullName: "Other", email: "ada@example.com" })).status, 409);
  assert.equal(
    (await call("POST", "/speakers", { fullName: "Bo", email: "bo@example.com", website: "example.com" })).status,
    400,
  );
  const bo = await call("POST", "/speakers", { fullName: "Bo Lind", email: "bo@example.com" });

  const base1 = {
    title: "Intro to vectors",
    roomId: room.body.id,
    startsAt: "2031-09-15T09:30:00Z",
    endsAt: "2031-09-15T11:30:00+01:00",
    level: "intro",
    tracks: ["ai", "data", "ai"],
    speakerIds: [ada.body.id],
  };
  const s1 = await call("POST", "/sessions", { ...base1, status: "published" });
  assert.equal(s1.status, 201);
  assert.equal(s1.body.status, "draft");
  assert.equal(s1.body.endsAt, "2031-09-15T10:30:00Z");
  assert.deepEqual(s1.body.tracks, ["ai", "data"]);

  assert.equal((await call("POST", "/sessions", { ...base1, startsAt: "2031-09-15T09:30:00" })).status, 400);
  assert.equal((await call("POST", "/sessions", { ...base1, speakerIds: [bo.body.id] })).status, 409);
  const s2 = await call("POST", "/sessions", {
    ...base1,
    title: "Back to back",
    startsAt: "2031-09-15T10:30:00Z",
    endsAt: "2031-09-15T11:00:00Z",
  });
  assert.equal(s2.status, 201);

  assert.equal((await call("POST", `/sessions/${s1.body.id}/publish`)).status, 409);
  assert.equal((await call("PATCH", `/sessions/${s1.body.id}`, { abstract: "About **vectors**" })).status, 200);
  const pub = await call("POST", `/sessions/${s1.body.id}/publish`);
  assert.equal(pub.body.status, "published");

  assert.equal((await call("DELETE", `/sessions/${s1.body.id}/speakers/${ada.body.id}`)).status, 409);
  const added = await call("PUT", `/sessions/${s1.body.id}/speakers/${bo.body.id}`);
  assert.deepEqual(added.body.speakerIds, [ada.body.id, bo.body.id]);
  assert.equal((await call("PUT", `/sessions/${s1.body.id}/speakers/nope`)).status, 404);

  const list = await call("GET", "/sessions?q=VECTORS%20intro&tracks=ai&tracks=data");
  assert.equal(list.body.total, 1);
  const count = await call("GET", `/speakers/${ada.body.id}`);
  assert.equal(count.body.sessionCount, 2);

  assert.equal((await call("POST", `/sessions/${s2.body.id}/cancel`)).status, 200);
  assert.equal((await call("PATCH", `/sessions/${s2.body.id}`, { title: "Changed title" })).status, 409);
  assert.equal((await call("DELETE", `/rooms/${room.body.id}`)).status, 409);
  assert.equal((await call("DELETE", `/speakers/${bo.body.id}`)).status, 204);
  assert.equal((await call("GET", "/sessions/nope")).status, 404);
});
