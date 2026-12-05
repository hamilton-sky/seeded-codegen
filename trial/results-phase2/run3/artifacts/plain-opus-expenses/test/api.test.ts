import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDb } from "../src/db/index.ts";
import type { Db } from "../src/db/index.ts";
import { createApp } from "../src/server/app.ts";
import { isWholeCents } from "../src/shared/money.ts";

let db: Db;
let server: Server;
let base = "";

before(async () => {
  db = await openDb();
  server = createApp(db).listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await db.$client.close();
});

type Who = { user?: string; role?: string };

async function call(method: string, path: string, who: Who = {}, body?: unknown) {
  const headers: Record<string, string> = {};
  if (who.user) headers["x-user-id"] = who.user;
  if (who.role) headers["x-user-role"] = who.role;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(base + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual",
  });
  const text = await res.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, json, text, headers: res.headers };
}

const finance: Who = { user: "fin", role: "finance" };
const manager: Who = { user: "mia", role: "manager" };
const alice: Who = { user: "alice" };

test("whole cents", () => {
  assert.equal(isWholeCents(12.34), true);
  assert.equal(isWholeCents(12.345), false);
});

test("root redirects to the UI", async () => {
  const r = await call("GET", "/");
  assert.equal(r.status, 302);
  assert.equal(r.headers.get("location"), "/ui/");
});

test("cost centres: only finance, valid codes, unique codes", async () => {
  assert.equal((await call("POST", "/cost-centres", {}, { code: "CC-100", name: "Ops", budget: 100 })).status, 401);
  assert.equal((await call("POST", "/cost-centres", alice, { code: "CC-100", name: "Ops", budget: 100 })).status, 403);
  const bad = await call("POST", "/cost-centres", finance, { code: "C-1", name: "Ops", budget: 100 });
  assert.equal(bad.status, 400);
  assert.equal(typeof bad.json.error, "string");
  const ok = await call("POST", "/cost-centres", finance, { code: "CC-100", name: "Ops", budget: 100 });
  assert.equal(ok.status, 201);
  assert.equal(ok.json.approvedTotal, 0);
  assert.equal((await call("POST", "/cost-centres", finance, { code: "CC-100", name: "Again", budget: 1 })).status, 409);
  assert.equal((await call("GET", "/cost-centres/nope")).status, 404);
  assert.equal((await call("GET", "/cost-centres/nope/expenses")).status, 404);
  const del = await call("DELETE", `/cost-centres/${ok.json.id}`, finance);
  assert.equal(del.status, 204);
});

