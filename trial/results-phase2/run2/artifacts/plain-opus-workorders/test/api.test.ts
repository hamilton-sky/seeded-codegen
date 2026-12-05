import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDb } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base = "";

before(async () => {
  const { db } = await openDb();
  server = createApp(db).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

type Who = { id: string; role?: string } | null;
const sup: Who = { id: "sam", role: "supervisor" };
const tech: Who = { id: "tia", role: "technician" };
const tech2: Who = { id: "tom", role: "technician" };
const rep: Who = { id: "rae" };

async function call(method: string, path: string, who: Who, body?: unknown) {
  const headers: Record<string, string> = {};
  if (who) {
    headers["x-user-id"] = who.id;
    if (who.role) headers["x-user-role"] = who.role;
  }
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

test("locations: create, unique names, floor range, supervisor-only change", async () => {
  assert.equal((await call("POST", "/locations", null, { name: "Lab A", floor: 1 })).status, 401);
  const a = await call("POST", "/locations", rep, { name: "Lab A", floor: 1 });
  assert.equal(a.status, 201);
  assert.equal(a.body.openCount, 0);
  assert.equal((await call("POST", "/locations", rep, { name: "Lab A", floor: 2 })).status, 409);
  assert.equal((await call("POST", "/locations", rep, { name: "Deep", floor: -4 })).status, 400);
  assert.equal((await call("POST", "/locations", rep, { name: "High", floor: 41 })).status, 400);
  assert.equal((await call("PATCH", `/locations/${a.body.id}`, rep, { floor: 2 })).status, 403);
  const p = await call("PATCH", `/locations/${a.body.id}`, sup, { floor: 2 });
  assert.equal(p.status, 200);
  assert.equal(p.body.floor, 2);
  assert.equal((await call("GET", "/locations/nope", null)).status, 404);
});

test("work order lifecycle", async () => {
  const loc = await call("POST", "/locations", rep, { name: "Boiler room", floor: -2 });
  const wo = await call("POST", "/work-orders", rep, {
    locationId: loc.body.id,
    title: "Boiler leaking",
    status: "done",
    number: "X",
  });
  assert.equal(wo.status, 201);
  assert.match(wo.body.number, /^WO-\d{5}$/);
  assert.equal(wo.body.status, "reported");
  assert.equal(wo.body.priority, "normal");
  assert.equal(wo.body.reportedBy, "rae");
  assert.equal(
    new Date(wo.body.dueBy).getTime() - new Date(wo.body.createdAt).getTime(),
    3 * 24 * 3600 * 1000,
  );
  const id = wo.body.id;
  assert.equal((await call("POST", "/work-orders", rep, { locationId: "nope", title: "Something" })).status, 400);
  assert.equal((await call("POST", "/work-orders", rep, { locationId: loc.body.id, title: "abc" })).status, 400);

  assert.equal((await call("PATCH", `/work-orders/${id}`, rep, { priority: "urgent" })).status, 403);
  const up = await call("PATCH", `/work-orders/${id}`, sup, { priority: "urgent" });
  assert.equal(up.status, 200);
  assert.equal(new Date(up.body.dueBy).getTime() - new Date(up.body.createdAt).getTime(), 4 * 3600 * 1000);

  assert.equal((await call("POST", `/work-orders/${id}/start`, tech, undefined)).status, 409);
  const taken = await call("POST", `/work-orders/${id}/take`, tech);
  assert.equal(taken.body.status, "assigned");
  assert.equal(taken.body.assigneeId, "tia");
  assert.equal((await call("POST", `/work-orders/${id}/start`, tech2)).status, 403);
  assert.equal((await call("POST", `/work-orders/${id}/cancel`, rep)).status, 409);
  assert.equal((await call("POST", `/work-orders/${id}/start`, tech)).body.status, "in-progress");
  assert.equal((await call("PATCH", `/work-orders/${id}`, rep, { title: "Boiler still leaking" })).status, 409);
  assert.equal((await call("POST", `/work-orders/${id}/hold`, tech)).body.status, "on-hold");
  assert.equal((await call("POST", `/work-orders/${id}/resume`, tech)).body.status, "in-progress");

  const c = await call("POST", "/comments", rep, { workOrderId: id, body: "Thanks!" });
  assert.equal(c.status, 201);
  assert.equal(c.body.authorId, "rae");
  assert.equal((await call("DELETE", `/comments/${c.body.id}`, tech)).status, 403);

  const done = await call("POST", `/work-orders/${id}/finish`, tech);
  assert.equal(done.body.status, "done");
  assert.ok(done.body.closedAt);
  assert.equal(done.body.commentCount, 1);
  assert.equal((await call("POST", `/work-orders/${id}/cancel`, sup)).status, 409);
  assert.equal((await call("POST", "/comments", rep, { workOrderId: id, body: "late" })).status, 409);

  const list = await call("GET", "/work-orders?assigneeId=me&status=done", tech);
  assert.equal(list.body.total, 1);
  assert.equal((await call("GET", `/work-orders/nope/comments`, null)).status, 404);
  assert.equal((await call("DELETE", `/locations/${loc.body.id}`, sup)).status, 409);
  assert.equal((await call("DELETE", `/work-orders/${id}`, sup)).status, 204);
  assert.equal((await call("GET", `/comments/${c.body.id}`, null)).status, 404);
});

test("serves the UI and JSON errors", async () => {
  const root = await fetch(base + "/", { redirect: "manual" });
  assert.equal(root.status, 302);
  assert.equal(root.headers.get("location"), "/ui/");
  const page = await fetch(base + "/ui/work-orders/new");
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-type") ?? "", /html|json/);
  const missing = await fetch(base + "/nowhere");
  assert.equal(missing.status, 404);
  assert.ok((await missing.json()).error);
  const badJson = await fetch(base + "/locations", {
    method: "POST",
    headers: { "content-type": "application/json", "x-user-id": "rae" },
    body: "{oops",
  });
  assert.equal(badJson.status, 400);
  assert.equal((await call("POST", "/locations", rep, { name: "Str", floor: "3" })).status, 400);
});

test("list filters, search and paging", async () => {
  const loc = await call("POST", "/locations", rep, { name: "Library", floor: 3 });
  const titles = ["Flickering light", "Broken chair leg", "Window will not close"];
  const prios = ["low", "urgent", "normal"];
  for (let i = 0; i < 3; i++) {
    const r = await call("POST", "/work-orders", rep, { locationId: loc.body.id, title: titles[i], priority: prios[i], details: i === 2 ? "draughty in winter" : undefined });
    assert.equal(r.status, 201);
  }
  const all = await call("GET", `/work-orders?locationId=${loc.body.id}`, null);
  assert.equal(all.body.total, 3);
  assert.deepEqual(all.body.items.map((w: { priority: string }) => w.priority), ["urgent", "normal", "low"]);
  const s = await call("GET", "/work-orders?q=DRAUGHTY", null);
  assert.equal(s.body.total, 1);
  const p = await call("GET", `/work-orders?locationId=${loc.body.id}&limit=1&offset=1`, null);
  assert.equal(p.body.items.length, 1);
  assert.equal(p.body.total, 3);
  const soon = new Date(Date.now() + 5 * 3600 * 1000).toISOString();
  const due = await call("GET", `/work-orders?locationId=${loc.body.id}&dueBy.lt=${soon}`, null);
  assert.equal(due.body.total, 1);
  assert.equal((await call("GET", "/work-orders?dueBy.gte=garbage", null)).status, 400);
  const l = await call("GET", `/locations/${loc.body.id}`, null);
  assert.equal(l.body.openCount, 3);
});

test("photo upload must be an image", async () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const fd = new FormData();
  fd.append("file", new Blob([png], { type: "image/png" }), "a.png");
  const ok = await fetch(base + "/files", { method: "POST", body: fd, headers: { "x-user-id": "rae" } });
  assert.equal(ok.status, 201);
  const fd2 = new FormData();
  fd2.append("file", new Blob(["hello"], { type: "text/plain" }), "a.txt");
  const bad = await fetch(base + "/files", { method: "POST", body: fd2, headers: { "x-user-id": "rae" } });
  assert.equal(bad.status, 400);
  assert.ok((await bad.json()).error);
});
