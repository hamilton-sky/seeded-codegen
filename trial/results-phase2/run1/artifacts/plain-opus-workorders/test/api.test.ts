import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base = "";
let close: () => Promise<void>;

before(async () => {
  const { db, client } = await openDb();
  server = createApp(db).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = async () => {
    server.close();
    await client.close();
  };
});
after(async () => close());

type Who = { user?: string; role?: string };
async function call(method: string, path: string, body?: unknown, who: Who = {}) {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (who.user) headers["x-user-id"] = who.user;
  if (who.role) headers["x-user-role"] = who.role;
  const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null };
}

const sup = { user: "sam", role: "supervisor" };
const tech = { user: "tia", role: "technician" };
const tech2 = { user: "tom", role: "technician" };
const ann = { user: "ann" };

test("locations: create, unique names, floor range, open count, delete rules", async () => {
  const a = await call("POST", "/locations", { name: "Library L1", floor: 1 }, ann);
  assert.equal(a.status, 201);
  assert.equal(a.json.openCount, 0);
  assert.equal((await call("POST", "/locations", { name: "Library L1", floor: 2 }, ann)).status, 409);
  assert.equal((await call("POST", "/locations", { name: "Deep", floor: -4 }, ann)).status, 400);
  assert.equal((await call("POST", "/locations", { name: "High", floor: 41 }, ann)).status, 400);
  assert.equal((await call("PATCH", `/locations/${a.json.id}`, { floor: 2 }, tech)).status, 403);
  assert.equal((await call("PATCH", `/locations/${a.json.id}`, { floor: 2 })).status, 401);
  const p = await call("PATCH", `/locations/${a.json.id}`, { floor: 2 }, sup);
  assert.equal(p.json.floor, 2);
  assert.equal((await call("GET", "/locations/nope")).status, 404);

  const wo = await call("POST", "/work-orders", { locationId: a.json.id, title: "Leaking tap" }, ann);
  assert.equal(wo.status, 201);
  assert.equal((await call("GET", `/locations/${a.json.id}`)).json.openCount, 1);
  const del = await call("DELETE", `/locations/${a.json.id}`, undefined, sup);
  assert.equal(del.status, 409);
  assert.ok(del.json.error);
});

test("work orders: numbering, due times, lifecycle and permissions", async () => {
  const loc = (await call("POST", "/locations", { name: "Gym", floor: -1 }, ann)).json;
  assert.equal((await call("POST", "/work-orders", { locationId: loc.id, title: "Broken light" })).status, 401);
  assert.equal((await call("POST", "/work-orders", { locationId: loc.id, title: "abc" }, ann)).status, 400);
  assert.equal((await call("POST", "/work-orders", { locationId: "nope", title: "Broken light" }, ann)).status, 400);

  const w = (await call("POST", "/work-orders", { locationId: loc.id, title: "Broken light", priority: "urgent", status: "done", number: "X" }, ann)).json;
  assert.match(w.number, /^WO-\d{5}$/);
  assert.equal(w.status, "reported");
  assert.equal(w.assigneeId, null);
  assert.equal(w.reportedBy, "ann");
  assert.equal(new Date(w.dueBy).getTime() - new Date(w.createdAt).getTime(), 4 * 3600 * 1000);

  assert.equal((await call("PATCH", `/work-orders/${w.id}`, { priority: "low" }, ann)).status, 403);
  const low = (await call("PATCH", `/work-orders/${w.id}`, { priority: "low" }, sup)).json;
  assert.equal(new Date(low.dueBy).getTime() - new Date(low.createdAt).getTime(), 10 * 86400 * 1000);

  assert.equal((await call("POST", `/work-orders/${w.id}/start`, undefined, tech)).status, 409);
  const taken = await call("POST", `/work-orders/${w.id}/take`, undefined, tech);
  assert.equal(taken.json.status, "assigned");
  assert.equal(taken.json.assigneeId, "tia");
  assert.equal((await call("POST", `/work-orders/${w.id}/cancel`, undefined, ann)).status, 409);
  assert.equal((await call("POST", `/work-orders/${w.id}/start`, undefined, tech2)).status, 403);
  const rel = await call("POST", `/work-orders/${w.id}/release`, undefined, tech);
  assert.equal(rel.json.status, "reported");
  assert.equal(rel.json.assigneeId, null);
  await call("POST", `/work-orders/${w.id}/take`, undefined, tech);
  assert.equal((await call("POST", `/work-orders/${w.id}/start`, undefined, tech)).json.status, "in-progress");
  assert.equal((await call("PATCH", `/work-orders/${w.id}`, { title: "Broken lights" }, ann)).status, 409);
  assert.equal((await call("POST", `/work-orders/${w.id}/hold`, undefined, tech)).json.status, "on-hold");
  assert.equal((await call("POST", `/work-orders/${w.id}/resume`, undefined, tech)).json.status, "in-progress");
  const fin = await call("POST", `/work-orders/${w.id}/finish`, undefined, tech);
  assert.equal(fin.json.status, "done");
  assert.ok(fin.json.closedAt);
  assert.equal((await call("POST", `/work-orders/${w.id}/cancel`, undefined, sup)).status, 409);
  assert.equal((await call("POST", "/comments", { workOrderId: w.id, body: "late" }, ann)).status, 409);
});

