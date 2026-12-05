import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDatabase } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base = "";

before(async () => {
  const db = await openDatabase();
  server = createApp(db).listen(0);
  await new Promise((r) => server.once("listening", r));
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
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
}

let n = 0;
async function speaker() {
  n++;
  const r = await call("POST", "/speakers", { fullName: `Speaker ${n}`, email: `s${n}@example.com` });
  assert.equal(r.status, 201);
  return r.body.id as string;
}
async function room() {
  n++;
  const r = await call("POST", "/rooms", { name: `Room ${n}`, capacity: 100 });
  assert.equal(r.status, 201);
  return r.body.id as string;
}
function sessionBody(roomId: string, speakerIds: string[], start = "2031-09-15T09:00:00Z", end = "2031-09-15T10:00:00Z") {
  return { title: "A good talk", roomId, startsAt: start, endsAt: end, level: "intro", tracks: ["ai"], speakerIds };
}

describe("speakers", () => {
  test("create, duplicate email, validation", async () => {
    const r = await call("POST", "/speakers", { fullName: "Ada Park", email: "ada@example.com", website: "https://ada.dev" });
    assert.equal(r.status, 201);
    assert.equal(r.body.sessionCount, 0);
    assert.equal((await call("POST", "/speakers", { fullName: "Other", email: "ADA@example.com" })).status, 409);
    assert.equal((await call("POST", "/speakers", { fullName: "A", email: "x@example.com" })).status, 400);
    assert.equal((await call("POST", "/speakers", { fullName: "Bob", email: "x@example.com", website: "ftp://x" })).status, 400);
    const bad = await call("GET", "/speakers/nope");
    assert.equal(bad.status, 404);
    assert.ok(bad.body.error);
  });
});

describe("rooms", () => {
  test("capacity range and unique name", async () => {
    assert.equal((await call("POST", "/rooms", { name: "Tiny", capacity: 9 })).status, 400);
    assert.equal((await call("POST", "/rooms", { name: "Hall A", capacity: 2000 })).status, 201);
    assert.equal((await call("POST", "/rooms", { name: "Hall A", capacity: 20 })).status, 409);
  });
});

describe("sessions", () => {
  test("clashes, moves and speaker links", async () => {
    const r1 = await room();
    const a = await speaker();
    const b = await speaker();
    const created = await call("POST", "/sessions", { ...sessionBody(r1, [a, a]), status: "published", tracks: ["ai", "ai", "web"] });
    assert.equal(created.status, 201);
    assert.equal(created.body.status, "draft");
    assert.deepEqual(created.body.speakerIds, [a]);
    assert.deepEqual(created.body.tracks, ["ai", "web"]);
    const id = created.body.id;

    // Same room, overlapping
    assert.equal((await call("POST", "/sessions", sessionBody(r1, [b], "2031-09-15T09:30:00Z", "2031-09-15T10:30:00Z"))).status, 409);
    // Back to back is fine, with an offset zone
    const next = await call("POST", "/sessions", sessionBody(r1, [b], "2031-09-15T11:00:00+01:00", "2031-09-15T11:30:00+01:00"));
    assert.equal(next.status, 201);
    assert.equal(next.body.startsAt, "2031-09-15T10:00:00Z");
    // Speaker clash in another room
    const r2 = await room();
    assert.equal((await call("POST", "/sessions", sessionBody(r2, [a], "2031-09-15T09:45:00Z", "2031-09-15T10:15:00Z"))).status, 409);
    // No zone, too short, unknown room
    assert.equal((await call("POST", "/sessions", sessionBody(r2, [b], "2031-09-15T09:00:00", "2031-09-15T10:00:00"))).status, 400);
    assert.equal((await call("POST", "/sessions", sessionBody(r2, [b], "2031-09-15T12:00:00Z", "2031-09-15T12:10:00Z"))).status, 400);
    assert.equal((await call("POST", "/sessions", sessionBody("nope", [b]))).status, 400);

    // Publishing needs an abstract
    assert.equal((await call("POST", `/sessions/${id}/publish`)).status, 409);
    assert.equal((await call("PATCH", `/sessions/${id}`, { abstract: "About **it**" })).status, 200);
    assert.equal((await call("POST", `/sessions/${id}/publish`)).body.status, "published");

    // Speaker links
    const busy = await speaker();
    assert.equal((await call("POST", "/sessions", sessionBody(r2, [busy], "2031-09-15T09:50:00Z", "2031-09-15T10:20:00Z"))).status, 201);
    assert.equal((await call("PUT", `/sessions/${id}/speakers/${busy}`)).status, 409);
    const c = await speaker();
    const added = await call("PUT", `/sessions/${id}/speakers/${c}`);
    assert.deepEqual(added.body.speakerIds, [a, c]);
    assert.deepEqual((await call("PUT", `/sessions/${id}/speakers/${c}`)).body.speakerIds, [a, c]);
    assert.equal((await call("DELETE", `/sessions/${id}/speakers/${a}`)).status, 200);
    assert.equal((await call("DELETE", `/sessions/${id}/speakers/${c}`)).status, 409);
    assert.equal((await call("PUT", `/sessions/${id}/speakers/nope`)).status, 404);
    assert.equal((await call("GET", `/speakers/${c}`)).body.sessionCount, 1);
    assert.equal((await call("DELETE", `/speakers/${c}`)).status, 409);

    // Cancel frees the slot; reopen refuses while taken
    assert.equal((await call("POST", `/sessions/${id}/cancel`)).body.status, "cancelled");
    assert.equal((await call("PATCH", `/sessions/${id}`, { title: "Changed title" })).status, 409);
    assert.equal((await call("GET", `/speakers/${c}`)).body.sessionCount, 0);
    const taker = await call("POST", "/sessions", sessionBody(r1, [a], "2031-09-15T09:00:00Z", "2031-09-15T09:30:00Z"));
    assert.equal(taker.status, 201);
    assert.equal((await call("POST", `/sessions/${id}/reopen`)).status, 409);
    assert.equal((await call("DELETE", `/sessions/${taker.body.id}`)).status, 204);
    assert.equal((await call("POST", `/sessions/${id}/reopen`)).body.status, "draft");

    assert.equal((await call("DELETE", `/rooms/${r1}`)).status, 409);
  });

  test("list filters, search and paging", async () => {
    const r = await room();
    const s = await speaker();
    for (let i = 0; i < 5; i++) {
      const h = String(10 + i).padStart(2, "0");
      const res = await call("POST", "/sessions", {
        ...sessionBody(r, [s], `2032-01-01T${h}:00:00Z`, `2032-01-01T${h}:30:00Z`),
        title: `Talk number ${i}`,
        abstract: i % 2 ? "Rust and WebAssembly" : null,
        tracks: i % 2 ? ["web", "data"] : ["ai"],
      });
      assert.equal(res.status, 201);
    }
    const all = await call("GET", `/sessions?roomId=${r}&limit=2&offset=1`);
    assert.equal(all.body.total, 5);
    assert.deepEqual(all.body.items.map((x: { title: string }) => x.title), ["Talk number 1", "Talk number 2"]);
    const q = await call("GET", `/sessions?roomId=${r}&q=webassembly%20RUST`);
    assert.equal(q.body.total, 2);
    const t = await call("GET", `/sessions?roomId=${r}&tracks=web&tracks=data`);
    assert.equal(t.body.total, 2);
    const range = await call("GET", `/sessions?speakerIds=${s}&startsAt.gte=2032-01-01T11:00:00Z&startsAt.lt=2032-01-01T13:00:00Z`);
    assert.equal(range.body.total, 2);
    assert.equal((await call("GET", "/sessions?tracks=cooking")).status, 400);
  });
});
