import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDb } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";
import { closeExpiredOpenings } from "../src/server/views.ts";
import { hrEvents } from "../src/server/hr.ts";

process.env.NODE_ENV = "test";

let server: Server;
let base = "";
let closeDb: () => Promise<void>;
let dbRef: Awaited<ReturnType<typeof openDb>>["db"];

const manager = { "x-user-id": "mia", "x-user-role": "manager" };
const recruiter = { "x-user-id": "rob", "x-user-role": "recruiter" };
const ivA = { "x-user-id": "ian", "x-user-role": "interviewer" };
const ivB = { "x-user-id": "ivy", "x-user-role": "interviewer" };
const anon = { "x-user-id": "cand" };

async function call(method: string, path: string, headers: Record<string, string> = {}, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: { ...headers, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });
  const text = await res.text();
  return { status: res.status, body: text && res.headers.get("content-type")?.includes("json") ? JSON.parse(text) : null, headers: res.headers };
}

before(async () => {
  const opened = await openDb();
  dbRef = opened.db;
  closeDb = opened.close;
  server = createApp(opened.db).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise((r) => server.close(r));
  await closeDb();
});

test("redirects / to /ui/ and answers JSON 404s", async () => {
  const r = await call("GET", "/");
  assert.equal(r.status, 302);
  assert.equal(r.headers.get("location"), "/ui/");
  const missing = await call("GET", "/openings/nope");
  assert.equal(missing.status, 404);
  assert.ok(missing.body.error);
});

test("serves the built UI under /ui/ and JSON errors elsewhere", async () => {
  for (const p of ["/ui/", "/ui/openings", "/ui/applications/abc/edit"]) {
    const r = await fetch(base + p);
    assert.equal(r.status, 200, p);
    assert.match(await r.text(), /<div id="root">/);
  }
  const asset = await call("GET", "/ui/assets/nope.js");
  assert.equal(asset.status, 404);
  assert.ok(asset.body.error);
  const res = await fetch(base + "/openings", {
    method: "POST",
    headers: { ...manager, "content-type": "application/json" },
    body: "{bad",
  });
  assert.equal(res.status, 400);
  assert.ok(((await res.json()) as { error: string }).error);
  const wrong = await call("POST", "/openings", manager, { title: "x", department: "sales", location: "L", headcount: "2" });
  assert.equal(wrong.status, 400);
  assert.equal((await call("GET", "/applications?limit=abc")).status, 400);
  assert.equal((await call("GET", "/interviews?passed=maybe")).status, 400);
  assert.equal((await call("GET", "/openings/nope/applications")).status, 404);
});