test("an expense goes from draft to paid", async () => {
  const centre = (await call("POST", "/cost-centres", finance, { code: "CC-200", name: "Travel", budget: 100 })).json;
  const fields = { costCentreId: centre.id, description: "Train", category: "travel", amount: 40, spentOn: "2024-05-01" };

  assert.equal((await call("POST", "/expenses", {}, fields)).status, 401);
  assert.equal((await call("POST", "/expenses", alice, { ...fields, amount: 12.345 })).status, 400);
  assert.equal((await call("POST", "/expenses", alice, { ...fields, amount: 5000.01 })).status, 400);
  assert.equal((await call("POST", "/expenses", alice, { ...fields, spentOn: "2999-01-01" })).status, 400);
  assert.equal((await call("POST", "/expenses", alice, { ...fields, costCentreId: "nope" })).status, 400);

  const created = await call("POST", "/expenses", alice, { ...fields, status: "paid", claimantId: "x" });
  assert.equal(created.status, 201);
  const e = created.json;
  assert.equal(e.status, "draft");
  assert.equal(e.claimantId, "alice");
  assert.equal(e.approvedBy, null);

  assert.equal((await call("POST", `/expenses/${e.id}/submit`, alice)).status, 409);

  const form = new FormData();
  form.append("file", new Blob(["not really a png"], { type: "image/png" }), "r.png");
  const up = await fetch(`${base}/files`, { method: "POST", body: form, headers: { "x-user-id": "alice" } });
  assert.equal(up.status, 201);
  const file = (await up.json()) as { id: string; contentType: string };
  assert.equal(file.contentType, "image/png");

  const text = new FormData();
  text.append("file", new Blob(["hello"], { type: "text/plain" }), "a.txt");
  const refused = await fetch(`${base}/files`, { method: "POST", body: text, headers: { "x-user-id": "alice" } });
  assert.equal(refused.status, 400);

  assert.equal((await call("PATCH", `/expenses/${e.id}`, { user: "bob" }, { receipt: file.id })).status, 403);
  const patched = await call("PATCH", `/expenses/${e.id}`, alice, { receipt: file.id });
  assert.equal(patched.status, 200);
  assert.equal(patched.json.receipt, file.id);

  assert.equal((await call("POST", `/expenses/${e.id}/submit`, alice)).json.status, "submitted");
  assert.equal((await call("PATCH", `/expenses/${e.id}`, alice, { description: "Late change" })).status, 409);
  assert.equal((await call("POST", `/expenses/${e.id}/approve`, { user: "alice", role: "manager" })).status, 403);
  assert.equal((await call("POST", `/expenses/${e.id}/approve`, alice)).status, 403);

  const approved = await call("POST", `/expenses/${e.id}/approve`, manager);
  assert.equal(approved.status, 200);
  assert.equal(approved.json.approvedBy, "mia");
  assert.equal((await call("GET", `/cost-centres/${centre.id}`)).json.approvedTotal, 40);

  const csv = await call("GET", "/expenses.csv?spentOn.gte=2024-05-01&spentOn.lt=2024-05-02", finance);
  assert.equal(csv.status, 200);
  const lines = csv.text.trim().split("\n");
  assert.ok(lines[0]!.includes("description"));
  assert.equal(lines.length, 2);
  assert.equal((await call("GET", "/expenses.csv", alice)).status, 403);
  assert.equal((await call("GET", "/expenses.csv")).status, 401);

  const paid = await call("POST", `/expenses/${e.id}/pay`, finance);
  assert.equal(paid.json.status, "paid");
  assert.equal((await call("POST", `/expenses/${e.id}/reject`, manager)).status, 409);
  assert.equal((await call("DELETE", `/cost-centres/${centre.id}`, finance)).status, 409);

  const big = (await call("POST", "/expenses", alice, { ...fields, amount: 70, receipt: file.id })).json;
  await call("POST", `/expenses/${big.id}/submit`, alice);
  assert.equal((await call("POST", `/expenses/${big.id}/approve`, manager)).status, 409);
  const rejected = await call("POST", `/expenses/${big.id}/reject`, manager);
  assert.equal(rejected.json.status, "rejected");
  assert.equal((await call("POST", `/expenses/${big.id}/reopen`, alice)).json.status, "draft");
  assert.equal((await call("DELETE", `/expenses/${big.id}`, alice)).status, 204);
});

test("expenses come a page at a time and filter", async () => {
  const centre = (await call("POST", "/cost-centres", finance, { code: "CC-300", name: "Meals", budget: 1000 })).json;
  for (let i = 1; i <= 25; i++) {
    await call("POST", "/expenses", { user: "pager" }, {
      costCentreId: centre.id,
      description: `Lunch ${i}`,
      category: "meals",
      amount: i,
      spentOn: "2024-06-10",
    });
  }
  const first = await call("GET", `/expenses?claimantId=pager`);
  assert.equal(first.json.total, 25);
  assert.equal(first.json.items.length, 20);
  const second = await call("GET", `/expenses?claimantId=pager&offset=20`);
  assert.equal(second.json.items.length, 5);
  const ranged = await call("GET", `/expenses?claimantId=pager&amount.gte=10&amount.lte=12`);
  assert.equal(ranged.json.total, 3);
  assert.equal((await call("GET", "/expenses?status=bogus")).status, 400);
  assert.equal((await call("GET", "/expenses/nope")).status, 404);
});
