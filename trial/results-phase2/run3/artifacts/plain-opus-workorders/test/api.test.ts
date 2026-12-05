import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDb } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base = "";
let closeDb: () => Promise<void> = async () => {};

before(async () => {
  const { db, client } = await openDb();
  closeDb = () => client.close();
  server = createApp(db).listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await closeDb();
});

type Who = { id?: string; role?: string };

async function call(method: string, path: string, who: Who = {}, body?: unknown) {
  const headers: Record<string, string> = {};
  if (who.id) headers["x-user-id"] = who.id;
  if (who.role) headers["x-user-role"] = who.role;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(base + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const data: any = text ? JSON.parse(text) : null;
  return { status: res.status, data };
}

const ann = { id: "ann" };
const tom = { id: "tom", role: "technician" };
const tia = { id: "tia", role: "technician" };
const sue = { id: "sue", role: "supervisor" };

test("locations: create, unique names, floor range, delete rules", async () => {
  assert.equal((await call("POST", "/locations", {}, { name: "Hall A", floor: 1 })).status, 401);
  const a = await call("POST", "/locations", ann, { name: "Hall A", floor: 1 });
  assert.equal(a.status, 201);
  assert.equal(a.data.openCount, 0);
  assert.equal((await call("POST", "/locations", ann, { name: "Hall A", floor: 2 })).status, 409);
  assert.equal((await call("POST", "/locations", ann, { name: "Deep", floor: -4 })).status, 400);
  assert.equal((await call("POST", "/locations", ann, { name: "Top", floor: 41 })).status, 400);
  assert.equal((await call("PATCH", `/locations/${a.data.id}`, ann, { floor: 3 })).status, 403);
  const p = await call("PATCH", `/locations/${a.data.id}`, sue, { floor: 3 });
  assert.equal(p.status, 200);
  assert.equal(p.data.floor, 3);
  assert.equal((await call("GET", "/locations/nope")).status, 404);
});

test("work orders: numbering, due times, moves and permissions", async () => {
  const loc = await call("POST", "/locations", ann, { name: "Lab 2", floor: -3 });
  const bad = await call("POST", "/work-orders", ann, { locationId: "nope", title: "Leaking tap" });
  assert.equal(bad.status, 400);
  assert.equal((await call("POST", "/work-orders", ann, { locationId: loc.data.id, title: "abc" })).status, 400);

  const wo = await call("POST", "/work-orders", ann, {
    locationId: loc.data.id,
    title: "Leaking tap",
    priority: "urgent",
    status: "done",
    number: "X",
  });
  assert.equal(wo.status, 201);
  assert.match(wo.data.number, /^WO-\d{5}$/);
  assert.equal(wo.data.status, "reported");
  assert.equal(wo.data.reportedBy, "ann");
  assert.equal(wo.data.assigneeId, null);
  const due = Date.parse(wo.data.dueBy) - Date.parse(wo.data.createdAt);
  assert.equal(due, 4 * 3600_000);

  const id = wo.data.id;
  assert.equal((await call("PATCH", `/work-orders/${id}`, ann, { priority: "low" })).status, 403);
  const low = await call("PATCH", `/work-orders/${id}`, sue, { priority: "low" });
  assert.equal(Date.parse(low.data.dueBy) - Date.parse(low.data.createdAt), 240 * 3600_000);

  assert.equal((await call("POST", `/work-orders/${id}/take`, ann)).status, 403);
  assert.equal((await call("POST", `/work-orders/${id}/start`, tom)).status, 409);
  const taken = await call("POST", `/work-orders/${id}/take`, tom);
  assert.equal(taken.status, 200);
  assert.equal(taken.data.assigneeId, "tom");
  assert.equal((await call("POST", `/work-orders/${id}/cancel`, ann)).status, 409);
  assert.equal((await call("POST", `/work-orders/${id}/start`, tia)).status, 403);
  assert.equal((await call("POST", `/work-orders/${id}/start`, tom)).data.status, "in-progress");
  assert.equal((await call("PATCH", `/work-orders/${id}`, ann, { title: "Changed title" })).status, 409);
  assert.equal((await call("POST", `/work-orders/${id}/hold`, tom)).data.status, "on-hold");
  assert.equal((await call("POST", `/work-orders/${id}/resume`, tom)).data.status, "in-progress");

  const c = await call("POST", "/comments", tia, { workOrderId: id, body: "Part ordered" });
  assert.equal(c.status, 201);
  assert.equal(c.data.authorId, "tia");
  assert.equal((await call("DELETE", `/comments/${c.data.id}`, tom)).status, 403);

  const done = await call("POST", `/work-orders/${id}/finish`, tom);
  assert.equal(done.data.status, "done");
  assert.ok(done.data.closedAt);
  assert.equal(done.data.commentCount, 1);
  assert.equal((await call("POST", `/work-orders/${id}/cancel`, sue)).status, 409);
  assert.equal((await call("POST", "/comments", tia, { workOrderId: id, body: "late" })).status, 409);

  const mine = await call("GET", "/work-orders?assigneeId=me&q=leaking", tom);
  assert.equal(mine.data.total, 1);
  assert.equal((await call("GET", `/work-orders/nope/comments`)).status, 404);
  assert.equal((await call("DELETE", `/locations/${loc.data.id}`, sue)).status, 409);
  assert.equal((await call("DELETE", `/work-orders/${id}`, sue)).status, 204);
  assert.equal((await call("GET", `/comments/${c.data.id}`)).status, 404);
  assert.equal((await call("DELETE", `/locations/${loc.data.id}`, sue)).status, 204);
});

test("files: images upload and attach, other files refused as photos", async () => {
  const loc = await call("POST", "/locations", ann, { name: "Gym", floor: 0 });
  const upload = async (name: string, type: string, bytes: Buffer) => {
    const form = new FormData();
    form.append("file", new Blob([bytes], { type }), name);
    const res = await fetch(base + "/files", { method: "POST", headers: { "x-user-id": "ann" }, body: form });
    return { status: res.status, data: (await res.json()) as { id: string } };
  };
  const png = await upload("a.png", "image/png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]));
  assert.equal(png.status, 201);
  const txt = await upload("a.txt", "text/plain", Buffer.from("hello"));
  assert.equal(txt.status, 201);
  const ok = await call("POST", "/work-orders", ann, { locationId: loc.data.id, title: "Broken window", photo: png.data.id });
  assert.equal(ok.status, 201);
  assert.equal(ok.data.photo, png.data.id);
  const no = await call("POST", "/work-orders", ann, { locationId: loc.data.id, title: "Broken window", photo: txt.data.id });
  assert.equal(no.status, 400);
});