test("a role's life: apply, interview, offer, hire, fill", async () => {
  assert.equal((await call("POST", "/openings", {}, {})).status, 401);
  assert.equal((await call("POST", "/openings", recruiter, {})).status, 403);
  assert.equal(
    (await call("POST", "/openings", manager, { title: "SRE", department: "ops", location: "Remote", headcount: 1 })).status,
    400,
  );
  const o = await call("POST", "/openings", manager, {
    title: "SRE", department: "engineering", location: "Remote", headcount: 1, status: "closed",
  });
  assert.equal(o.status, 201);
  assert.equal(o.body.status, "open");
  assert.equal(o.body.closesOn, null);
  const opening = o.body;

  const c = await call("POST", "/candidates", anon, { fullName: "Ada Park", email: "ada@example.com", source: "referral" });
  assert.equal(c.status, 201);
  assert.equal(
    (await call("POST", "/candidates", anon, { fullName: "Ada 2", email: "ADA@example.com", source: "agency" })).status,
    409,
  );

  const a = await call("POST", "/applications", anon, { openingId: opening.id, candidateId: c.body.id, coverNote: "Hi", stage: "hired" });
  assert.equal(a.status, 201);
  assert.equal(a.body.stage, "applied");
  assert.equal(a.body.averageScore, null);
  assert.equal((await call("POST", "/applications", anon, { openingId: opening.id, candidateId: c.body.id })).status, 409);
  assert.equal((await call("POST", "/applications", anon, { openingId: "nope", candidateId: c.body.id })).status, 400);
  assert.ok(hrEvents.some((e) => e.type === "application.created" && e.data.applicationId === a.body.id));

  const id = a.body.id;
  assert.equal((await call("POST", `/applications/${id}/invite`, recruiter)).status, 409);
  assert.equal((await call("POST", `/applications/${id}/screen`, ivA)).status, 403);
  assert.equal((await call("POST", `/applications/${id}/screen`, recruiter)).body.stage, "screening");
  assert.equal((await call("POST", `/applications/${id}/invite`, recruiter)).body.stage, "interview");

  const w1 = await call("POST", "/interviews", ivA, { applicationId: id, score: 4, passed: true, notes: "good", interviewerId: "x" });
  assert.equal(w1.status, 201);
  assert.equal(w1.body.interviewerId, "ian");
  assert.equal((await call("POST", "/interviews", ivA, { applicationId: id, score: 6, passed: true })).status, 400);
  assert.equal((await call("POST", `/applications/${id}/offer`, manager)).status, 409);
  await call("POST", "/interviews", ivB, { applicationId: id, score: 5, passed: true });
  assert.equal((await call("PATCH", `/interviews/${w1.body.id}`, ivB, { score: 1 })).status, 403);
  assert.equal((await call("PATCH", `/interviews/${w1.body.id}`, ivA, { score: 3 })).body.score, 3);

  const view = (await call("GET", `/applications/${id}`)).body;
  assert.deepEqual([view.interviewCount, view.passCount, view.averageScore], [2, 2, 4]);
  assert.equal((await call("GET", "/interviews?passed=false")).body.length, 0);

  assert.equal((await call("POST", `/applications/${id}/offer`, recruiter)).status, 403);
  assert.equal((await call("POST", `/applications/${id}/offer`, manager)).body.stage, "offer");
  assert.equal((await call("PATCH", `/interviews/${w1.body.id}`, ivA, { score: 2 })).status, 409);
  assert.equal((await call("POST", `/applications/${id}/hire`, manager)).body.stage, "hired");
  assert.ok(hrEvents.some((e) => e.type === "application.hired"));
  assert.equal((await call("POST", `/applications/${id}/reject`, manager)).status, 409);

  const after = (await call("GET", `/openings/${opening.id}`)).body;
  assert.equal(after.status, "filled");
  assert.equal(after.hiredCount, 1);
  assert.equal(after.applicationCount, 1);
  assert.equal((await call("DELETE", `/openings/${opening.id}`, manager)).status, 409);

  const page = await call("GET", `/applications?openingId=${opening.id}&limit=5`);
  assert.equal(page.body.total, 1);
  assert.equal(page.body.items.length, 1);

  assert.equal((await call("DELETE", `/candidates/${c.body.id}`, recruiter)).status, 403);
  assert.equal((await call("DELETE", `/candidates/${c.body.id}`, manager)).status, 204);
  assert.equal((await call("GET", `/applications/${id}`)).status, 404);
  assert.equal((await call("GET", `/interviews/${w1.body.id}`)).status, 404);
  assert.equal((await call("DELETE", `/openings/${opening.id}`, manager)).status, 204);
});

test("holds, fills early only after a hire, and closes past their date", async () => {
  const o = (await call("POST", "/openings", manager, {
    title: "AE", department: "sales", location: "Berlin", headcount: 3, closesOn: "2000-01-01",
  })).body;
  assert.equal((await call("POST", `/openings/${o.id}/hold`, recruiter)).body.status, "on-hold");
  assert.equal((await call("POST", `/openings/${o.id}/hold`, recruiter)).status, 409);
  assert.equal((await call("POST", `/openings/${o.id}/resume`, recruiter)).body.status, "open");
  assert.equal((await call("POST", `/openings/${o.id}/fill`, manager)).status, 409);
  assert.equal((await call("GET", "/openings?department=sales&location=Berlin")).body.length, 1);
  await closeExpiredOpenings(dbRef, "2026-01-01");
  assert.equal((await call("GET", `/openings/${o.id}`)).body.status, "closed");
  assert.equal((await call("POST", `/openings/${o.id}/reopen`, manager)).body.status, "open");
});
