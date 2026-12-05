import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { openDatabase } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

const CHAIR = { "x-user-id": "chair1", "x-user-role": "chair" };
const APPLICANT = { "x-user-id": "applicant1" };
const LONG_SUMMARY = "Words ".repeat(50).trim(); // 299 characters, within 200 to 20000

async function start() {
  const db = await openDatabase();
  const server = createApp(db).listen(0);
  const { port } = server.address() as AddressInfo;
  const base = `http://127.0.0.1:${port}`;
  const call = async (method: string, path: string, headers: Record<string, string> = {}, body?: unknown) => {
    const res = await fetch(base + path, {
      method,
      headers: { ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : undefined };
  };
  return { call, close: () => new Promise<void>((resolve) => server.close(() => resolve())) };
}

test("organisations: names are unique, websites must be http(s), only the chair changes them", async () => {
  const { call, close } = await start();
  try {
    const created = await call("POST", "/organisations", {}, { name: "Riverside Players", website: "https://example.org" });
    assert.equal(created.status, 201);
    assert.equal(created.body.proposalCount, 0);

    assert.equal((await call("POST", "/organisations", {}, { name: "Riverside Players" })).status, 409);
    assert.equal((await call("POST", "/organisations", {}, { name: "Other", website: "example.org" })).status, 400);

    assert.equal((await call("PATCH", `/organisations/${created.body.id}`, APPLICANT, { name: "X" })).status, 403);
    assert.equal((await call("PATCH", `/organisations/${created.body.id}`, {}, { name: "X" })).status, 401);
    assert.equal((await call("GET", "/organisations/nope")).status, 404);
  } finally {
    await close();
  }
});

test("applications: applicant submits, chair sends for review, reviewers score, chair funds at 7 or more", async () => {
  const { call, close } = await start();
  try {
    const org = (await call("POST", "/organisations", {}, { name: "Harbour Arts" })).body;
    const home = (await call("POST", "/organisations", {}, { name: "Hillside Choir" })).body;
    for (const userName of ["r1", "r2", "r3"]) {
      const r = await call("POST", "/reviewers", CHAIR, { userName, fullName: userName, organisationId: home.id });
      assert.equal(r.status, 201);
    }

    const bad = await call("POST", "/proposals", APPLICANT, {
      organisationId: org.id, title: "Harbour mural", summary: LONG_SUMMARY, amountRequested: 1500.005,
    });
    assert.equal(bad.status, 400);

    const made = await call("POST", "/proposals", APPLICANT, {
      organisationId: org.id, title: "Harbour mural", summary: LONG_SUMMARY, amountRequested: 12500.5,
      status: "funded", applicantId: "someone-else",
    });
    assert.equal(made.status, 201);
    assert.equal(made.body.status, "draft");
    assert.equal(made.body.applicantId, "applicant1");
    const id = made.body.id;

    assert.equal((await call("POST", `/proposals/${id}/submit`, CHAIR)).status, 403);
    assert.equal((await call("POST", `/proposals/${id}/submit`, APPLICANT)).body.status, "submitted");
    assert.equal((await call("POST", `/proposals/${id}/review`, CHAIR)).body.status, "in-review");

    const score = (userName: string, value: number) =>
      call("POST", "/reviews", { "x-user-id": userName, "x-user-role": "reviewer" }, { proposalId: id, score: value });
    assert.equal((await call("POST", "/reviews", { "x-user-id": "stranger" }, { proposalId: id, score: 5 })).status, 403);
    assert.equal((await score("r1", 8)).status, 201);
    assert.equal((await score("r1", 9)).status, 409);
    assert.equal((await score("r2", 6)).status, 201);
    assert.equal((await score("r3", 6)).status, 201);
    assert.equal((await call("POST", `/proposals/${id}/fund`, CHAIR)).status, 409); // average 6.67

    const shown = (await call("GET", `/proposals/${id}`)).body;
    assert.equal(shown.reviewCount, 3);
    assert.equal(shown.averageScore, 6.67);
    assert.equal((await call("POST", `/proposals/${id}/decline`, CHAIR)).body.status, "declined");
  } finally {
    await close();
  }
});

test("proposals search and filter, paged as {items, total}", async () => {
  const { call, close } = await start();
  try {
    const org = (await call("POST", "/organisations", {}, { name: "Mill Theatre" })).body;
    await call("POST", "/proposals", APPLICANT, { organisationId: org.id, title: "Summer festival", summary: LONG_SUMMARY, amountRequested: 4000 });
    await call("POST", "/proposals", APPLICANT, { organisationId: org.id, title: "Winter lights", summary: LONG_SUMMARY, amountRequested: 90000 });

    const found = await call("GET", "/proposals?q=FESTIVAL%20summer");
    assert.equal(found.body.total, 1);
    assert.equal(found.body.items[0].title, "Summer festival");

    const range = await call("GET", "/proposals?amountRequested.gte=5000&amountRequested.lte=100000&limit=1");
    assert.equal(range.body.total, 1);
    assert.equal(range.body.items[0].title, "Winter lights");

    const all = await call("GET", "/proposals");
    assert.equal(all.body.total, 2);
    assert.equal(all.body.items.length, 2);
  } finally {
    await close();
  }
});
