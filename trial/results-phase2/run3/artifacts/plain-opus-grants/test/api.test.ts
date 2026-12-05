import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base = "";

before(async () => {
  const db = await openDb();
  server = createApp(db).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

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

const chair = { user: "chair", role: "chair" };
const summary = "A community mural project. ".repeat(10);

test("a full round: apply, review, score and fund", async () => {
  const orgA = await call("POST", "/organisations", { name: "Harbour Arts", website: "https://harbour.example" });
  assert.equal(orgA.status, 201);
  assert.equal(orgA.body.proposalCount, 0);
  assert.equal((await call("POST", "/organisations", { name: "Harbour Arts" })).status, 409);
  assert.equal((await call("POST", "/organisations", { name: "X", website: "ftp://x" })).status, 400);
  const orgB = (await call("POST", "/organisations", { name: "Hill Choir" })).body;

  const reviewers = [];
  for (const [i, org] of [orgB.id, orgB.id, orgB.id, orgA.body.id].entries()) {
    const r = await call("POST", "/reviewers", { userName: `rev${i}`, fullName: `Reviewer ${i}`, organisationId: org }, chair);
    assert.equal(r.status, 201);
    reviewers.push(r.body);
  }
  assert.equal((await call("POST", "/reviewers", { userName: "rev0", fullName: "Dup", organisationId: orgB.id }, chair)).status, 409);
  assert.equal((await call("POST", "/reviewers", { userName: "x", fullName: "X", organisationId: orgB.id })).status, 401);

  assert.equal((await call("POST", "/proposals", { organisationId: orgA.body.id, title: "Mural", summary, amountRequested: 5000 })).status, 401);
  const p = await call(
    "POST",
    "/proposals",
    { organisationId: orgA.body.id, title: "Harbour mural", summary, amountRequested: 12500.5, status: "funded" },
    { user: "ann" },
  );
  assert.equal(p.status, 201);
  assert.equal(p.body.status, "draft");
  assert.equal(p.body.applicantId, "ann");
  assert.equal(p.body.averageScore, null);
  assert.equal(p.body.amountRequested, 12500.5);
  const id = p.body.id;

  assert.equal((await call("POST", `/proposals/${id}/submit`, undefined, { user: "bob" })).status, 403);
  assert.equal((await call("POST", `/proposals/${id}/submit`, undefined, { user: "ann" })).body.status, "submitted");
  assert.equal((await call("PATCH", `/proposals/${id}`, { title: "Changed title" }, { user: "ann" })).status, 409);
  assert.equal((await call("POST", `/reviews`, { proposalId: id, score: 8 }, { user: "rev0", role: "reviewer" })).status, 409);
  assert.equal((await call("POST", `/proposals/${id}/review`, undefined, chair)).body.status, "in-review");

  assert.equal((await call("POST", `/reviews`, { proposalId: id, score: 8 }, { user: "rev3", role: "reviewer" })).status, 403);
  assert.equal((await call("POST", `/reviews`, { proposalId: id, score: 8 }, { user: "nobody", role: "reviewer" })).status, 403);
  for (const [i, score] of [8, 7, 6].entries()) {
    const r = await call("POST", `/reviews`, { proposalId: id, score }, { user: `rev${i}`, role: "reviewer" });
    assert.equal(r.status, 201);
    assert.equal(r.body.reviewerId, `rev${i}`);
  }
  assert.equal((await call("POST", `/reviews`, { proposalId: id, score: 8 }, { user: "rev0", role: "reviewer" })).status, 409);
  const after3 = (await call("GET", `/proposals/${id}`)).body;
  assert.equal(after3.reviewCount, 3);
  assert.equal(after3.averageScore, 7);

  const list = (await call("GET", `/proposals/${id}/reviews`)).body;
  assert.equal(list.length, 3);
  assert.equal((await call("GET", `/proposals/nope/reviews`)).status, 404);
  assert.equal((await call("DELETE", `/reviewers/${reviewers[0].id}`, undefined, chair)).status, 409);
  assert.equal((await call("DELETE", `/organisations/${orgA.body.id}`, undefined, chair)).status, 409);

  const lowered = await call("PATCH", `/reviews/${list[2].id}`, { score: 3 }, { user: "rev2", role: "reviewer" });
  assert.equal(lowered.status, 200);
  assert.equal((await call("POST", `/proposals/${id}/fund`, undefined, chair)).status, 409);
  await call("PATCH", `/reviews/${list[2].id}`, { score: 6 }, { user: "rev2", role: "reviewer" });
  const funded = await call("POST", `/proposals/${id}/fund`, undefined, chair);
  assert.equal(funded.status, 200);
  assert.equal(funded.body.status, "funded");
  assert.equal((await call("POST", `/proposals/${id}/decline`, undefined, chair)).status, 409);
});

test("search and filters page the applications", async () => {
  const org = (await call("POST", "/organisations", { name: "Search Org" })).body;
  for (let i = 0; i < 12; i++)
    await call("POST", "/proposals", { organisationId: org.id, title: `Puppet show ${i}`, summary, amountRequested: 1000 + i * 1000 }, { user: "sam" });
  const page = (await call("GET", `/proposals?organisationId=${org.id}`)).body;
  assert.equal(page.total, 12);
  assert.equal(page.items.length, 10);
  const q = (await call("GET", `/proposals?q=SHOW%20puppet&organisationId=${org.id}&amountRequested.gte=5000&amountRequested.lte=7000`)).body;
  assert.equal(q.total, 3);
  assert.equal((await call("GET", `/proposals?averageScore.gte=1&organisationId=${org.id}`)).body.total, 0);
  assert.equal((await call("GET", `/proposals/nope`)).status, 404);
  assert.equal((await call("POST", "/proposals", { organisationId: "nope", title: "Valid title", summary, amountRequested: 5000 }, { user: "sam" })).status, 400);
  assert.equal((await call("POST", "/proposals", { organisationId: org.id, title: "Valid title", summary, amountRequested: 5000.001 }, { user: "sam" })).status, 400);
});

test("unknown routes are JSON 404s and / redirects to the UI", async () => {
  const r = await call("GET", "/nothing-here");
  assert.equal(r.status, 404);
  assert.ok(r.body.error);
  const res = await fetch(base + "/", { redirect: "manual" });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("location"), "/ui/");
  const bad = await fetch(base + "/organisations", { method: "POST", headers: { "content-type": "application/json" }, body: "{bad" });
  assert.equal(bad.status, 400);
  assert.ok(((await bad.json()) as { error?: string }).error);
});

test("client routes under /ui serve the built index.html", { skip: !existsSync(new URL("../dist/web/index.html", import.meta.url)) }, async () => {
  const page = await fetch(base + "/ui/proposals/new");
  assert.equal(page.status, 200);
  assert.match(await page.text(), /<div id="root">/);
  assert.equal((await fetch(base + "/ui/assets/missing.js")).status, 404);
});
