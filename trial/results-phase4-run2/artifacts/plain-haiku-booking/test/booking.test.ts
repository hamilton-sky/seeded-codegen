import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { openDatabase } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

type Call = (method: string, path: string, body?: unknown) => Promise<{ status: number; body: any }>;

async function withServer(run: (call: Call) => Promise<void>): Promise<void> {
  const db = await openDatabase();
  const server = createApp(db).listen(0);
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  const base = `http://127.0.0.1:${port}`;
  const call: Call = async (method, path, body) => {
    const res = await fetch(base + path, {
      method,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : undefined };
  };
  try {
    await run(call);
  } finally {
    server.close();
    await db.$client.close();
  }
}

test("rooms: add, list, look up, validate", async () => {
  await withServer(async (call) => {
    const created = await call("POST", "/rooms", { name: "Blue" });
    assert.equal(created.status, 201);
    assert.equal(created.body.name, "Blue");
    const id = created.body.id as string;

    assert.equal((await call("GET", "/rooms")).body.length, 1);
    assert.equal((await call("GET", `/rooms/${id}`)).status, 200);
    assert.equal((await call("GET", "/rooms/nope")).status, 404);
    assert.equal((await call("POST", "/rooms", {})).status, 400);
    assert.equal((await call("POST", "/rooms", { name: "" })).status, 400);
  });
});

test("rooms: delete is refused while a booking exists, cancelled or not", async () => {
  await withServer(async (call) => {
    const room = (await call("POST", "/rooms", { name: "Green" })).body.id as string;
    const booking = await call("POST", "/bookings", { roomId: room, start: "2031-04-10", end: "2031-04-12" });
    assert.equal(booking.status, 201);

    assert.equal((await call("DELETE", `/rooms/${room}`)).status, 409);
    await call("POST", `/bookings/${booking.body.id}/cancel`);
    assert.equal((await call("DELETE", `/rooms/${room}`)).status, 409);

    const empty = (await call("POST", "/rooms", { name: "Empty" })).body.id as string;
    const del = await call("DELETE", `/rooms/${empty}`);
    assert.equal(del.status, 204);
    assert.equal(del.body, undefined);
  });
});

test("bookings: create, validate, overlap and adjacency", async () => {
  await withServer(async (call) => {
    const room = (await call("POST", "/rooms", { name: "Red" })).body.id as string;
    const other = (await call("POST", "/rooms", { name: "Yellow" })).body.id as string;

    const first = await call("POST", "/bookings", {
      roomId: room,
      start: "2031-04-10",
      end: "2031-04-15",
      status: "cancelled",
    });
    assert.equal(first.status, 201);
    assert.equal(first.body.status, "active");

    // Overlaps the first booking.
    assert.equal(
      (await call("POST", "/bookings", { roomId: room, start: "2031-04-14", end: "2031-04-20" })).status,
      409,
    );
    // Starts on the day the first one ends: no overlap.
    assert.equal(
      (await call("POST", "/bookings", { roomId: room, start: "2031-04-15", end: "2031-04-18" })).status,
      201,
    );
    // Another room is not affected.
    assert.equal(
      (await call("POST", "/bookings", { roomId: other, start: "2031-04-10", end: "2031-04-15" })).status,
      201,
    );

    // Bad input.
    assert.equal((await call("POST", "/bookings", { roomId: room, start: "2031-04-10", end: "2031-04-10" })).status, 400);
    assert.equal((await call("POST", "/bookings", { roomId: room, start: "2031-02-30", end: "2031-03-01" })).status, 400);
    assert.equal((await call("POST", "/bookings", { roomId: room, start: "10/04/2031", end: "2031-04-12" })).status, 400);
    assert.equal((await call("POST", "/bookings", { roomId: "nope", start: "2031-04-10", end: "2031-04-12" })).status, 400);

    assert.equal((await call("GET", "/rooms/nope/bookings")).status, 404);
    assert.equal((await call("GET", `/rooms/${room}/bookings`)).body.length, 2);
    assert.equal((await call("GET", "/bookings/nope")).status, 404);
  });
});

test("bookings: cancel frees the dates; double cancel is a conflict", async () => {
  await withServer(async (call) => {
    const room = (await call("POST", "/rooms", { name: "Grey" })).body.id as string;
    const id = (await call("POST", "/bookings", { roomId: room, start: "2031-05-01", end: "2031-05-05" })).body.id as string;

    const cancelled = await call("POST", `/bookings/${id}/cancel`);
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.status, "cancelled");
    assert.equal((await call("GET", `/bookings/${id}`)).body.status, "cancelled");
    assert.equal((await call("POST", `/bookings/${id}/cancel`)).status, 409);
    assert.equal((await call("POST", "/bookings/nope/cancel")).status, 404);

    assert.equal(
      (await call("POST", "/bookings", { roomId: room, start: "2031-05-02", end: "2031-05-03" })).status,
      201,
    );
  });
});

test("unknown routes answer JSON 404", async () => {
  await withServer(async (call) => {
    const res = await call("GET", "/nothing-here");
    assert.equal(res.status, 404);
    assert.equal(typeof res.body.error, "string");
  });
});
