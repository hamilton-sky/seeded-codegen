import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDb } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base = "";
let shutdown: () => Promise<void> = async () => {};

before(async () => {
  const { db, client } = await openDb();
  server = createApp(db).listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  shutdown = async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await client.close();
  };
});

after(async () => {
  await shutdown();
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
    redirect: "manual",
  });
  const text = await res.text();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const json: any = text ? JSON.parse(text) : null;
  return { status: res.status, body: json, location: res.headers.get("location") };
}

const chair: Who = { user: "chair", role: "chair" };
const summary = "A community print studio for the neighbourhood. ".repeat(6);

test("root redirects to the UI", async () => {
  const res = await call("GET", "/");
  assert.equal(res.status, 302);
  assert.equal(res.location, "/ui/");
});

test("unknown ids and routes are JSON 404s", async () => {
  for (const path of ["/organisations/nope", "/reviewers/nope", "/proposals/nope", "/reviews/nope", "/nothing"]) {
    const res = await call("GET", path);
    assert.equal(res.status, 404, path);
    assert.equal(typeof res.body.error, "string");
  }
  assert.equal((await call("GET", "/proposals/nope/reviews")).status, 404);
});

test("a grant round from application to funding", async () => {
  const orgA = await call("POST", "/organisations", { name: "Harbour Arts", website: "https://harbour.example" });
  assert.equal(orgA.status, 201);
  assert.equal(orgA.body.proposalCount, 0);
  const orgB = await call("POST", "/organisations", { name: "Hill Theatre" });
  assert.equal(orgB.status, 201);
  assert.equal(orgB.body.website, null);
  assert.equal((await call("POST", "/organisations", { name: "Harbour Arts" })).status, 409);
  assert.equal((await call("POST", "/organisations", { name: "Web", website: "ftp://x" })).status, 400);
  assert.equal((await call("PATCH", `/organisations/${orgA.body.id}`, { name: "X" })).status, 401);
  assert.equal(
    (await call("PATCH", `/organisations/${orgA.body.id}`, { name: "X" }, { user: "bob", role: "reviewer" })).status,
    403,
  );

  const names = ["rev1", "rev2", "rev3", "rev4"];
  for (const userName of names) {
    const res = await call("POST", "/reviewers", { userName, fullName: `Reviewer ${userName}`, organisationId: orgB.body.id }, chair);
    assert.equal(res.status, 201);
  }
  const insider = await call("POST", "/reviewers", { userName: "insider", fullName: "In Sider", organisationId: orgA.body.id }, chair);
  assert.equal(insider.status, 201);
  assert.equal((await call("POST", "/reviewers", { userName: "rev1", fullName: "Again", organisationId: orgB.body.id }, chair)).status, 409);
  assert.equal((await call("POST", "/reviewers", { userName: "z", fullName: "Z", organisationId: "nope" }, chair)).status, 400);

  const input = { organisationId: orgA.body.id, title: "Print studio", summary, amountRequested: 12500.5, status: "funded" };
  assert.equal((await call("POST", "/proposals", input)).status, 401);
  assert.equal((await call("POST", "/proposals", { ...input, amountRequested: 999 }, { user: "alice" })).status, 400);
  assert.equal((await call("POST", "/proposals", { ...input, amountRequested: 1000.001 }, { user: "alice" })).status, 400);
  assert.equal((await call("POST", "/proposals", { ...input, organisationId: "nope" }, { user: "alice" })).status, 400);
  const created = await call("POST", "/proposals", input, { user: "alice" });
  assert.equal(created.status, 201);
  const p = created.body;
  assert.equal(p.status, "draft");
  assert.equal(p.applicantId, "alice");
  assert.equal(p.amountRequested, 12500.5);
  assert.equal(p.reviewCount, 0);
  assert.equal(p.averageScore, null);

  assert.equal((await call("PATCH", `/proposals/${p.id}`, { title: "Other title" }, { user: "bob" })).status, 403);
  const edited = await call("PATCH", `/proposals/${p.id}`, { title: "Print studio for all" }, { user: "alice" });
  assert.equal(edited.status, 200);
  assert.equal(edited.body.title, "Print studio for all");

  assert.equal((await call("POST", `/proposals/${p.id}/submit`, undefined, { user: "bob" })).status, 403);
  assert.equal((await call("POST", `/proposals/${p.id}/submit`, undefined, { user: "alice" })).status, 200);
  assert.equal((await call("PATCH", `/proposals/${p.id}`, { title: "Too late now" }, { user: "alice" })).status, 409);
  assert.equal((await call("POST", "/reviews", { proposalId: p.id, score: 8 }, { user: "rev1", role: "reviewer" })).status, 409);
  assert.equal((await call("POST", `/proposals/${p.id}/review`, undefined, { user: "bob" })).status, 403);
  const inReview = await call("POST", `/proposals/${p.id}/review`, undefined, chair);
  assert.equal(inReview.body.status, "in-review");
  assert.equal((await call("POST", `/proposals/${p.id}/withdraw`, undefined, { user: "alice" })).status, 409);

  const reviewer = (user: string): Who => ({ user, role: "reviewer" });
  assert.equal((await call("POST", "/reviews", { proposalId: p.id, score: 8 })).status, 401);
  assert.equal((await call("POST", "/reviews", { proposalId: p.id, score: 8 }, reviewer("stranger"))).status, 403);
  assert.equal((await call("POST", "/reviews", { proposalId: p.id, score: 8 }, reviewer("insider"))).status, 403);
  assert.equal((await call("POST", "/reviews", { proposalId: p.id, score: 11 }, reviewer("rev1"))).status, 400);
  assert.equal((await call("POST", "/reviews", { proposalId: "nope", score: 5 }, reviewer("rev1"))).status, 400);
  const first = await call("POST", "/reviews", { proposalId: p.id, score: 6, comments: "Good" }, reviewer("rev1"));
  assert.equal(first.status, 201);
  assert.equal(first.body.reviewerId, "rev1");
  assert.equal((await call("POST", "/reviews", { proposalId: p.id, score: 8 }, reviewer("rev1"))).status, 409);
  assert.equal((await call("PATCH", `/reviews/${first.body.id}`, { score: 9 }, reviewer("rev2"))).status, 403);
  assert.equal((await call("PATCH", `/reviews/${first.body.id}`, { score: 8 }, reviewer("rev1"))).status, 200);
  assert.equal((await call("POST", `/proposals/${p.id}/fund`, undefined, chair)).status, 409);
  assert.equal((await call("POST", "/reviews", { proposalId: p.id, score: 9 }, reviewer("rev2"))).status, 201);
  assert.equal((await call("POST", "/reviews", { proposalId: p.id, score: 6 }, reviewer("rev3"))).status, 201);
  assert.equal((await call("POST", "/reviews", { proposalId: p.id, score: 7 }, reviewer("rev4"))).status, 409);

  const scored = await call("GET", `/proposals/${p.id}`);
  assert.equal(scored.body.reviewCount, 3);
  assert.equal(scored.body.averageScore, 7.67);
  const list = await call("GET", `/proposals/${p.id}/reviews`);
  assert.equal(list.body.length, 3);

  const found = await call("GET", "/proposals?q=STUDIO%20print&averageScore.gte=7&amountRequested.gte=12000");
  assert.equal(found.body.total, 1);
  assert.equal(found.body.items[0].id, p.id);
  assert.equal((await call("GET", "/proposals?averageScore.gte=8")).body.total, 0);
  assert.equal((await call("GET", "/proposals?status=draft")).body.total, 0);

  assert.equal((await call("DELETE", "/reviewers/" + insider.body.id, undefined, chair)).status, 204);
  const rev1 = (await call("GET", "/reviewers")).body.find((r: { userName: string }) => r.userName === "rev1");
  assert.equal((await call("DELETE", `/reviewers/${rev1.id}`, undefined, chair)).status, 409);

  const funded = await call("POST", `/proposals/${p.id}/fund`, undefined, chair);
  assert.equal(funded.status, 200);
  assert.equal(funded.body.status, "funded");
  assert.equal((await call("POST", `/proposals/${p.id}/decline`, undefined, chair)).status, 409);
  assert.equal((await call("DELETE", `/organisations/${orgA.body.id}`, undefined, chair)).status, 409);
  assert.equal((await call("GET", `/organisations/${orgA.body.id}`)).body.proposalCount, 1);
});

test("drafts can be deleted only by their applicant", async () => {
  const org = await call("POST", "/organisations", { name: "River Choir" });
  const draft = await call("POST", "/proposals", { organisationId: org.body.id, title: "Choir tour", summary, amountRequested: 5000 }, { user: "carol" });
  assert.equal(draft.status, 201);
  assert.equal((await call("DELETE", `/proposals/${draft.body.id}`, undefined, { user: "dan" })).status, 403);
  assert.equal((await call("DELETE", `/proposals/${draft.body.id}`, undefined, { user: "carol" })).status, 204);
  assert.equal((await call("GET", `/proposals/${draft.body.id}`)).status, 404);
  assert.equal((await call("DELETE", `/organisations/${org.body.id}`, undefined, chair)).status, 204);
});
