import { test, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDatabase } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

const database = await openDatabase();
const app = createApp({ db: database.db, notify: () => {} });
const server = await new Promise<Server>((resolve) => {
  const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
});
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

after(async () => {
  server.close();
  await database.client.close();
});

interface Caller {
  id?: string;
  role?: string;
}

async function call(
  method: string,
  path: string,
  options: { as?: Caller; body?: unknown } = {},
): Promise<{ status: number; json: any }> {
  const headers: Record<string, string> = {};
  if (options.as?.id) headers["x-user-id"] = options.as.id;
  if (options.as?.role) headers["x-user-role"] = options.as.role;
  if (options.body !== undefined) headers["content-type"] = "application/json";
  const response = await fetch(base + path, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await response.text();
  return { status: response.status, json: text ? JSON.parse(text) : null };
}

const manager = { id: "mia", role: "manager" };
const recruiter = { id: "rey", role: "recruiter" };
const panelA = { id: "ivan", role: "interviewer" };
const panelB = { id: "jo", role: "interviewer" };

function newOpening(headcount: number) {
  return {
    title: "Backend engineer",
    department: "engineering",
    location: "Lisbon",
    headcount,
  };
}

let emailCounter = 0;
function newCandidate() {
  emailCounter += 1;
  return { fullName: "Ada Park", email: `ada${emailCounter}@example.com`, source: "referral" };
}

test("roles need the right caller and follow the hold, fill and close rules", async () => {
  const anonymous = await call("POST", "/openings", { body: newOpening(1) });
  assert.equal(anonymous.status, 401);

  const wrongRole = await call("POST", "/openings", { as: recruiter, body: newOpening(1) });
  assert.equal(wrongRole.status, 403);

  const created = await call("POST", "/openings", { as: manager, body: newOpening(1) });
  assert.equal(created.status, 201);
  assert.equal(created.json.status, "open");
  const id = created.json.id as string;

  const held = await call("POST", `/openings/${id}/hold`, { as: recruiter });
  assert.equal(held.json.status, "on-hold");
  const resumed = await call("POST", `/openings/${id}/resume`, { as: recruiter });
  assert.equal(resumed.json.status, "open");

  const fillEarly = await call("POST", `/openings/${id}/fill`, { as: manager });
  assert.equal(fillEarly.status, 409);

  const closed = await call("POST", `/openings/${id}/close`, { as: manager });
  assert.equal(closed.json.status, "closed");
  const reopened = await call("POST", `/openings/${id}/reopen`, { as: manager });
  assert.equal(reopened.json.status, "open");

  const unknown = await call("GET", "/openings/nope");
  assert.equal(unknown.status, 404);
  assert.equal(typeof unknown.json.error, "string");
});

test("applying, the interview panel, offers and hiring", async () => {
  const opening = (await call("POST", "/openings", { as: manager, body: newOpening(1) })).json;
  const candidate = (await call("POST", "/candidates", { body: newCandidate() })).json;

  const applied = await call("POST", "/applications", {
    body: { openingId: opening.id, candidateId: candidate.id, coverNote: "Hi" },
  });
  assert.equal(applied.status, 201);
  assert.equal(applied.json.stage, "applied");
  const appId = applied.json.id as string;

  const again = await call("POST", "/applications", {
    body: { openingId: opening.id, candidateId: candidate.id },
  });
  assert.equal(again.status, 409);

  const earlyWrite = await call("POST", "/interviews", {
    as: panelA,
    body: { applicationId: appId, score: 4, passed: true },
  });
  assert.equal(earlyWrite.status, 409);

  assert.equal((await call("POST", `/applications/${appId}/screen`, { as: recruiter })).json.stage, "screening");
  assert.equal((await call("POST", `/applications/${appId}/invite`, { as: recruiter })).json.stage, "interview");

  const writeA = await call("POST", "/interviews", {
    as: panelA,
    body: { applicationId: appId, score: 4, passed: true, notes: "Solid" },
  });
  assert.equal(writeA.status, 201);
  assert.equal(writeA.json.interviewerId, "ivan");

  const offerTooSoon = await call("POST", `/applications/${appId}/offer`, { as: manager });
  assert.equal(offerTooSoon.status, 409);

  const writeB = await call("POST", "/interviews", {
    as: panelB,
    body: { applicationId: appId, score: 5, passed: true },
  });
  assert.equal(writeB.status, 201);

  const editByOther = await call("PATCH", `/interviews/${writeA.json.id}`, {
    as: panelB,
    body: { score: 1 },
  });
  assert.equal(editByOther.status, 403);

  const summary = await call("GET", `/applications/${appId}`);
  assert.equal(summary.json.interviewCount, 2);
  assert.equal(summary.json.passCount, 2);
  assert.equal(summary.json.averageScore, 4.5);

  const offer = await call("POST", `/applications/${appId}/offer`, { as: manager });
  assert.equal(offer.json.stage, "offer");

  const lockedEdit = await call("PATCH", `/interviews/${writeA.json.id}`, {
    as: panelA,
    body: { score: 3 },
  });
  assert.equal(lockedEdit.status, 409);

  const hired = await call("POST", `/applications/${appId}/hire`, { as: manager });
  assert.equal(hired.json.stage, "hired");

  const filledOpening = await call("GET", `/openings/${opening.id}`);
  assert.equal(filledOpening.json.status, "filled");
  assert.equal(filledOpening.json.hiredCount, 1);

  const lateApply = await call("POST", "/applications", {
    body: { openingId: opening.id, candidateId: (await call("POST", "/candidates", { body: newCandidate() })).json.id },
  });
  assert.equal(lateApply.status, 409);
});

test("withdrawn applications can be applied for again", async () => {
  const opening = (await call("POST", "/openings", { as: manager, body: newOpening(2) })).json;
  const candidate = (await call("POST", "/candidates", { body: newCandidate() })).json;
  const first = await call("POST", "/applications", {
    body: { openingId: opening.id, candidateId: candidate.id },
  });
  const withdrawn = await call("POST", `/applications/${first.json.id}/withdraw`);
  assert.equal(withdrawn.json.stage, "withdrawn");
  const second = await call("POST", "/applications", {
    body: { openingId: opening.id, candidateId: candidate.id },
  });
  assert.equal(second.status, 201);

  const filtered = await call("GET", `/applications?openingId=${opening.id}&limit=1`);
  assert.equal(filtered.json.total, 2);
  assert.equal(filtered.json.items.length, 1);
});
