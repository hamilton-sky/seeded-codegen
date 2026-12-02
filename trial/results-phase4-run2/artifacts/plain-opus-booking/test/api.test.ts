import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDatabase } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base: string;

before(async () => {
  const db = await openDatabase();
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
    redirect: "manual",
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  const json = (res.headers.get("content-type") ?? "").includes("application/json");
  return { status: res.status, body: text && json ? JSON.parse(text) : undefined, headers: res.headers };
}

async function newRoom(name = "Room") {
  const res = await call("POST", "/rooms", { name });
  assert.equal(res.status, 201);
  return res.body as { id: string; name: string };
}

describe("rooms", () => {
  test("create, list, look up", async () => {
    const room = await newRoom("Blue");
    assert.equal(room.name, "Blue");
    assert.equal(typeof room.id, "string");
    const list = await call("GET", "/rooms");
    assert.equal(list.status, 200);
    assert.ok(list.body.some((r: { id: string }) => r.id === room.id));
    const one = await call("GET", `/rooms/${room.id}`);
    assert.deepEqual(one.body, room);
  });

  test("name is required", async () => {
    for (const body of [{}, { name: "" }, { name: 3 }]) {
      const res = await call("POST", "/rooms", body);
      assert.equal(res.status, 400);
      assert.equal(typeof res.body.error, "string");
    }
  });

  test("unknown room is 404", async () => {
    assert.equal((await call("GET", "/rooms/nope")).status, 404);
    assert.equal((await call("DELETE", "/rooms/nope")).status, 404);
    assert.equal((await call("GET", "/rooms/nope/bookings")).status, 404);
  });

  test("delete an unused room", async () => {
    const room = await newRoom();
    const res = await call("DELETE", `/rooms/${room.id}`);
    assert.equal(res.status, 204);
    assert.equal(res.body, undefined);
    assert.equal((await call("GET", `/rooms/${room.id}`)).status, 404);
  });

  test("a room with bookings, even cancelled ones, can't be deleted", async () => {
    const room = await newRoom();
    const b = await call("POST", "/bookings", { roomId: room.id, start: "2031-04-10", end: "2031-04-12" });
    await call("POST", `/bookings/${b.body.id}/cancel`);
    const res = await call("DELETE", `/rooms/${room.id}`);
    assert.equal(res.status, 409);
    assert.equal(typeof res.body.error, "string");
  });
});

describe("bookings", () => {
  test("create is active and ignores status", async () => {
    const room = await newRoom();
    const res = await call("POST", "/bookings", {
      roomId: room.id,
      start: "2031-04-10",
      end: "2031-04-12",
      status: "cancelled",
    });
    assert.equal(res.status, 201);
    assert.deepEqual(
      { ...res.body, id: undefined },
      { id: undefined, roomId: room.id, start: "2031-04-10", end: "2031-04-12", status: "active" },
    );
    assert.equal((await call("GET", `/bookings/${res.body.id}`)).body.id, res.body.id);
    const roomBookings = await call("GET", `/rooms/${room.id}/bookings`);
    assert.deepEqual(roomBookings.body.map((b: { id: string }) => b.id), [res.body.id]);
  });

  test("bad input is 400", async () => {
    const room = await newRoom();
    const bad = [
      {},
      { roomId: "nope", start: "2031-04-10", end: "2031-04-12" },
      { roomId: room.id, start: "2031-4-10", end: "2031-04-12" },
      { roomId: room.id, start: "10/04/2031", end: "2031-04-12" },
      { roomId: room.id, start: "2031-02-30", end: "2031-04-12" },
      { roomId: room.id, start: "2031-04-10", end: "2031-04-10" },
      { roomId: room.id, start: "2031-04-10", end: "2031-04-09" },
      { roomId: room.id, start: "2031-04-10" },
    ];
    for (const body of bad) {
      const res = await call("POST", "/bookings", body);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.equal(typeof res.body.error, "string");
    }
  });

  test("overlaps are refused, touching and other rooms are fine", async () => {
    const room = await newRoom();
    const other = await newRoom();
    const first = await call("POST", "/bookings", { roomId: room.id, start: "2031-04-10", end: "2031-04-15" });
    assert.equal(first.status, 201);
    const clash = await call("POST", "/bookings", { roomId: room.id, start: "2031-04-14", end: "2031-04-20" });
    assert.equal(clash.status, 409);
    const inside = await call("POST", "/bookings", { roomId: room.id, start: "2031-04-11", end: "2031-04-12" });
    assert.equal(inside.status, 409);
    const touching = await call("POST", "/bookings", { roomId: room.id, start: "2031-04-15", end: "2031-04-16" });
    assert.equal(touching.status, 201);
    const before = await call("POST", "/bookings", { roomId: room.id, start: "2031-04-01", end: "2031-04-10" });
    assert.equal(before.status, 201);
    const elsewhere = await call("POST", "/bookings", { roomId: other.id, start: "2031-04-10", end: "2031-04-15" });
    assert.equal(elsewhere.status, 201);
    const list = await call("GET", `/rooms/${room.id}/bookings`);
    assert.equal(list.body.length, 3);
  });

  test("cancel frees the dates; cancelling twice is 409", async () => {
    const room = await newRoom();
    const b = await call("POST", "/bookings", { roomId: room.id, start: "2031-05-01", end: "2031-05-05" });
    const cancelled = await call("POST", `/bookings/${b.body.id}/cancel`);
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.status, "cancelled");
    assert.equal((await call("GET", `/bookings/${b.body.id}`)).body.status, "cancelled");
    assert.equal((await call("POST", `/bookings/${b.body.id}/cancel`)).status, 409);
    const again = await call("POST", "/bookings", { roomId: room.id, start: "2031-05-01", end: "2031-05-05" });
    assert.equal(again.status, 201);
  });

  test("unknown booking is 404; no change or delete", async () => {
    assert.equal((await call("GET", "/bookings/nope")).status, 404);
    assert.equal((await call("POST", "/bookings/nope/cancel")).status, 404);
    const room = await newRoom();
    const b = await call("POST", "/bookings", { roomId: room.id, start: "2031-06-01", end: "2031-06-05" });
    assert.equal((await call("DELETE", `/bookings/${b.body.id}`)).status, 404);
    assert.equal((await call("PATCH", `/bookings/${b.body.id}`, { status: "cancelled" })).status, 404);
  });

  test("concurrent overlapping creates store only one", async () => {
    const room = await newRoom();
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        call("POST", "/bookings", { roomId: room.id, start: "2031-07-01", end: "2031-07-05" }),
      ),
    );
    assert.equal(results.filter((r) => r.status === 201).length, 1);
    assert.equal(results.filter((r) => r.status === 409).length, 4);
  });
});

describe("misc", () => {
  test("/ redirects to /ui/ and unknown routes are JSON 404", async () => {
    const res = await call("GET", "/");
    assert.ok(res.status >= 300 && res.status < 400);
    assert.equal(res.headers.get("location"), "/ui/");
    const missing = await call("GET", "/nothing-here");
    assert.equal(missing.status, 404);
    assert.equal(typeof missing.body.error, "string");
  });

  test("serves the built UI under /ui/ with index.html for client routes", { skip: !existsSync("dist/web/index.html") }, async () => {
    for (const path of ["/ui/", "/ui/rooms", "/ui/bookings/new", "/ui/rooms/abc"]) {
      const res = await fetch(base + path);
      assert.equal(res.status, 200, path);
      assert.match(await res.text(), /<div id="root">/);
    }
    const missing = await fetch(base + "/ui/assets/missing.js");
    assert.equal(missing.status, 404);
  });

  test("malformed JSON is 400", async () => {
    const res = await fetch(base + "/rooms", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{oops",
    });
    assert.equal(res.status, 400);
    assert.equal(typeof (await res.json()).error, "string");
  });
});
