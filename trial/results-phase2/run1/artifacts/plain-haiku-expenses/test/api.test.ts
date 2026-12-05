import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDatabase } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base = "";

before(async () => {
  const app = createApp(await openDatabase());
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

interface User {
  id: string;
  role?: string;
}

const finance: User = { id: "fin-1", role: "finance" };
const manager: User = { id: "mgr-1", role: "manager" };
const alice: User = { id: "alice" };
const bob: User = { id: "bob" };
const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

function headersFor(user?: User): Record<string, string> {
  const headers: Record<string, string> = {};
  if (user) {
    headers["x-user-id"] = user.id;
    if (user.role) headers["x-user-role"] = user.role;
  }
  return headers;
}

async function call(method: string, path: string, user?: User, body?: unknown) {
  const headers = headersFor(user);
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(base + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = res.status === 204 ? null : await res.json();
  return { status: res.status, body: json as Record<string, any> };
}

async function uploadReceipt(user: User, type: string): Promise<{ status: number; body: Record<string, any> }> {
  const form = new FormData();
  form.append("file", new Blob([Buffer.from("not really a picture")], { type }), "receipt");
  const res = await fetch(`${base}/files`, { method: "POST", headers: headersFor(user), body: form });
  return { status: res.status, body: (await res.json()) as Record<string, any> };
}

let centreId = "";

test("only finance sets up cost centres, and codes are checked", async () => {
  const body = { code: "CC-104", name: "Platform", budget: 1000 };
  assert.equal((await call("POST", "/cost-centres", undefined, body)).status, 401);
  assert.equal((await call("POST", "/cost-centres", alice, body)).status, 403);
  const created = await call("POST", "/cost-centres", finance, body);
  assert.equal(created.status, 201);
  assert.equal(created.body.approvedTotal, 0);
  centreId = created.body.id;
  assert.equal((await call("POST", "/cost-centres", finance, { ...body, code: "cc-1" })).status, 400);
  assert.equal((await call("POST", "/cost-centres", finance, { ...body, budget: 1.005 })).status, 400);
  assert.equal((await call("POST", "/cost-centres", finance, body)).status, 409);
  assert.equal((await call("GET", "/cost-centres/nope")).status, 404);
});

test("receipts must be images or PDFs", async () => {
  assert.equal((await uploadReceipt(alice, "text/plain")).status, 400);
  const png = await uploadReceipt(alice, "image/png");
  assert.equal(png.status, 201);
  assert.equal(png.body.contentType, "image/png");
});

test("expenses are validated and belong to their owner", async () => {
  const base1 = { costCentreId: centreId, description: "Train to client", category: "travel", spentOn: yesterday };
  assert.equal((await call("POST", "/expenses", alice, { ...base1, amount: 12.345 })).status, 400);
  assert.equal((await call("POST", "/expenses", alice, { ...base1, amount: 5001 })).status, 400);
  assert.equal((await call("POST", "/expenses", alice, { ...base1, amount: 10, spentOn: "2999-01-01" })).status, 400);
  assert.equal((await call("POST", "/expenses", alice, { ...base1, amount: 10, costCentreId: "nope" })).status, 400);
  assert.equal((await call("POST", "/expenses", undefined, { ...base1, amount: 10 })).status, 401);

  const created = await call("POST", "/expenses", alice, { ...base1, amount: 30 });
  assert.equal(created.status, 201);
  assert.equal(created.body.status, "draft");
  assert.equal(created.body.claimantId, "alice");
  assert.equal(created.body.approvedBy, null);
  const id = created.body.id as string;

  const patched = await call("PATCH", `/expenses/${id}`, alice, { status: "paid", description: "Train to the client" });
  assert.equal(patched.status, 200);
  assert.equal(patched.body.status, "draft");

  assert.equal((await call("PATCH", `/expenses/${id}`, bob, { notes: "mine now" })).status, 403);
  assert.equal((await call("POST", `/expenses/${id}/submit`, alice)).status, 409);
});

test("moves follow the rules: receipts, roles, budget and payment", async () => {
  const centre = await call("GET", `/cost-centres/${centreId}`);
  assert.equal(centre.status, 200);

  const first = await call("POST", "/expenses", alice, {
    costCentreId: centreId, description: "Hotel for the audit", category: "lodging", amount: 30, spentOn: yesterday,
  });
  const id = first.body.id as string;
  const receipt = await uploadReceipt(alice, "application/pdf");
  assert.equal((await call("PATCH", `/expenses/${id}`, alice, { receipt: receipt.body.id })).status, 200);
  assert.equal((await call("POST", `/expenses/${id}/submit`, bob)).status, 403);
  assert.equal((await call("POST", `/expenses/${id}/submit`, alice)).status, 200);
  assert.equal((await call("POST", `/expenses/${id}/approve`, alice)).status, 403);
  assert.equal((await call("POST", `/expenses/${id}/approve`, manager)).status, 200);
  const approved = await call("GET", `/expenses/${id}`);
  assert.equal(approved.body.approvedBy, "mgr-1");
  assert.equal((await call("PATCH", `/expenses/${id}`, alice, { notes: "late" })).status, 409);
  assert.equal((await call("POST", `/expenses/${id}/pay`, manager)).status, 403);
  assert.equal((await call("POST", `/expenses/${id}/pay`, finance)).status, 200);
  assert.equal((await call("POST", `/expenses/${id}/pay`, finance)).status, 409);
  assert.equal((await call("DELETE", `/expenses/${id}`, alice)).status, 409);

  const updatedCentre = await call("GET", `/cost-centres/${centreId}`);
  assert.equal(updatedCentre.body.approvedTotal, 30);

  // 975 more would take the 1000 budget over with the 30 already paid.
  const big = await call("POST", "/expenses", alice, {
    costCentreId: centreId, description: "Conference travel", category: "travel", amount: 975, spentOn: yesterday,
  });
  const bigReceipt = await uploadReceipt(alice, "image/jpeg");
  await call("PATCH", `/expenses/${big.body.id}`, alice, { receipt: bigReceipt.body.id });
  assert.equal((await call("POST", `/expenses/${big.body.id}/submit`, alice)).status, 200);
  assert.equal((await call("POST", `/expenses/${big.body.id}/approve`, manager)).status, 409);
  assert.equal((await call("POST", `/expenses/${big.body.id}/reject`, manager)).status, 200);
  assert.equal((await call("POST", `/expenses/${big.body.id}/reopen`, alice)).status, 200);
  assert.equal((await call("DELETE", `/expenses/${big.body.id}`, alice)).status, 204);
});

test("listing, filtering and exporting", async () => {
  const page = await call("GET", "/expenses?status=paid&limit=1");
  assert.equal(page.status, 200);
  assert.equal(page.body.total, 1);
  assert.equal(page.body.items.length, 1);
  assert.equal((await call("GET", "/expenses?amount.gte=12.345")).status, 400);

  assert.equal((await fetch(`${base}/expenses.csv`)).status, 401);
  assert.equal((await call("GET", "/expenses.csv", alice)).status, 403);
  const csv = await fetch(`${base}/expenses.csv`, { headers: headersFor(manager) });
  assert.equal(csv.status, 200);
  const text = await csv.text();
  assert.match(text.split("\r\n")[0], /description.*amount.*spentOn.*claimantId/);
  assert.match(text, /Hotel for the audit,lodging,30\.00/);

  const centreExpenses = await call("GET", `/cost-centres/${centreId}/expenses`);
  // The draft from the validation test and the paid hotel expense.
  assert.equal(centreExpenses.body.total, 2);
  assert.equal((await call("GET", "/cost-centres/nope/expenses")).status, 404);
  assert.equal((await call("DELETE", `/cost-centres/${centreId}`, finance)).status, 409);
});
