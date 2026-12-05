import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base: string;

before(async () => {
  const db = await openDb();
  server = createApp(db).listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : undefined };
}

test("supplier and contract lifecycle", async () => {
  const sup = await call("POST", "/suppliers", { name: "Clean Co", website: "https://clean.example", phone: "+31 20 000" });
  assert.equal(sup.status, 201);
  assert.equal(sup.json.contractCount, 0);

  const dup = await call("POST", "/suppliers", { name: "Clean Co" });
  assert.equal(dup.status, 409);

  const badSite = await call("POST", "/suppliers", { name: "Other", website: "clean.example" });
  assert.equal(badSite.status, 400);
  assert.ok(badSite.json.fields.website);

  const contractBody = {
    supplierId: sup.json.id,
    title: "Linen laundry",
    annualValue: 1200.5,
    startDate: "2026-01-01",
    endDate: "2027-01-01",
    noticeDays: 60,
    renewalMonths: 12,
    owner: "ops@example.com",
    status: "active",
  };

  const badEnd = await call("POST", "/contracts", { ...contractBody, endDate: "2025-12-31" });
  assert.equal(badEnd.status, 400);
  assert.ok(badEnd.json.fields.endDate);

  const created = await call("POST", "/contracts", contractBody);
  assert.equal(created.status, 201);
  assert.match(created.json.reference, /^CT-\d{4}-\d{4}$/);
  assert.equal(created.json.status, "draft");
  assert.equal(created.json.noticeBy, "2026-11-02");
  assert.equal(created.json.annualValue, 1200.5);

  const noDoc = await call("POST", `/contracts/${created.json.id}/activate`);
  assert.equal(noDoc.status, 409);

  const pdf = new FormData();
  pdf.append("file", new Blob(["%PDF-1.4\n%test"], { type: "application/pdf" }), "signed.pdf");
  const up = await fetch(`${base}/files`, { method: "POST", body: pdf });
  assert.equal(up.status, 201);
  const upload = (await up.json()) as { id: string };

  const notPdf = new FormData();
  notPdf.append("file", new Blob(["hello"], { type: "text/plain" }), "note.txt");
  const bad = await fetch(`${base}/files`, { method: "POST", body: notPdf });
  assert.equal(bad.status, 400);

  const patched = await call("PATCH", `/contracts/${created.json.id}`, { document: upload.id });
  assert.equal(patched.status, 200);

  const activated = await call("POST", `/contracts/${created.json.id}/activate`);
  assert.equal(activated.status, 200);
  assert.equal(activated.json.status, "active");

  const supAfter = await call("GET", `/suppliers/${sup.json.id}`);
  assert.equal(supAfter.json.contractCount, 1);
  assert.equal(supAfter.json.activeValue, 1200.5);

  const renewed = await call("POST", `/contracts/${created.json.id}/renew`);
  assert.equal(renewed.json.endDate, "2028-01-01");

  const search = await call("GET", "/contracts?q=LINEN%20laundry");
  assert.equal(search.json.total, 1);

  const delSup = await call("DELETE", `/suppliers/${sup.json.id}`);
  assert.equal(delSup.status, 409);

  const delActive = await call("DELETE", `/contracts/${created.json.id}`);
  assert.equal(delActive.status, 409);

  const unknown = await call("GET", "/contracts/nope");
  assert.equal(unknown.status, 404);
});
