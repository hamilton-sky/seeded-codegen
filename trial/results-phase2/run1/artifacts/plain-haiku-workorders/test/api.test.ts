import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDatabase } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base = "";

const SUP = { "x-user-id": "dana", "x-user-role": "supervisor" };
const TECH = { "x-user-id": "tom", "x-user-role": "technician" };
const TECH2 = { "x-user-id": "ines", "x-user-role": "technician" };
const REPORTER = { "x-user-id": "rita" };

async function call(method: string, path: string, headers: Record<string, string> = {}, body?: unknown) {
  const init: RequestInit = { method, headers: { ...headers } };
  if (body !== undefined) {
    (init.headers as Record<string, string>)["content-type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const res = await fetch(base + path, init);
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

before(async () => {
  const { db } = await openDatabase();
  const app = createApp(db);
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  const { port } = server.address() as AddressInfo;
  base = `http://127.0.0.1:${port}`;
});

after(() => {
  server.close();
});

test("locations: create, list with open counts, name uniqueness, floor range, sign-in and role", async () => {
  const none = await call("POST", "/locations", {}, { name: "Hall A", floor: 1 });
  assert.equal(none.status, 401);

  const created = await call("POST", "/locations", REPORTER, { name: "Hall A", floor: 1 });
  assert.equal(created.status, 201);
  assert.equal(created.body.openCount, 0);

  const dup = await call("POST", "/locations", REPORTER, { name: "Hall A", floor: 2 });
  assert.equal(dup.status, 409);

  const low = await call("POST", "/locations", REPORTER, { name: "Vault", floor: -4 });
  assert.equal(low.status, 400);
  assert.ok(low.body.error);

  const denied = await call("PATCH", `/locations/${created.body.id}`, REPORTER, { floor: 2 });
  assert.equal(denied.status, 403);

  const unknown = await call("GET", "/locations/nope");
  assert.equal(unknown.status, 404);
  assert.ok(unknown.body.error);
});

test("work orders: numbering, due times, the take-start-hold-resume-finish lifecycle, and the closed state", async () => {
  const loc = await call("POST", "/locations", REPORTER, { name: "Library", floor: 0 });
  const before = Date.now();
  const made = await call("POST", "/work-orders", REPORTER, {
    locationId: loc.body.id,
    title: "Leaking pipe",
    priority: "urgent",
    status: "done",
    number: "WO-99999",
  });
  assert.equal(made.status, 201);
  assert.match(made.body.number, /^WO-\d{5}$/);
  assert.equal(made.body.status, "reported");
  assert.equal(made.body.priority, "urgent");
  assert.equal(made.body.reportedBy, "rita");
  assert.equal(made.body.assigneeId, null);
  assert.equal(made.body.closedAt, null);
  const due = Date.parse(made.body.dueBy) - Date.parse(made.body.createdAt);
  assert.equal(due, 4 * 3600_000);
  assert.ok(Date.parse(made.body.createdAt) >= before - 1000);

  const id = made.body.id;
  const notMine = await call("POST", `/work-orders/${id}/start`, TECH);
  assert.equal(notMine.status, 403);

  const taken = await call("POST", `/work-orders/${id}/take`, TECH);
  assert.equal(taken.status, 200);
  assert.equal(taken.body.status, "assigned");
  assert.equal(taken.body.assigneeId, "tom");

  const stolen = await call("POST", `/work-orders/${id}/take`, TECH2);
  assert.equal(stolen.status, 409);

  const otherStarts = await call("POST", `/work-orders/${id}/start`, TECH2);
  assert.equal(otherStarts.status, 403);

  const started = await call("POST", `/work-orders/${id}/start`, TECH);
  assert.equal(started.body.status, "in-progress");

  const held = await call("POST", `/work-orders/${id}/hold`, TECH);
  assert.equal(held.body.status, "on-hold");

  const resumed = await call("POST", `/work-orders/${id}/resume`, TECH);
  assert.equal(resumed.body.status, "in-progress");

  const finished = await call("POST", `/work-orders/${id}/finish`, TECH);
  assert.equal(finished.status, 200);
  assert.equal(finished.body.status, "done");
  assert.ok(finished.body.closedAt);

  const after = await call("POST", `/work-orders/${id}/cancel`, SUP);
  assert.equal(after.status, 409);

  const edit = await call("PATCH", `/work-orders/${id}`, REPORTER, { title: "Pipe again" });
  assert.equal(edit.status, 409);

  const locAfter = await call("GET", `/locations/${loc.body.id}`);
  assert.equal(locAfter.body.openCount, 0);

  const removeLoc = await call("DELETE", `/locations/${loc.body.id}`, SUP);
  assert.equal(removeLoc.status, 409);
});

test("work orders: priority changes by a supervisor recompute the due time; reporter cancels only while untaken", async () => {
  const loc = await call("POST", "/locations", REPORTER, { name: "Gym", floor: 1 });
  const made = await call("POST", "/work-orders", REPORTER, { locationId: loc.body.id, title: "Broken lock", priority: "low" });
  assert.equal(made.status, 201);
  const id = made.body.id;
  assert.equal(Date.parse(made.body.dueBy) - Date.parse(made.body.createdAt), 10 * 24 * 3600_000);

  const reporterPriority = await call("PATCH", `/work-orders/${id}`, REPORTER, { priority: "urgent" });
  assert.equal(reporterPriority.status, 403);

  const bumped = await call("PATCH", `/work-orders/${id}`, SUP, { priority: "urgent" });
  assert.equal(bumped.status, 200);
  assert.equal(Date.parse(bumped.body.dueBy) - Date.parse(bumped.body.createdAt), 4 * 3600_000);

  const stranger = await call("POST", `/work-orders/${id}/cancel`, { "x-user-id": "mallory" });
  assert.equal(stranger.status, 403);

  const cancelled = await call("POST", `/work-orders/${id}/cancel`, REPORTER);
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.status, "cancelled");
});

test("work orders: search words, filters, paging and due-time order", async () => {
  const loc = await call("POST", "/locations", REPORTER, { name: "Annex", floor: 3 });
  const titles = ["Ceiling tile fell", "Flickering light in corridor", "Sticky door hinge"];
  for (const title of titles) {
    const r = await call("POST", "/work-orders", REPORTER, { locationId: loc.body.id, title, details: "needs a look" });
    assert.equal(r.status, 201);
  }
  const search = await call("GET", "/work-orders?q=light%20corridor&limit=10");
  assert.equal(search.status, 200);
  assert.equal(search.body.total, 1);
  assert.equal(search.body.items[0].title, "Flickering light in corridor");

  const byLoc = await call("GET", `/work-orders?locationId=${loc.body.id}&limit=2`);
  assert.equal(byLoc.body.total, 3);
  assert.equal(byLoc.body.items.length, 2);
  const dues = byLoc.body.items.map((i: { dueBy: string }) => Date.parse(i.dueBy));
  assert.ok(dues[0] <= dues[1]);

  const mine = await call("GET", "/work-orders?assigneeId=me", {});
  assert.equal(mine.status, 401);

  const badStatus = await call("GET", "/work-orders?status=nope");
  assert.equal(badStatus.status, 400);
});

test("comments: add to an open work order, only the author or a supervisor removes one", async () => {
  const loc = await call("POST", "/locations", REPORTER, { name: "Court", floor: 2 });
  const made = await call("POST", "/work-orders", REPORTER, { locationId: loc.body.id, title: "Net torn badly" });
  const woId = made.body.id;

  const added = await call("POST", "/comments", TECH, { workOrderId: woId, body: "Parts on order" });
  assert.equal(added.status, 201);
  assert.equal(added.body.authorId, "tom");

  const list = await call("GET", `/work-orders/${woId}/comments`);
  assert.equal(list.status, 200);
  assert.equal(list.body.length, 1);

  const withCount = await call("GET", `/work-orders/${woId}`);
  assert.equal(withCount.body.commentCount, 1);

  const other = await call("DELETE", `/comments/${added.body.id}`, REPORTER);
  assert.equal(other.status, 403);

  const gone = await call("DELETE", `/comments/${added.body.id}`, SUP);
  assert.equal(gone.status, 204);

  const missing = await call("GET", "/work-orders/nope/comments");
  assert.equal(missing.status, 404);
});

test("photos: upload an image and attach it; refuse a non-image", async () => {
  const form = new FormData();
  form.append("file", new Blob(["not really a picture"], { type: "text/plain" }), "notes.txt");
  const bad = await fetch(`${base}/files`, { method: "POST", headers: REPORTER, body: form });
  assert.equal(bad.status, 400);

  const pic = new FormData();
  pic.append("file", new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" }), "leak.png");
  const up = await fetch(`${base}/files`, { method: "POST", headers: REPORTER, body: pic });
  assert.equal(up.status, 201);
  const { id } = (await up.json()) as { id: string };

  const loc = await call("POST", "/locations", REPORTER, { name: "Pool", floor: 0 });
  const withPhoto = await call("POST", "/work-orders", REPORTER, { locationId: loc.body.id, title: "Pool leak", photo: id });
  assert.equal(withPhoto.status, 201);
  assert.equal(withPhoto.body.photo, id);

  const unknown = await call("POST", "/work-orders", REPORTER, { locationId: loc.body.id, title: "Pool leak two", photo: "nope" });
  assert.equal(unknown.status, 400);
});
