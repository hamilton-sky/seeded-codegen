import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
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
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = text;
  }
  return { status: res.status, body: json, headers: res.headers };
}

const fin = { user: "fiona", role: "finance" };
const mgr = { user: "mark", role: "manager" };
const ann = { user: "ann" };

async function upload(type: string, name: string) {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array([1, 2, 3])], { type }), name);
  const res = await fetch(base + "/files", { method: "POST", body: form, headers: { "x-user-id": "ann" } });
  return { status: res.status, body: (await res.json()) as any };
}

describe("expenses API", () => {
  let ccId = "";

  it("redirects / to /ui/", async () => {
    const res = await fetch(base + "/", { redirect: "manual" });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("location"), "/ui/");
  });

  it("only finance sets up cost centres, codes are checked and unique", async () => {
    assert.equal((await call("POST", "/cost-centres", { code: "CC-104", name: "Ops", budget: 100 })).status, 401);
    assert.equal((await call("POST", "/cost-centres", { code: "CC-104", name: "Ops", budget: 100 }, mgr)).status, 403);
    assert.equal((await call("POST", "/cost-centres", { code: "cc-104", name: "Ops", budget: 100 }, fin)).status, 400);
    const ok = await call("POST", "/cost-centres", { code: "CC-104", name: "Ops", budget: 100 }, fin);
    assert.equal(ok.status, 201);
    assert.equal(ok.body.approvedTotal, 0);
    ccId = ok.body.id;
    assert.equal((await call("POST", "/cost-centres", { code: "CC-104", name: "Dup", budget: 1 }, fin)).status, 409);
    assert.equal((await call("GET", "/cost-centres/nope")).status, 404);
    assert.equal((await call("GET", "/cost-centres/nope/expenses")).status, 404);
  });

  it("validates expenses", async () => {
    const good = { costCentreId: ccId, description: "Taxi", category: "travel", amount: 12.5, spentOn: "2026-01-02" };
    assert.equal((await call("POST", "/expenses", good)).status, 401);
    assert.equal((await call("POST", "/expenses", { ...good, amount: 12.345 }, ann)).status, 400);
    assert.equal((await call("POST", "/expenses", { ...good, amount: 0 }, ann)).status, 400);
    assert.equal((await call("POST", "/expenses", { ...good, amount: 5000.01 }, ann)).status, 400);
    assert.equal((await call("POST", "/expenses", { ...good, spentOn: "2999-01-01" }, ann)).status, 400);
    assert.equal((await call("POST", "/expenses", { ...good, costCentreId: "nope" }, ann)).status, 400);
    assert.equal((await call("POST", "/expenses", { ...good, receipt: "nope" }, ann)).status, 400);
    const res = await call("POST", "/expenses", { ...good, status: "paid", claimantId: "x", approvedBy: "y" }, ann);
    assert.equal(res.status, 201);
    assert.equal(res.body.status, "draft");
    assert.equal(res.body.claimantId, "ann");
    assert.equal(res.body.approvedBy, null);
    assert.equal(res.body.amount, 12.5);
  });

  it("runs the whole flow with receipts, budget and roles", async () => {
    assert.equal((await upload("text/plain", "a.txt")).status, 400);
    const up = await upload("image/png", "r.png");
    assert.equal(up.status, 201);
    const file = await fetch(`${base}/files/${up.body.id}`);
    assert.equal(file.status, 200);

    const exp = await call(
      "POST",
      "/expenses",
      { costCentreId: ccId, description: "Hotel", category: "lodging", amount: 80, spentOn: "2026-02-01" },
      ann,
    );
    const id = exp.body.id;
    assert.equal((await call("POST", `/expenses/${id}/submit`, undefined, ann)).status, 409, "needs a receipt");
    assert.equal((await call("PATCH", `/expenses/${id}`, { receipt: up.body.id }, mgr)).status, 403);
    assert.equal((await call("PATCH", `/expenses/${id}`, { receipt: up.body.id }, ann)).status, 200);
    assert.equal((await call("POST", `/expenses/${id}/submit`, undefined, ann)).status, 200);
    assert.equal((await call("PATCH", `/expenses/${id}`, { description: "Changed" }, ann)).status, 409);
    assert.equal((await call("POST", `/expenses/${id}/approve`, undefined, ann)).status, 403);
    assert.equal((await call("POST", `/expenses/${id}/approve`, undefined, { user: "ann", role: "manager" })).status, 403);
    const rej = await call("POST", `/expenses/${id}/reject`, undefined, mgr);
    assert.equal(rej.body.status, "rejected");
    assert.equal((await call("POST", `/expenses/${id}/reopen`, undefined, ann)).body.status, "draft");
    await call("POST", `/expenses/${id}/submit`, undefined, ann);
    const appr = await call("POST", `/expenses/${id}/approve`, undefined, mgr);
    assert.equal(appr.status, 200);
    assert.equal(appr.body.approvedBy, "mark");
    assert.equal((await call("GET", `/cost-centres/${ccId}`)).body.approvedTotal, 80);

    const big = await call(
      "POST",
      "/expenses",
      { costCentreId: ccId, description: "Lunch", category: "meals", amount: 25, spentOn: "2026-02-02" },
      ann,
    );
    await call("POST", `/expenses/${big.body.id}/submit`, undefined, ann);
    assert.equal((await call("POST", `/expenses/${big.body.id}/approve`, undefined, mgr)).status, 409, "over budget");

    assert.equal((await call("POST", `/expenses/${id}/pay`, undefined, mgr)).status, 403);
    assert.equal((await call("POST", `/expenses/${id}/pay`, undefined, fin)).body.status, "paid");
    assert.equal((await call("POST", `/expenses/${id}/reject`, undefined, mgr)).status, 409);
    assert.equal((await call("DELETE", `/expenses/${id}`, undefined, ann)).status, 409);
    assert.equal((await call("DELETE", `/cost-centres/${ccId}`, undefined, fin)).status, 409);
  });

  it("filters, pages and downloads", async () => {
    const page = await call("GET", "/expenses?limit=1&offset=0&status=draft,submitted");
    assert.equal(page.status, 200);
    assert.equal(page.body.items.length, 1);
    assert.equal(page.body.total, 2);
    const ranged = await call("GET", "/expenses?amount.gte=50&spentOn.gte=2026-02-01&spentOn.lt=2026-02-02");
    assert.equal(ranged.body.total, 1);
    assert.equal((await call("GET", "/expenses?status=bogus")).status, 400);
    assert.equal((await call("GET", "/expenses.csv")).status, 401);
    assert.equal((await call("GET", "/expenses.csv", undefined, ann)).status, 403);
    const csv = await call("GET", "/expenses.csv?status=paid", undefined, fin);
    assert.equal(csv.status, 200);
    const lines = String(csv.body).trim().split(/\r?\n/);
    assert.match(lines[0], /description/);
    assert.equal(lines.length, 2);
  });

  it("answers JSON for unknown routes", async () => {
    const res = await call("GET", "/nothing-here");
    assert.equal(res.status, 404);
    assert.ok(res.body.error);
  });
});
