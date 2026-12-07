// Hand-written tests for Contract's hooks and transition effects.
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
  await db.$client.exec("TRUNCATE \"contracts\", \"suppliers\" CASCADE");
});

/** Calls the app and reads the JSON answer. */
export async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
  const r = await fetch(base + path, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

function minusDays(day: string, days: number): string {
  const d = new Date(day + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

async function uploadPdf(): Promise<string> {
  const form = new FormData();
  form.append("file", new Blob(["%PDF-1.4\n%%EOF\n"], { type: "application/pdf" }), "signed.pdf");
  const r = await fetch(base + "/files", { method: "POST", body: form });
  assert.equal(r.status, 201);
  return ((await r.json()) as { id: string }).id;
}

async function makeContract(extra: Record<string, unknown> = {}): Promise<any> {
  const s = await call("POST", "/suppliers", { name: `Supplier ${Math.random()}` });
  assert.equal(s.status, 201);
  const c = await call("POST", "/contracts", {
    supplierId: s.body.id,
    title: "Laundry service",
    annualValue: 1200.5,
    startDate: "2026-01-01",
    endDate: "2099-01-31",
    owner: "ann@example.com",
    ...extra,
  });
  assert.equal(c.status, 201, JSON.stringify(c.body));
  return c.body;
}

test("Contract: noticeBy is the end date less the notice days, and follows a change", async () => {
  const c = await makeContract();
  assert.equal(c.noticeBy, minusDays("2099-01-31", 60));
  const u = await call("PATCH", `/contracts/${c.id}`, { noticeDays: 10 });
  assert.equal(u.status, 200);
  assert.equal(u.body.noticeBy, "2099-01-21");
});

test("Contract: activate needs the signed PDF", async () => {
  const c = await makeContract();
  const r = await call("POST", `/contracts/${c.id}/activate`);
  assert.equal(r.status, 409);
  assert.equal((await call("GET", `/contracts/${c.id}`)).body.status, "draft");
  const doc = await uploadPdf();
  assert.equal((await call("PATCH", `/contracts/${c.id}`, { document: doc })).status, 200);
  const ok = await call("POST", `/contracts/${c.id}/activate`);
  assert.equal(ok.status, 200);
  assert.equal(ok.body.status, "active");
});

test("Contract: renew moves the end date by the renewal months", async () => {
  const c = await makeContract({ document: await uploadPdf() });
  await call("POST", `/contracts/${c.id}/activate`);
  const r = await call("POST", `/contracts/${c.id}/renew`);
  assert.equal(r.status, 200);
  assert.equal(r.body.endDate, "2100-01-31");
  assert.equal(r.body.noticeBy, minusDays("2100-01-31", 60));
  assert.equal(r.body.status, "active");
});

test("Contract: terminate before the notice day, then it is locked", async () => {
  const c = await makeContract({ document: await uploadPdf() });
  await call("POST", `/contracts/${c.id}/activate`);
  assert.equal((await call("POST", `/contracts/${c.id}/expire`)).status, 409);
  const t = await call("POST", `/contracts/${c.id}/terminate`);
  assert.equal(t.status, 200);
  assert.equal(t.body.status, "terminated");
  assert.equal((await call("PATCH", `/contracts/${c.id}`, { title: "Changed title" })).status, 409);
  assert.equal((await call("DELETE", `/contracts/${c.id}`)).status, 409);
});

test("Contract: terminate after the last notice day is refused", async () => {
  const c = await makeContract({ document: await uploadPdf(), startDate: "2020-01-01", endDate: "2026-12-31", noticeDays: 365 });
  await call("POST", `/contracts/${c.id}/activate`);
  assert.equal((await call("POST", `/contracts/${c.id}/terminate`)).status, 409);
});

test("Contract: only a draft can be deleted", async () => {
  const d = await makeContract();
  assert.equal((await call("DELETE", `/contracts/${d.id}`)).status, 204);
  const a = await makeContract({ document: await uploadPdf() });
  await call("POST", `/contracts/${a.id}/activate`);
  assert.equal((await call("DELETE", `/contracts/${a.id}`)).status, 409);
});
