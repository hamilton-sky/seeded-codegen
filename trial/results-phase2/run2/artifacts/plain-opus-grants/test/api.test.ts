import { after, before, test } from "node:test";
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
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

type Who = { user?: string; role?: string };

async function call(method: string, path: string, body?: unknown, who: Who = {}) {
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

const chair: Who = { user: "chair", role: "chair" };
const summary = "A community print studio for young people. ".repeat(6);

test("organisations: create, duplicate name, bad website, unknown id", async () => {
  const a = await call("POST", "/organisations", { name: "Harbour Arts", website: "https://harbour.example" });
  assert.equal(a.status, 201);
  assert.equal(a.body.proposalCount, 0);
  assert.equal((await call("POST", "/organisations", { name: "Harbour Arts" })).status, 409);
  assert.equal((await call("POST", "/organisations", { name: "X", website: "ftp://x" })).status, 400);
  const missing = await call("GET", "/organisations/nope");
  assert.equal(missing.status, 404);
  assert.equal(typeof missing.body.error, "string");
  assert.equal((await call("PATCH", `/organisations/${a.body.id}`, { name: "Y" })).status, 401);
  assert.equal((await call("PATCH", `/organisations/${a.body.id}`, { name: "Y" }, { user: "bob" })).status, 403);
});

test("the full life of an application", async () => {
  const own = (await call("POST", "/organisations", { name: "Own Org" })).body;
  const other = (await call("POST", "/organisations", { name: "Other Org" })).body;
  for (const [user, org] of [["r1", other], ["r2", other], ["r3", other], ["r4", other], ["mine", own]] as const) {
    const r = await call("POST", "/reviewers", { userName: user, fullName: `Reviewer ${user}`, organisationId: org.id }, chair);
    assert.equal(r.status, 201);
  }
  assert.equal(
    (await call("POST", "/reviewers", { userName: "r1", fullName: "Again", organisationId: other.id }, chair)).status,
    409,
  );

  const draft = { organisationId: own.id, title: "Print studio", summary, amountRequested: 12500.5, status: "funded" };
  assert.equal((await call("POST", "/proposals", draft)).status, 401);
  assert.equal((await call("POST", "/proposals", { ...draft, amountRequested: 999 }, { user: "alice" })).status, 400);
  assert.equal((await call("POST", "/proposals", { ...draft, organisationId: "nope" }, { user: "alice" })).status, 400);
  const created = await call("POST", "/proposals", draft, { user: "alice" });
  assert.equal(created.status, 201);
  const p = created.body;
  assert.equal(p.status, "draft");
  assert.equal(p.applicantId, "alice");
  assert.equal(p.amountRequested, 12500.5);
  assert.equal(p.averageScore, null);

  assert.equal((await call("POST", `/proposals/${p.id}/review`, undefined, chair)).status, 409);
  assert.equal((await call("POST", `/proposals/${p.id}/submit`, undefined, { user: "bob" })).status, 403);
  assert.equal((await call("POST", `/proposals/${p.id}/submit`, undefined, { user: "alice" })).body.status, "submitted");
  assert.equal((await call("PATCH", `/proposals/${p.id}`, { title: "New title" }, { user: "alice" })).status, 409);
  assert.equal((await call("POST", `/proposals/${p.id}/review`, undefined, chair)).body.status, "in-review");

  const score = (user: string, value: number) =>
    call("POST", "/reviews", { proposalId: p.id, score: value }, { user, role: "reviewer" });
  assert.equal((await score("mine", 9)).status, 403);
  assert.equal((await score("stranger", 9)).status, 403);
  assert.equal((await score("r1", 11)).status, 400);
  assert.equal((await score("r1", 8)).status, 201);
  assert.equal((await score("r1", 8)).status, 409);
  assert.equal((await call("POST", `/proposals/${p.id}/fund`, undefined, chair)).status, 409);
  assert.equal((await score("r2", 6)).status, 201);
  const third = await score("r3", 7);
  assert.equal(third.status, 201);
  assert.equal((await score("r4", 7)).status, 409);

  const changed = await call("PATCH", `/reviews/${third.body.id}`, { score: 10 }, { user: "r3", role: "reviewer" });
  assert.equal(changed.body.score, 10);
  const reviewed = (await call("GET", `/proposals/${p.id}`)).body;
  assert.equal(reviewed.reviewCount, 3);
  assert.equal(reviewed.averageScore, 8);
  assert.equal((await call("GET", `/proposals/${p.id}/reviews`)).body.length, 3);

  const funded = await call("POST", `/proposals/${p.id}/fund`, undefined, chair);
  assert.equal(funded.status, 200);
  assert.equal(funded.body.status, "funded");
  assert.equal((await call("POST", `/proposals/${p.id}/withdraw`, undefined, { user: "alice" })).status, 409);
  assert.equal((await call("DELETE", `/organisations/${own.id}`, undefined, chair)).status, 409);

  const found = await call("GET", "/proposals?q=STUDIO%20print&status=funded&averageScore.gte=7");
  assert.equal(found.body.total, 1);
  assert.equal(found.body.items[0].id, p.id);
  assert.equal((await call("GET", "/proposals?amountRequested.lte=1000")).body.total, 0);
});

test("unknown routes answer JSON 404 and / redirects to the UI", async () => {
  const res = await call("GET", "/nothing-here");
  assert.equal(res.status, 404);
  const redirect = await fetch(base + "/", { redirect: "manual" });
  assert.equal(redirect.status, 302);
  assert.equal(redirect.headers.get("location"), "/ui/");
});
