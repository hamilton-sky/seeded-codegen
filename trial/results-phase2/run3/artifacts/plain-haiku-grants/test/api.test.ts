import { test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { openDatabase } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

test("panel rules over HTTP", async () => {
  const { client, db } = await openDatabase();
  const server = createApp(db).listen(0);
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  const base = `http://127.0.0.1:${port}`;

  const call = async (
    method: string,
    path: string,
    user?: string,
    role?: string,
    body?: unknown,
  ): Promise<{ status: number; body: any }> => {
    const headers: Record<string, string> = {};
    if (user) headers["x-user-id"] = user;
    if (role) headers["x-user-role"] = role;
    if (body !== undefined) headers["content-type"] = "application/json";
    const res = await fetch(base + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : undefined };
  };

  try {
    assert.equal((await call("POST", "/organisations", undefined, undefined, { name: "Anon" })).status, 401);

    const harbour = await call("POST", "/organisations", "ana", undefined, {
      name: "Harbour Arts",
      website: "https://harbour.example",
    });
    assert.equal(harbour.status, 201);
    assert.equal(harbour.body.proposalCount, 0);
    assert.equal((await call("POST", "/organisations", "ana", undefined, { name: "Harbour Arts" })).status, 409);
    assert.equal((await call("POST", "/organisations", "ana", undefined, { name: "Bad", website: "ftp://x" })).status, 400);
    const riverside = await call("POST", "/organisations", "ben", undefined, { name: "Riverside" });
    assert.equal(riverside.status, 201);

    const reviewerBody = (userName: string, organisationId: string) => ({ userName, fullName: userName, organisationId });
    assert.equal((await call("POST", "/reviewers", "ana", "reviewer", reviewerBody("rev0", harbour.body.id))).status, 403);
    const rev0 = await call("POST", "/reviewers", "chair", "chair", reviewerBody("rev0", harbour.body.id));
    assert.equal(rev0.status, 201);
    for (const name of ["rev1", "rev2", "rev3", "rev4"]) {
      assert.equal((await call("POST", "/reviewers", "chair", "chair", reviewerBody(name, riverside.body.id))).status, 201);
    }

    const proposal = await call("POST", "/proposals", "ana", undefined, {
      organisationId: harbour.body.id,
      title: "Community mural",
      summary: "a".repeat(200),
      amountRequested: 12500.5,
      status: "funded",
    });
    assert.equal(proposal.status, 201);
    assert.equal(proposal.body.status, "draft");
    assert.equal(proposal.body.amountRequested, 12500.5);
    const pid = proposal.body.id;

    assert.equal((await call("POST", `/proposals/${pid}/submit`, "ben")).status, 403);
    assert.equal((await call("POST", `/proposals/${pid}/submit`, "ana")).body.status, "submitted");
    assert.equal((await call("POST", `/proposals/${pid}/review`, "ana", "reviewer")).status, 403);
    assert.equal((await call("POST", `/proposals/${pid}/review`, "chair", "chair")).body.status, "in-review");

    const score = (user: string, value: number) =>
      call("POST", "/reviews", user, "reviewer", { proposalId: pid, score: value });
    assert.equal((await score("rev0", 9)).status, 403);
    const first = await score("rev1", 8);
    assert.equal(first.status, 201);
    assert.equal((await score("rev1", 5)).status, 409);
    assert.equal((await score("rev2", 7)).status, 201);
    assert.equal((await score("rev3", 9)).status, 201);
    assert.equal((await score("rev4", 9)).status, 409);

    const after = await call("GET", `/proposals/${pid}`);
    assert.equal(after.body.reviewCount, 3);
    assert.equal(after.body.averageScore, 8);

    assert.equal((await call("PATCH", `/reviews/${first.body.id}`, "rev1", "reviewer", { score: 6 })).body.score, 6);
    assert.equal((await call("POST", `/proposals/${pid}/fund`, "chair", "chair")).body.status, "funded");

    const search = await call("GET", "/proposals?q=MURAL%20community&averageScore.gte=5");
    assert.equal(search.body.total, 1);
    assert.equal((await call("GET", "/proposals?status=draft")).body.total, 0);
    assert.equal((await call("GET", "/proposals/nope")).status, 404);
    assert.equal((await call("GET", "/proposals/nope/reviews")).status, 404);
    assert.equal((await call("DELETE", `/reviewers/${rev0.body.id}`, "chair", "chair")).status, 204);
  } finally {
    server.closeAllConnections();
    server.close();
    await client.close();
  }
});
