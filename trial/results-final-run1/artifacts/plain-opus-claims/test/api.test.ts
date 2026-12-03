import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDatabase, type Db } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";
import { lapseOverdueDrafts } from "../src/server/lapse.ts";
import type { PaymentEvent } from "../src/server/payments.ts";

let server: Server;
let base = "";
let db: Db;
const payments: PaymentEvent[] = [];

before(async () => {
  db = await openDatabase();
  const app = createApp(db, { notifyPayments: (e) => payments.push(e) });
  server = app.listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

type Who = { user?: string; role?: string };
async function call(method: string, path: string, body?: unknown, who: Who = {}) {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["content-type"] = "application/json";
  if (who.user) headers["x-user-id"] = who.user;
  if (who.role) headers["x-user-role"] = who.role;
  const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

const ann = { user: "ann" };
const bob = { user: "bob" };
const adj = { user: "adam", role: "adjuster" };
const adj2 = { user: "ada", role: "adjuster" };
const fin = { user: "fay", role: "finance" };
const mgr = { user: "max", role: "manager" };

let n = 0;
async function newPolicy() {
  const res = await call("POST", "/policies", { number: `P-${++n}`, holder: "Ann", product: "home", coverageLimit: 5000 });
  assert.equal(res.status, 201);
  return res.body;
}
async function newClaim(policyId: string, extra: Record<string, unknown> = {}) {
  const res = await call(
    "POST",
    "/claims",
    { policyId, summary: "Pipe burst", cause: "weather", incidentDate: "2026-11-01", ...extra },
    ann,
  );
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body;
}

test("policies: create, unique number, filter, delete rules", async () => {
  const p = await newPolicy();
  assert.equal(p.claimCount, 0);
  const dup = await call("POST", "/policies", { number: p.number, holder: "X", product: "car", coverageLimit: 1 });
  assert.equal(dup.status, 409);
  assert.ok(dup.body.error);
  const bad = await call("POST", "/policies", { number: "Z", holder: "X", product: "boat", coverageLimit: 1 });
  assert.equal(bad.status, 400);
  const list = await call("GET", "/policies?product=home");
  assert.ok(list.body.every((x: { product: string }) => x.product === "home"));
  assert.equal((await call("GET", "/policies/nope")).status, 404);
  await newClaim(p.id);
  assert.equal((await call("GET", `/policies/${p.id}`)).body.claimCount, 1);
  assert.equal((await call("DELETE", `/policies/${p.id}`)).status, 401);
  assert.equal((await call("DELETE", `/policies/${p.id}`, undefined, adj)).status, 403);
  assert.equal((await call("DELETE", `/policies/${p.id}`, undefined, mgr)).status, 409);
  const empty = await newPolicy();
  assert.equal((await call("DELETE", `/policies/${empty.id}`, undefined, mgr)).status, 204);
});

test("claims: the whole life of a claim", async () => {
  const p = await newPolicy();
  assert.equal((await call("POST", "/claims", { policyId: p.id, summary: "x", cause: "theft", incidentDate: "2026-01-01" })).status, 401);
  assert.equal(
    (await call("POST", "/claims", { policyId: "nope", summary: "x", cause: "theft", incidentDate: "2026-01-01" }, ann)).status,
    400,
  );
  const c = await newClaim(p.id, { status: "paid", claimantId: "mallory" });
  assert.equal(c.status, "draft");
  assert.equal(c.claimantId, "ann");

  assert.equal((await call("POST", `/claims/${c.id}/submit`, undefined, ann)).status, 409);
  assert.equal((await call("POST", "/claim-items", { claimId: c.id, description: "TV", quantity: 2, unitPrice: 300 }, bob)).status, 403);
  const item = await call("POST", "/claim-items", { claimId: c.id, description: "TV", quantity: 2, unitPrice: 300.5 }, ann);
  assert.equal(item.status, 201);
  assert.equal(item.body.amount, 601);
  assert.equal(item.body.addedBy, "ann");
  const claim = (await call("GET", `/claims/${c.id}`)).body;
  assert.equal(claim.itemCount, 1);
  assert.equal(claim.claimedTotal, 601);

  assert.equal((await call("POST", `/claims/${c.id}/submit`, undefined, bob)).status, 403);
  assert.equal((await call("POST", `/claims/${c.id}/submit`, undefined, ann)).body.status, "submitted");
  assert.equal((await call("PATCH", `/claim-items/${item.body.id}`, { quantity: 3 }, ann)).status, 409);
  assert.equal((await call("DELETE", `/claim-items/${item.body.id}`, undefined, ann)).status, 409);

  assert.equal((await call("POST", "/assessments", { claimId: c.id, recommendation: "pay", amount: 600 }, adj)).status, 409);
  assert.equal((await call("POST", `/claims/${c.id}/review`, undefined, ann)).status, 403);
  assert.equal((await call("POST", `/claims/${c.id}/review`, undefined, adj)).body.status, "in-review");
  assert.equal((await call("POST", `/claims/${c.id}/withdraw`, undefined, ann)).status, 409);
  assert.equal((await call("POST", `/claims/${c.id}/approve`, undefined, adj)).status, 409);

  assert.equal((await call("POST", "/assessments", { claimId: c.id, recommendation: "pay", amount: 600 }, mgr)).status, 403);
  const a = await call("POST", "/assessments", { claimId: c.id, recommendation: "partial", amount: 400, note: "worn" }, adj);
  assert.equal(a.status, 201);
  assert.equal(a.body.adjusterId, "adam");
  assert.equal((await call("DELETE", `/assessments/${a.body.id}`, undefined, adj2)).status, 403);
  assert.equal((await call("GET", `/claims/${c.id}/assessments`)).body.length, 1);
  assert.equal((await call("GET", "/assessments?recommendation=partial")).body.length >= 1, true);

  assert.equal((await call("POST", `/claims/${c.id}/deny`, undefined, mgr)).body.status, "denied");
  assert.equal((await call("POST", `/claims/${c.id}/appeal`, undefined, ann)).body.status, "in-review");
  assert.equal((await call("POST", `/claims/${c.id}/approve`, undefined, adj)).body.status, "approved");
  assert.equal((await call("POST", `/claims/${c.id}/pay`, undefined, mgr)).status, 403);
  assert.equal((await call("POST", `/claims/${c.id}/pay`, undefined, fin)).body.status, "paid");
  assert.equal((await call("POST", `/claims/${c.id}/withdraw`, undefined, ann)).status, 409);
  assert.deepEqual(
    payments.filter((e) => e.claimId === c.id).map((e) => e.event),
    ["claim.approved", "claim.paid"],
  );

  assert.equal((await call("DELETE", `/claims/${c.id}`, undefined, ann)).status, 403);
  assert.equal((await call("DELETE", `/claims/${c.id}`, undefined, mgr)).status, 204);
  assert.equal((await call("GET", `/claim-items/${item.body.id}`)).status, 404);
  assert.equal((await call("GET", `/assessments/${a.body.id}`)).status, 404);
  assert.equal((await call("GET", `/claims/${c.id}/claim-items`)).status, 404);
});

test("claims: paging, filters and lapsing", async () => {
  const p = await newPolicy();
  for (let i = 0; i < 12; i++) await newClaim(p.id, { cause: "theft" });
  const page1 = await call("GET", `/claims?policyId=${p.id}`);
  assert.equal(page1.body.total, 12);
  assert.equal(page1.body.items.length, 10);
  const page2 = await call("GET", `/claims?policyId=${p.id}&limit=10&offset=10`);
  assert.equal(page2.body.items.length, 2);
  assert.equal((await call("GET", `/claims?policyId=${p.id}&status=submitted`)).body.total, 0);

  const old = await newClaim(p.id, { fileBy: "2020-01-01", incidentDate: "2019-12-01" });
  assert.equal((await call("POST", `/claims/${old.id}/lapse`, undefined, adj)).status, 403);
  await lapseOverdueDrafts(db, "2026-12-03");
  assert.equal((await call("GET", `/claims/${old.id}`)).body.status, "lapsed");

  const other = await newClaim(p.id);
  assert.equal((await call("POST", `/claims/${other.id}/lapse`, undefined, mgr)).body.status, "lapsed");
  assert.equal((await call("POST", `/claims/${other.id}/nope`, undefined, mgr)).status, 404);
  assert.equal((await call("GET", `/policies/${p.id}/claims`)).body.length, 14);
});

test("errors are JSON and / redirects to the UI", async () => {
  const res = await fetch(`${base}/`, { redirect: "manual" });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("location"), "/ui/");
  for (const path of ["/ui/", "/ui/claims/new", "/ui/policies/abc/edit"]) {
    const page = await fetch(base + path);
    assert.equal(page.status, 200, path);
    assert.match(await page.text(), /<div id="root">/);
  }
  assert.equal((await fetch(`${base}/ui/assets/missing.js`)).status, 404);
  const nf = await call("GET", "/nowhere");
  assert.equal(nf.status, 404);
  assert.ok(nf.body.error);
});
