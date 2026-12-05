import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { PGlite } from "@electric-sql/pglite";
import { openDb } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";
import { addDays, latestToday } from "../src/shared/common.ts";

let server: Server;
let client: PGlite;
let base = "";

before(async () => {
  const opened = await openDb();
  client = opened.client;
  server = createApp(opened.db).listen(0);
  await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await client.close();
});

type Json = Record<string, unknown>;

async function call(method: string, path: string, user?: string, role?: string, body?: unknown) {
  const headers: Record<string, string> = {};
  if (user) headers["x-user-id"] = user;
  if (role) headers["x-user-role"] = role;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, json: json as Json, text };
}

async function upload(name: string, type: string): Promise<string> {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array([1, 2, 3, 4])], { type }), name);
  const res = await fetch(base + "/files", { method: "POST", body: form, headers: { "x-user-id": "ann" } });
  assert.equal(res.status, 201);
  const json = (await res.json()) as Json;
  assert.equal(json.name, name);
  assert.equal(json.size, 4);
  return json.id as string;
}

test("routing: redirect, UI fallback, JSON errors", async () => {
  const root = await fetch(base + "/", { redirect: "manual" });
  assert.equal(root.status, 302);
  assert.equal(root.headers.get("location"), "/ui/");
  if (existsSync(new URL("../dist/web/index.html", import.meta.url))) {
    const page = await fetch(base + "/ui/expenses/abc/edit");
    assert.equal(page.status, 200);
    assert.match(page.headers.get("content-type") ?? "", /text\/html/);
  }
  const missing = await call("GET", "/nothing/here");
  assert.equal(missing.status, 404);
  assert.equal(typeof missing.json.error, "string");
  assert.equal((await call("GET", "/expenses/nope")).status, 404);
  const res = await fetch(base + "/expenses", {
    method: "POST",
    headers: { "content-type": "application/json", "x-user-id": "ann" },
    body: "{bad",
  });
  assert.equal(res.status, 400);
  assert.equal(typeof ((await res.json()) as Json).error, "string");
  const empty = await call("POST", "/expenses", "ann", undefined, {});
  assert.equal(empty.status, 400);
  const list = await call("GET", "/expenses");
  assert.ok(Array.isArray(list.json.items));
  assert.equal(typeof list.json.total, "number");
});

test("cost centres: finance only, codes checked and unique", async () => {
  const body = { code: "CC-101", name: "Rail projects", budget: 100 };
  assert.equal((await call("POST", "/cost-centres", undefined, undefined, body)).status, 401);
  assert.equal((await call("POST", "/cost-centres", "bob", "manager", body)).status, 403);
  assert.equal((await call("POST", "/cost-centres", "fin", "finance", { ...body, code: "cc-1" })).status, 400);
  const created = await call("POST", "/cost-centres", "fin", "finance", body);
  assert.equal(created.status, 201);
  assert.equal(created.json.approvedTotal, 0);
  assert.equal((await call("POST", "/cost-centres", "fin", "finance", body)).status, 409);
  assert.equal((await call("GET", "/cost-centres/nope")).status, 404);
  const err = await call("GET", "/cost-centres/nope/expenses");
  assert.equal(err.status, 404);
  assert.equal(typeof err.json.error, "string");
});

test("expense life: draft, submit, approve, budget, pay, csv", async () => {
  const cc = await call("POST", "/cost-centres", "fin", "finance", { code: "CC-202", name: "Bridges", budget: 70 });
  const costCentreId = cc.json.id as string;
  const today = latestToday();

  const bad = await call("POST", "/expenses", "ann", undefined, {
    costCentreId, description: "Taxi", category: "travel", amount: 12.345, spentOn: today,
  });
  assert.equal(bad.status, 400);
  const future = await call("POST", "/expenses", "ann", undefined, {
    costCentreId, description: "Taxi", category: "travel", amount: 12, spentOn: addDays(today, 2),
  });
  assert.equal(future.status, 400);

  const created = await call("POST", "/expenses", "ann", undefined, {
    costCentreId, description: "Train to Leeds", category: "travel", amount: 60.5, spentOn: today,
    status: "paid", claimantId: "mallory",
  });
  assert.equal(created.status, 201);
  assert.equal(created.json.status, "draft");
  assert.equal(created.json.claimantId, "ann");
  assert.equal(created.json.approvedBy, null);
  const id = created.json.id as string;

  assert.equal((await call("POST", `/expenses/${id}/submit`, "ann")).status, 409);
  assert.equal((await call("PATCH", `/expenses/${id}`, "bob", undefined, { amount: 10 })).status, 403);

  const textId = await upload("notes.txt", "text/plain");
  assert.equal((await call("PATCH", `/expenses/${id}`, "ann", undefined, { receipt: textId })).status, 400);
  const receipt = await upload("receipt.png", "image/png");
  const patched = await call("PATCH", `/expenses/${id}`, "ann", undefined, { receipt });
  assert.equal(patched.status, 200);
  assert.equal(patched.json.receipt, receipt);

  assert.equal((await call("POST", `/expenses/${id}/submit`, "ann")).json.status, "submitted");
  assert.equal((await call("PATCH", `/expenses/${id}`, "ann", undefined, { amount: 10 })).status, 409);
  assert.equal((await call("POST", `/expenses/${id}/approve`, "ann", "manager")).status, 403);
  const approved = await call("POST", `/expenses/${id}/approve`, "mia", "manager");
  assert.equal(approved.status, 200);
  assert.equal(approved.json.approvedBy, "mia");
  assert.equal((await call("GET", `/cost-centres/${costCentreId}`)).json.approvedTotal, 60.5);

  const second = await call("POST", "/expenses", "ann", undefined, {
    costCentreId, description: "Lunch", category: "meals", amount: 20, spentOn: today,
  });
  const secondId = second.json.id as string;
  await call("POST", `/expenses/${secondId}/submit`, "ann");
  const overBudget = await call("POST", `/expenses/${secondId}/approve`, "mia", "manager");
  assert.equal(overBudget.status, 409);
  assert.equal((await call("POST", `/expenses/${secondId}/reject`, "mia", "manager")).json.status, "rejected");
  assert.equal((await call("POST", `/expenses/${secondId}/reopen`, "ann")).json.status, "draft");
  assert.equal((await call("DELETE", `/expenses/${secondId}`, "ann")).status, 204);

  assert.equal((await call("POST", `/expenses/${id}/pay`, "mia", "manager")).status, 403);
  assert.equal((await call("POST", `/expenses/${id}/pay`, "fin", "finance")).json.status, "paid");
  assert.equal((await call("POST", `/expenses/${id}/reject`, "mia", "manager")).status, 409);
  assert.equal((await call("DELETE", `/cost-centres/${costCentreId}`, "fin", "finance")).status, 409);

  const page = await call("GET", `/expenses?costCentreId=${costCentreId}&amount.gte=60&limit=5`);
  assert.equal(page.json.total, 1);
  assert.equal((await call("GET", "/expenses.csv?status=paid")).status, 401);
  assert.equal((await call("GET", "/expenses.csv?status=paid", "ann")).status, 403);
  const csv = await call("GET", `/expenses.csv?status=paid&spentOn.gte=${today}`, "fin", "finance");
  assert.equal(csv.status, 200);
  const lines = csv.text.trim().split("\n");
  assert.match(lines[0], /description.*category.*amount.*spentOn.*claimantId/);
  assert.equal(lines.length, 2);
});
