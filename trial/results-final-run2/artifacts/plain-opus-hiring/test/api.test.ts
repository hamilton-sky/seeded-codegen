import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import { existsSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { openDb } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";
import type { HrEvent } from "../src/server/hr.ts";
import { closeExpiredOpenings } from "../src/server/store.ts";

let server: Server;
let base = "";
const hrEvents: HrEvent[] = [];
let db: Awaited<ReturnType<typeof openDb>>;

const manager = { "x-user-id": "maria", "x-user-role": "manager" };
const recruiter = { "x-user-id": "rob", "x-user-role": "recruiter" };
const ivA = { "x-user-id": "ian", "x-user-role": "interviewer" };
const ivB = { "x-user-id": "ines", "x-user-role": "interviewer" };

async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(body !== undefined ? { "content-type": "application/json" } : {}), ...headers },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    redirect: "manual",
  });
  const text = await res.text();
  const json = (res.headers.get("content-type") ?? "").includes("json");
  return { status: res.status, body: text && json ? JSON.parse(text) : null, headers: res.headers };
}

before(async () => {
  db = await openDb();
  const app = createApp(db, { notifyHr: (e) => hrEvents.push(e) });
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

async function newOpening(headcount = 1, extra: Record<string, unknown> = {}) {
  const r = await call(
    "POST",
    "/openings",
    { title: "Engineer", department: "engineering", location: "Berlin", headcount, ...extra },
    manager,
  );
  assert.equal(r.status, 201);
  return r.body;
}

let emailN = 0;
async function newCandidate() {
  const r = await call("POST", "/candidates", { fullName: "Ada Park", email: `ada${++emailN}@x.io`, source: "referral" });
  assert.equal(r.status, 201);
  return r.body;
}

describe("hiring pipeline API", () => {
  it("redirects / to /ui/ and answers JSON 404s", async () => {
    const r = await call("GET", "/");
    assert.equal(r.status, 302);
    assert.equal(r.headers.get("location"), "/ui/");
    const nf = await call("GET", "/openings/nope");
    assert.equal(nf.status, 404);
    assert.ok(nf.body.error);
  });

  it("serves the built UI for client routes under /ui/", { skip: !existsSync("dist/web/index.html") }, async () => {
    for (const path of ["/ui/", "/ui/openings/new", "/ui/applications/abc/edit"]) {
      const res = await fetch(base + path);
      assert.equal(res.status, 200, path);
      assert.match(await res.text(), /<div id="root">/);
    }
    assert.equal((await fetch(base + "/ui/assets/missing.js")).status, 404);
  });

  it("guards role creation and validates input", async () => {
    assert.equal((await call("POST", "/openings", { title: "x" })).status, 401);
    assert.equal((await call("POST", "/openings", { title: "x" }, recruiter)).status, 403);
    const bad = await call("POST", "/openings", { title: "x", department: "hr", location: "y", headcount: 1 }, manager);
    assert.equal(bad.status, 400);
    assert.ok(bad.body.error);
    const o = await newOpening(2, { status: "closed", closesOn: "2030-01-01" });
    assert.equal(o.status, "open");
    assert.equal(o.applicationCount, 0);
    assert.equal(o.hiredCount, 0);
  });

  it("enforces unique emails", async () => {
    const c = await newCandidate();
    const dup = await call("POST", "/candidates", { fullName: "B", email: c.email, source: "agency" });
    assert.equal(dup.status, 409);
  });

  it("runs an application from applied to hired and fills the role", async () => {
    const o = await newOpening(1);
    const c = await newCandidate();
    const a = await call("POST", "/applications", { openingId: o.id, candidateId: c.id, coverNote: "hi", stage: "hired" });
    assert.equal(a.status, 201);
    assert.equal(a.body.stage, "applied");
    assert.equal(hrEvents.at(-1)?.type, "application.created");
    const id = a.body.id;

    assert.equal((await call("POST", "/applications", { openingId: o.id, candidateId: c.id })).status, 409);
    assert.equal((await call("POST", `/applications/${id}/screen`)).status, 401);
    assert.equal((await call("POST", `/applications/${id}/screen`, undefined, recruiter)).body.stage, "screening");
    assert.equal((await call("POST", `/applications/${id}/invite`, undefined, recruiter)).body.stage, "interview");

    const w1 = await call("POST", "/interviews", { applicationId: id, score: 4, passed: true, notes: "good", interviewerId: "x" }, ivA);
    assert.equal(w1.status, 201);
    assert.equal(w1.body.interviewerId, "ian");
    assert.equal((await call("POST", `/applications/${id}/offer`, undefined, manager)).status, 409);
    assert.equal((await call("PATCH", `/interviews/${w1.body.id}`, { score: 5 }, ivB)).status, 403);
    assert.equal((await call("PATCH", `/interviews/${w1.body.id}`, { score: 5 }, ivA)).body.score, 5);
    await call("POST", "/interviews", { applicationId: id, score: 2, passed: true }, ivB);

    const app = await call("GET", `/applications/${id}`);
    assert.equal(app.body.interviewCount, 2);
    assert.equal(app.body.passCount, 2);
    assert.equal(app.body.averageScore, 3.5);

    assert.equal((await call("POST", `/applications/${id}/offer`, undefined, recruiter)).status, 403);
    assert.equal((await call("POST", `/applications/${id}/offer`, undefined, manager)).body.stage, "offer");
    assert.equal((await call("PATCH", `/interviews/${w1.body.id}`, { score: 1 }, ivA)).status, 409);
    assert.equal((await call("POST", `/applications/${id}/hire`, undefined, manager)).body.stage, "hired");
    assert.equal(hrEvents.at(-1)?.type, "candidate.hired");
    assert.equal((await call("POST", `/applications/${id}/withdraw`)).status, 409);

    const after = await call("GET", `/openings/${o.id}`);
    assert.equal(after.body.status, "filled");
    assert.equal(after.body.hiredCount, 1);
    assert.equal(after.body.applicationCount, 1);
    assert.equal((await call("DELETE", `/openings/${o.id}`, undefined, manager)).status, 409);
    assert.equal((await call("GET", `/openings/${o.id}/applications`)).body.length, 1);
  });

  it("allows reapplying after a withdrawal, only while open", async () => {
    const o = await newOpening(3);
    const c = await newCandidate();
    const a = await call("POST", "/applications", { openingId: o.id, candidateId: c.id });
    assert.equal((await call("POST", `/applications/${a.body.id}/withdraw`)).body.stage, "withdrawn");
    assert.equal((await call("POST", "/applications", { openingId: o.id, candidateId: c.id })).status, 201);
    assert.equal((await call("POST", `/openings/${o.id}/fill`, undefined, manager)).status, 409);
    assert.equal((await call("POST", `/openings/${o.id}/hold`, undefined, recruiter)).body.status, "on-hold");
    const c2 = await newCandidate();
    assert.equal((await call("POST", "/applications", { openingId: o.id, candidateId: c2.id })).status, 409);
    assert.equal((await call("POST", "/applications", { openingId: "nope", candidateId: c2.id })).status, 400);
  });

  it("pages and filters applications", async () => {
    const r = await call("GET", "/applications?limit=1&offset=0");
    assert.equal(r.status, 200);
    assert.equal(r.body.items.length, 1);
    assert.ok(r.body.total >= 3);
    const hired = await call("GET", "/applications?stage=hired");
    assert.ok(hired.body.items.every((a: { stage: string }) => a.stage === "hired"));
    const passed = await call("GET", "/interviews?passed=true");
    assert.ok(passed.body.length >= 2);
  });

  it("deletes candidates with their applications", async () => {
    const o = await newOpening(1);
    const c = await newCandidate();
    await call("POST", "/applications", { openingId: o.id, candidateId: c.id });
    assert.equal((await call("DELETE", `/candidates/${c.id}`, undefined, recruiter)).status, 403);
    assert.equal((await call("DELETE", `/candidates/${c.id}`, undefined, manager)).status, 204);
    assert.equal((await call("GET", `/candidates/${c.id}/applications`)).status, 404);
    assert.equal((await call("GET", `/openings/${o.id}`)).body.applicationCount, 0);
  });

  it("closes roles past their closing date", async () => {
    const o = await newOpening(1, { closesOn: "2020-01-01" });
    await closeExpiredOpenings(db, "2026-01-01");
    assert.equal((await call("GET", `/openings/${o.id}`)).body.status, "closed");
  });
});
