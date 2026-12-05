import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDatabase } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";
import { addDays, addMonths, today } from "../src/shared/dates.ts";

let server: Server;
let base = "";

before(async () => {
  const { db } = await openDatabase();
  server = createApp(db).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

async function upload(content: string, name: string, type: string) {
  const form = new FormData();
  form.append("file", new Blob([content], { type }), name);
  const res = await fetch(base + "/files", { method: "POST", body: form });
  return { status: res.status, body: await res.json() };
}

test("date helpers", () => {
  assert.equal(addMonths("2026-01-31", 1), "2026-02-28");
  assert.equal(addMonths("2026-03-15", 12), "2027-03-15");
  assert.equal(addDays("2026-03-01", -1), "2026-02-28");
});

test("suppliers: create, validate, unique name, counts", async () => {
  const bad = await call("POST", "/suppliers", { name: "", website: "ftp://x.org" });
  assert.equal(bad.status, 400);
  assert.ok(bad.body.fields.name);
  assert.ok(bad.body.fields.website);

  const ok = await call("POST", "/suppliers", { name: "Linen Co", website: "https://linen.example" });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.contractCount, 0);
  assert.equal(ok.body.activeValue, 0);

  const dup = await call("POST", "/suppliers", { name: "Linen Co" });
  assert.equal(dup.status, 409);
  assert.equal((await call("GET", "/suppliers/nope")).status, 404);
  assert.equal((await call("GET", "/suppliers/nope/contracts")).status, 404);
});

test("contracts: lifecycle, references and rules", async () => {
  const s = (await call("POST", "/suppliers", { name: "Food Partners" })).body;
  const end = addDays(today(), 120);
  const valid = {
    supplierId: s.id,
    title: "Breakfast supplies",
    annualValue: 1200.5,
    startDate: addDays(today(), -245),
    endDate: end,
    owner: "ana@hotels.example",
    status: "active",
  };

  const bad = await call("POST", "/contracts", { ...valid, title: "ab", endDate: valid.startDate, annualValue: 1.001 });
  assert.equal(bad.status, 400);
  assert.ok(bad.body.fields.title && bad.body.fields.endDate && bad.body.fields.annualValue);
  assert.equal((await call("POST", "/contracts", { ...valid, supplierId: "nope" })).body.fields.supplierId !== undefined, true);

  const created = await call("POST", "/contracts", valid);
  assert.equal(created.status, 201);
  const c = created.body;
  assert.equal(c.status, "draft");
  assert.equal(c.noticeDays, 60);
  assert.equal(c.renewalMonths, 12);
  assert.equal(c.annualValue, 1200.5);
  assert.match(c.reference, new RegExp(`^CT-${new Date().getFullYear()}-\\d{4}$`));
  assert.equal(c.noticeBy, addDays(end, -60));

  assert.equal((await call("POST", `/contracts/${c.id}/activate`)).status, 409);

  const txt = await upload("hello", "a.txt", "text/plain");
  assert.equal(txt.status, 201);
  assert.equal((await call("PATCH", `/contracts/${c.id}`, { document: txt.body.id })).body.fields.document !== undefined, true);
  const pdf = await upload("%PDF-1.4 test", "signed.pdf", "application/pdf");
  const patched = await call("PATCH", `/contracts/${c.id}`, { document: pdf.body.id, reference: "X" });
  assert.equal(patched.status, 200);
  assert.equal(patched.body.reference, c.reference);

  const active = await call("POST", `/contracts/${c.id}/activate`);
  assert.equal(active.body.status, "active");
  assert.equal((await call("GET", `/suppliers/${s.id}`)).body.activeValue, 1200.5);
  assert.equal((await call("DELETE", `/contracts/${c.id}`)).status, 409);
  assert.equal((await call("DELETE", `/suppliers/${s.id}`)).status, 409);
  assert.equal((await call("POST", `/contracts/${c.id}/expire`)).status, 409);

  const renewed = await call("POST", `/contracts/${c.id}/renew`);
  assert.equal(renewed.body.endDate, addMonths(end, 12));

  const list = await call("GET", `/contracts?q=SUPPLIES breakfast&status=active&noticeBy.gte=${today()}`);
  assert.equal(list.body.total, 1);
  assert.equal((await call("GET", "/contracts?annualValue.gte=abc")).status, 400);

  const terminated = await call("POST", `/contracts/${c.id}/terminate`);
  assert.equal(terminated.body.status, "terminated");
  assert.equal((await call("PATCH", `/contracts/${c.id}`, { title: "Changed title" })).status, 409);

  const late = (await call("POST", "/contracts", { ...valid, endDate: addDays(today(), 10), document: pdf.body.id })).body;
  await call("POST", `/contracts/${late.id}/activate`);
  assert.equal((await call("POST", `/contracts/${late.id}/terminate`)).status, 409);
});