test("comments, search, filters and paging", async () => {
  const loc = (await call("POST", "/locations", { name: "Lab 3", floor: 3 }, ann)).json;
  const a = (await call("POST", "/work-orders", { locationId: loc.id, title: "Fume hood alarm", details: "beeping loudly" }, ann)).json;
  const b = (await call("POST", "/work-orders", { locationId: loc.id, title: "Door sticks", priority: "urgent" }, ann)).json;
  const c = await call("POST", "/comments", { workOrderId: a.id, body: "On it" }, tech);
  assert.equal(c.status, 201);
  assert.equal(c.json.authorId, "tia");
  assert.equal((await call("GET", `/work-orders/${a.id}`)).json.commentCount, 1);
  assert.equal((await call("DELETE", `/comments/${c.json.id}`, undefined, ann)).status, 403);
  assert.equal((await call("GET", "/work-orders/nope/comments")).status, 404);

  const s = (await call("GET", "/work-orders?q=beeping")).json;
  assert.deepEqual(s.items.map((x: { id: string }) => x.id), [a.id]);
  const f = (await call("GET", `/work-orders?locationId=${loc.id}`)).json;
  assert.equal(f.total, 2);
  assert.equal(f.items[0].id, b.id);
  const page = (await call("GET", `/work-orders?locationId=${loc.id}&limit=1&offset=1`)).json;
  assert.equal(page.items.length, 1);
  assert.equal(page.items[0].id, a.id);
  const range = (await call("GET", `/work-orders?locationId=${loc.id}&dueBy.lt=${encodeURIComponent(new Date(Date.now() + 86400000).toISOString())}`)).json;
  assert.equal(range.total, 1);

  await call("POST", `/work-orders/${a.id}/take`, undefined, tech2);
  const mine = (await call("GET", "/work-orders?assigneeId=me", undefined, tech2)).json;
  assert.ok(mine.items.every((x: { assigneeId: string }) => x.assigneeId === "tom"));

  assert.equal((await call("DELETE", `/work-orders/${a.id}`, undefined, ann)).status, 403);
  assert.equal((await call("DELETE", `/work-orders/${a.id}`, undefined, sup)).status, 204);
  assert.equal((await call("GET", `/comments/${c.json.id}`)).status, 404);
});

test("uploads must be images", async () => {
  const png = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a5f6c8e90000000049454e44ae426082", "hex");
  const ok = new FormData();
  ok.append("file", new Blob([png], { type: "image/png" }), "dot.png");
  const r1 = await fetch(base + "/files", { method: "POST", body: ok, headers: { "x-user-id": "ann" } });
  assert.equal(r1.status, 201);
  const { id } = (await r1.json()) as { id: string };
  const bad = new FormData();
  bad.append("file", new Blob(["hello"], { type: "text/plain" }), "a.txt");
  const r2 = await fetch(base + "/files", { method: "POST", body: bad, headers: { "x-user-id": "ann" } });
  assert.equal(r2.status, 400);

  const loc = (await call("POST", "/locations", { name: "Atrium", floor: 0 }, ann)).json;
  const w = await call("POST", "/work-orders", { locationId: loc.id, title: "Cracked tile", photo: id }, ann);
  assert.equal(w.json.photo, id);
  assert.equal((await call("POST", "/work-orders", { locationId: loc.id, title: "Cracked tile", photo: "nope" }, ann)).status, 400);
});
