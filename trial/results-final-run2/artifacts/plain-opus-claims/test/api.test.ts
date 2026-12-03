import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { PGlite } from "@electric-sql/pglite";
import { openDatabase } from "../src/db/client.ts";
import type { Db } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";
import { lapseOverdueDrafts } from "../src/server/lapse.ts";

let server: Server;
let client: PGlite;
let db: Db;
let base = "";
const notices: string[] = [];

before(async () => {
  const opened = await openDatabase();
  client = opened.client;
  db = opened.db;
  const app = createApp(db, {
    notifyPayments: async (event) => {
      notices.push(`${event.type}:${event.claim.id}`);
    },
  });
  server = await new Promise<Server>((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await client.close();
});

type Who = { user?: string; role?: string };
const customer: Who = { user: "carla" };
const adjuster: Who = { user: "adam", role: "adjuster" };
const finance: Who = { user: "fiona", role: "finance" };
const manager: Who = { user: "maria", role: "manager" };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function call(method: string, path: string, body?: unknown, who: Who = {}): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (who.user) headers["x-user-id"] = who.user;
  if (who.role) headers["x-user-role"] = who.role;
  const res = await fetch(base + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

let policyCounter = 0;
async function newPolicy() {
  policyCounter += 1;
  const res = await call("POST", "/policies", {
    number: `P-${policyCounter}`,
    holder: "Carla Diaz",
    product: "home",
    coverageLimit: 50000,
  });
  assert.equal(res.status, 201);
  return res.body as { id: string; number: string };
}

async function newClaim(policyId: string, extra: Record<string, unknown> = {}) {
  const res = await call(
    "POST",
    "/claims",
    { policyId, summary: "Pipe burst in the kitchen", cause: "weather", incidentDate: "2026-11-01", ...extra },
    customer,
  );
  assert.equal(res.status, 201);
  return res.body as { id: string; status: string };
}

test("/ redirects to the UI", async () => {
  const res = await fetch(base + "/", { redirect: "manual" });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("location"), "/ui/");
});

test("policies: create, unique number, filter, validation", async () => {
  const p = await newPolicy();
  const dup = await call("POST", "/policies", { number: p.number, holder: "X", product: "car", coverageLimit: 1 });
  assert.equal(dup.status, 409);
  assert.ok(dup.body.error);
  const bad = await call("POST", "/policies", { number: "Z", holder: "X", product: "boat", coverageLimit: 1 });
  assert.equal(bad.status, 400);
  const homes = await call("GET", "/policies?product=home");
  assert.ok(homes.body.some((x: { id: string }) => x.id === p.id));
  const cars = await call("GET", "/policies?product=car");
  assert.ok(!cars.body.some((x: { id: string }) => x.id === p.id));
  assert.equal((await call("GET", "/policies/nope")).status, 404);
  assert.equal((await call("GET", "/policies/nope/claims")).status, 404);
});

test("claims: the full journey from draft to paid", async () => {
  const p = await newPolicy();
  assert.equal((await call("POST", "/claims", { policyId: p.id, summary: "x", cause: "theft", incidentDate: "2026-01-01" })).status, 401);
  assert.equal(
    (await call("POST", "/claims", { policyId: "nope", summary: "x", cause: "theft", incidentDate: "2026-01-01" }, customer)).status,
    400,
  );

  const c = await newClaim(p.id, { status: "paid", claimantId: "someone-else" });
  assert.equal(c.status, "draft");
  const fresh = (await call("GET", `/claims/${c.id}`)).body;
  assert.equal(fresh.claimantId, "carla");
  assert.equal(fresh.itemCount, 0);

  // Can't send in an empty claim.
  assert.equal((await call("POST", `/claims/${c.id}/submit`, undefined, customer)).status, 409);

  const item = await call("POST", "/claim-items", { claimId: c.id, description: "Rug", quantity: 3, unitPrice: 19.99 }, customer);
  assert.equal(item.status, 201);
  assert.equal(item.body.amount, 59.97);
  assert.equal(item.body.addedBy, "carla");
  assert.equal((await call("POST", "/claim-items", { claimId: c.id, description: "Rug", quantity: 1, unitPrice: 1 }, adjuster)).status, 403);

  const withItems = (await call("GET", `/claims/${c.id}`)).body;
  assert.equal(withItems.itemCount, 1);
  assert.equal(withItems.claimedTotal, 59.97);

  assert.equal((await call("POST", `/claims/${c.id}/submit`, undefined, adjuster)).status, 403);
  const submitted = await call("POST", `/claims/${c.id}/submit`, undefined, customer);
  assert.equal(submitted.status, 200);
  assert.equal(submitted.body.status, "submitted");

  // Items are frozen now.
  assert.equal((await call("PATCH", `/claim-items/${item.body.id}`, { quantity: 5 }, customer)).status, 409);
  assert.equal((await call("DELETE", `/claim-items/${item.body.id}`, undefined, customer)).status, 409);

  // No assessments before review.
  assert.equal((await call("POST", "/assessments", { claimId: c.id, recommendation: "pay", amount: 50 }, adjuster)).status, 409);

  assert.equal((await call("POST", `/claims/${c.id}/review`, undefined, customer)).status, 403);
  assert.equal((await call("POST", `/claims/${c.id}/review`, undefined, adjuster)).body.status, "in-review");
  assert.equal((await call("POST", `/claims/${c.id}/withdraw`, undefined, customer)).status, 409);

  // An assessment is needed before a decision.
  assert.equal((await call("POST", `/claims/${c.id}/approve`, undefined, adjuster)).status, 409);
  assert.equal((await call("POST", "/assessments", { claimId: c.id, recommendation: "pay", amount: 50 }, manager)).status, 403);
  const a = await call("POST", "/assessments", { claimId: c.id, recommendation: "partial", amount: 50, note: "Rug was old" }, adjuster);
  assert.equal(a.status, 201);
  assert.equal(a.body.adjusterId, "adam");
  assert.equal((await call("GET", `/claims/${c.id}`)).body.assessmentCount, 1);
  assert.equal((await call("GET", "/assessments?recommendation=partial")).body.length >= 1, true);

  assert.equal((await call("POST", `/claims/${c.id}/deny`, undefined, adjuster)).body.status, "denied");
  assert.equal((await call("POST", `/claims/${c.id}/appeal`, undefined, adjuster)).status, 403);
  assert.equal((await call("POST", `/claims/${c.id}/appeal`, undefined, customer)).body.status, "in-review");
  assert.equal((await call("POST", `/claims/${c.id}/approve`, undefined, manager)).body.status, "approved");
  assert.ok(notices.includes(`claim.approved:${c.id}`));

  assert.equal((await call("POST", `/claims/${c.id}/pay`, undefined, adjuster)).status, 403);
  assert.equal((await call("POST", `/claims/${c.id}/pay`, undefined, finance)).body.status, "paid");
  assert.ok(notices.includes(`claim.paid:${c.id}`));
  for (const move of ["submit", "withdraw", "review", "approve", "deny", "appeal", "pay"]) {
    const who = move === "pay" ? finance : move === "review" || move === "approve" || move === "deny" ? adjuster : customer;
    assert.equal((await call("POST", `/claims/${c.id}/${move}`, undefined, who)).status, 409, move);
  }
  assert.equal((await call("POST", `/claims/${c.id}/lapse`, undefined, manager)).status, 409);
  assert.equal((await call("POST", `/claims/nope/submit`, undefined, customer)).status, 404);
});

test("deleting: managers only, policies with claims are kept, claims cascade", async () => {
  const p = await newPolicy();
  const c = await newClaim(p.id);
  const item = await call("POST", "/claim-items", { claimId: c.id, description: "Bike", quantity: 1, unitPrice: 400 }, customer);
  assert.equal((await call("DELETE", `/policies/${p.id}`)).status, 401);
  assert.equal((await call("DELETE", `/policies/${p.id}`, undefined, adjuster)).status, 403);
  assert.equal((await call("DELETE", `/policies/${p.id}`, undefined, manager)).status, 409);
  assert.equal((await call("GET", `/policies/${p.id}`)).body.claimCount, 1);
  assert.equal((await call("DELETE", `/claims/${c.id}`, undefined, customer)).status, 403);
  assert.equal((await call("DELETE", `/claims/${c.id}`, undefined, manager)).status, 204);
  assert.equal((await call("GET", `/claim-items/${item.body.id}`)).status, 404);
  assert.equal((await call("DELETE", `/policies/${p.id}`, undefined, manager)).status, 204);
});

test("claims list: filters and pages", async () => {
  const p = await newPolicy();
  for (let i = 0; i < 12; i++) await newClaim(p.id, { cause: i % 2 ? "theft" : "accident" });
  const page1 = await call("GET", `/claims?policyId=${p.id}`);
  assert.equal(page1.body.total, 12);
  assert.equal(page1.body.items.length, 10);
  const page2 = await call("GET", `/claims?policyId=${p.id}&limit=10&offset=10`);
  assert.equal(page2.body.items.length, 2);
  const thefts = await call("GET", `/claims?policyId=${p.id}&cause=theft&limit=50`);
  assert.equal(thefts.body.total, 6);
  assert.equal((await call("GET", "/claims?status=bogus")).status, 400);
});

test("nightly sweep lapses overdue drafts only", async () => {
  const p = await newPolicy();
  const overdue = await newClaim(p.id, { incidentDate: "2024-01-01", fileBy: "2024-02-01" });
  const onTime = await newClaim(p.id, { fileBy: "2999-01-01" });
  await lapseOverdueDrafts(db, "2026-12-03");
  assert.equal((await call("GET", `/claims/${overdue.id}`)).body.status, "lapsed");
  assert.equal((await call("GET", `/claims/${onTime.id}`)).body.status, "draft");
  assert.equal((await call("POST", `/claims/${onTime.id}/lapse`, undefined, adjuster)).status, 403);
  assert.equal((await call("POST", `/claims/${onTime.id}/lapse`, undefined, manager)).body.status, "lapsed");
});

test("errors are JSON", async () => {
  const res = await call("GET", "/nowhere");
  assert.equal(res.status, 404);
  assert.equal(typeof res.body.error, "string");
});
