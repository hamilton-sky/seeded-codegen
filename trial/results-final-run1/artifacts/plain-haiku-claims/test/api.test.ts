import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDatabase, type Db } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let db: Db;
let server: Server;
let base = "";

before(async () => {
  db = await openDatabase();
  server = createServer(createApp(db));
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", () => ok()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>((ok) => server.close(() => ok()));
  await db.$client.close();
});

type Who = { id: string; role?: string };

async function call(method: string, path: string, who?: Who, body?: unknown) {
  const headers: Record<string, string> = {};
  if (who) headers["x-user-id"] = who.id;
  if (who?.role) headers["x-user-role"] = who.role;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(base + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? (JSON.parse(text) as Record<string, unknown>) : null };
}

const adjuster: Who = { id: "ada", role: "adjuster" };
const customer: Who = { id: "carol" };
const finance: Who = { id: "fin", role: "finance" };
const manager: Who = { id: "mia", role: "manager" };

test("a claim goes from draft to paid through the rules", async () => {
  const policy = await call("POST", "/policies", adjuster, {
    number: "CAR-1",
    holder: "Carol Ng",
    product: "car",
    coverageLimit: 5000,
  });
  assert.equal(policy.status, 201);
  const policyId = policy.body?.id as string;

  const dup = await call("POST", "/policies", adjuster, {
    number: "CAR-1",
    holder: "Someone",
    product: "car",
    coverageLimit: 1,
  });
  assert.equal(dup.status, 409);

  const made = await call("POST", "/claims", customer, {
    policyId,
    summary: "Hit a bollard",
    cause: "accident",
    incidentDate: "2026-11-01",
    fileBy: "2026-12-31",
  });
  assert.equal(made.status, 201);
  assert.equal(made.body?.status, "draft");
  assert.equal(made.body?.claimantId, "carol");
  const claimId = made.body?.id as string;

  assert.equal((await call("POST", `/claims/${claimId}/submit`, customer)).status, 409);

  const item = await call("POST", "/claim-items", customer, {
    claimId,
    description: "Bumper",
    quantity: 2,
    unitPrice: 150.1,
  });
  assert.equal(item.status, 201);
  assert.equal(item.body?.amount, 300.2);

  const sent = await call("POST", `/claims/${claimId}/submit`, customer);
  assert.equal(sent.status, 200);
  assert.equal(sent.body?.status, "submitted");
  assert.equal(sent.body?.itemCount, 1);

  const frozen = await call("POST", "/claim-items", customer, {
    claimId,
    description: "Late extra",
    quantity: 1,
    unitPrice: 1,
  });
  assert.equal(frozen.status, 409);

  assert.equal((await call("POST", `/claims/${claimId}/review`, customer)).status, 403);
  assert.equal((await call("POST", `/claims/${claimId}/review`)).status, 401);
  assert.equal((await call("POST", `/claims/${claimId}/review`, adjuster)).status, 200);

  assert.equal((await call("POST", `/claims/${claimId}/approve`, adjuster)).status, 409);

  const asm = await call("POST", "/assessments", adjuster, {
    claimId,
    recommendation: "pay",
    amount: 300.2,
    note: "Looks right",
  });
  assert.equal(asm.status, 201);
  assert.equal(asm.body?.adjusterId, "ada");

  assert.equal((await call("POST", `/claims/${claimId}/approve`, adjuster)).status, 200);
  assert.equal((await call("POST", `/claims/${claimId}/pay`, manager)).status, 403);
  const paid = await call("POST", `/claims/${claimId}/pay`, finance);
  assert.equal(paid.status, 200);
  assert.equal(paid.body?.status, "paid");

  const page = await call("GET", "/claims?status=paid&limit=5&offset=0");
  assert.equal(page.status, 200);
  assert.equal(typeof page.body?.total, "number");
  assert.ok(Array.isArray(page.body?.items));

  assert.equal((await call("DELETE", `/claims/${claimId}`, manager)).status, 204);
  assert.equal((await call("GET", `/claims/${claimId}`)).status, 404);
  assert.equal((await call("DELETE", `/policies/${policyId}`, manager)).status, 204);
});

test("bad input, unknown ids and missing identity get their own statuses", async () => {
  const notFound = await call("GET", "/claims/nope");
  assert.equal(notFound.status, 404);
  assert.equal(typeof notFound.body?.error, "string");

  const unknownPolicy = await call("POST", "/claims", customer, {
    policyId: "nope",
    summary: "x",
    cause: "theft",
    incidentDate: "2026-01-02",
  });
  assert.equal(unknownPolicy.status, 400);

  const anon = await call("POST", "/claims", undefined, {});
  assert.equal(anon.status, 401);

  const badDate = await call("POST", "/policies", adjuster, {
    number: "H-1",
    holder: "Bo",
    product: "home",
    coverageLimit: 10,
  });
  assert.equal(badDate.status, 201);
  const badClaim = await call("POST", "/claims", customer, {
    policyId: badDate.body?.id,
    summary: "x",
    cause: "fire",
    incidentDate: "2026-02-30",
  });
  assert.equal(badClaim.status, 400);
});
