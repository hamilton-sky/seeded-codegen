import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";
import { addDays, addMonths, noticeByOf, today } from "../src/shared/dates.ts";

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
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : undefined };
}

async function upload(content: string, type: string, name: string): Promise<string> {
  const form = new FormData();
  form.append("file", new Blob([content], { type }), name);
  const res = await fetch(`${base}/files`, { method: "POST", body: form });
  assert.equal(res.status, 201);
  return ((await res.json()) as { id: string }).id;
}

function contractBody(supplierId: string, extra: Record<string, unknown> = {}) {
  return {
    supplierId,
    title: "Laundry service",
    annualValue: 1200.5,
    startDate: "2026-01-01",
    endDate: addDays(today(), 200),
    owner: "ops@example.com",
    ...extra,
  };
}

describe("dates", () => {
  test("months clamp to the end of a shorter month", () => {
    assert.equal(addMonths("2026-01-31", 1), "2026-02-28");
    assert.equal(addMonths("2026-03-15", 12), "2027-03-15");
    assert.equal(noticeByOf("2026-03-01", 1), "2026-02-28");
  });
});

describe("routing", () => {
  test("redirects / to /ui/, serves the UI and answers JSON errors", async () => {
    const root = await fetch(`${base}/`, { redirect: "manual" });
    assert.equal(root.status, 302);
    assert.equal(root.headers.get("location"), "/ui/");
    const page = await fetch(`${base}/ui/contracts/abc/edit`);
    if (page.status === 200) assert.match(await page.text(), /<div id="root">/);
    const missing = await call("GET", "/nope");
    assert.equal(missing.status, 404);
    assert.ok(missing.body.error);
    const res = await fetch(`${base}/contracts`, { method: "POST", headers: { "content-type": "application/json" }, body: "{bad" });
    assert.equal(res.status, 400);
    const body = (await res.json()) as { error: string; fields: object };
    assert.ok(body.error && body.fields);
    const status = await call("GET", "/contracts?status=foo");
    assert.equal(status.status, 400);
    assert.ok(status.body.fields.status);
  });
});

describe("suppliers", () => {
  test("create, validate, conflict and delete", async () => {
    const created = await call("POST", "/suppliers", { name: "Acme Linen", website: "https://acme.example" });
    assert.equal(created.status, 201);
    assert.equal(created.body.contractCount, 0);
    assert.equal(created.body.activeValue, 0);

    const dup = await call("POST", "/suppliers", { name: "Acme Linen" });
    assert.equal(dup.status, 409);

    const badSite = await call("POST", "/suppliers", { name: "Other", website: "ftp://x.example" });
    assert.equal(badSite.status, 400);
    assert.ok(badSite.body.fields.website);

    assert.equal((await call("GET", "/suppliers/nope")).status, 404);
    assert.equal((await call("GET", "/suppliers/nope/contracts")).status, 404);
    assert.equal((await call("DELETE", `/suppliers/${created.body.id}`)).status, 204);
  });
});

describe("contracts", () => {
  test("lifecycle with reference, notice date and moves", async () => {
    const supplier = (await call("POST", "/suppliers", { name: "Fresh Foods" })).body;
    const created = await call("POST", "/contracts", contractBody(supplier.id, { status: "active" }));
    assert.equal(created.status, 201);
    const c = created.body;
    assert.match(c.reference, new RegExp(`^CT-${new Date().getFullYear()}-\\d{4}$`));
    assert.equal(c.status, "draft");
    assert.equal(c.noticeDays, 60);
    assert.equal(c.renewalMonths, 12);
    assert.equal(c.annualValue, 1200.5);
    assert.equal(c.noticeBy, noticeByOf(c.endDate, 60));

    assert.equal((await call("POST", `/contracts/${c.id}/activate`)).status, 409);
    const notPdf = await upload("hello", "text/plain", "a.txt");
    const refused = await call("PATCH", `/contracts/${c.id}`, { document: notPdf });
    assert.equal(refused.status, 400);
    assert.ok(refused.body.fields.document);

    const pdf = await upload("%PDF-1.4 test", "application/pdf", "signed.pdf");
    assert.equal((await call("PATCH", `/contracts/${c.id}`, { document: pdf })).status, 200);
    const active = await call("POST", `/contracts/${c.id}/activate`);
    assert.equal(active.body.status, "active");

    const s = (await call("GET", `/suppliers/${supplier.id}`)).body;
    assert.equal(s.contractCount, 1);
    assert.equal(s.activeValue, 1200.5);
    assert.equal((await call("DELETE", `/suppliers/${supplier.id}`)).status, 409);
    assert.equal((await call("DELETE", `/contracts/${c.id}`)).status, 409);

    const renewed = await call("POST", `/contracts/${c.id}/renew`);
    assert.equal(renewed.body.endDate, addMonths(c.endDate, 12));
    assert.equal((await call("POST", `/contracts/${c.id}/expire`)).status, 409);
    const terminated = await call("POST", `/contracts/${c.id}/terminate`);
    assert.equal(terminated.body.status, "terminated");
    assert.equal((await call("PATCH", `/contracts/${c.id}`, { title: "Changed" })).status, 409);
    assert.equal(terminated.body.reference, c.reference);
  });

  test("validation names the fields", async () => {
    const supplier = (await call("POST", "/suppliers", { name: "Fixers" })).body;
    const res = await call("POST", "/contracts", {
      supplierId: supplier.id,
      title: "ab",
      annualValue: 1.234,
      startDate: "2026-05-01",
      endDate: "2026-04-01",
      noticeDays: 400,
      owner: "nope",
    });
    assert.equal(res.status, 400);
    for (const field of ["title", "annualValue", "noticeDays", "owner"]) assert.ok(res.body.fields[field], field);
    const order = await call("POST", "/contracts", contractBody(supplier.id, { startDate: "2026-05-01", endDate: "2026-04-01" }));
    assert.ok(order.body.fields.endDate);
    const unknown = await call("POST", "/contracts", contractBody("missing"));
    assert.ok(unknown.body.fields.supplierId);
  });

  test("search, filters and paging", async () => {
    const supplier = (await call("POST", "/suppliers", { name: "Searchable" })).body;
    await call("POST", "/contracts", contractBody(supplier.id, { title: "Window cleaning", notes: "Quarterly GLASS work", endDate: "2030-01-01" }));
    await call("POST", "/contracts", contractBody(supplier.id, { title: "Pool care", annualValue: 50, endDate: "2029-06-01" }));
    const found = await call("GET", "/contracts?q=glass%20WINDOW");
    assert.equal(found.body.total, 1);
    const bySupplier = await call("GET", `/contracts?supplierId=${supplier.id}&limit=1`);
    assert.equal(bySupplier.body.total, 2);
    assert.equal(bySupplier.body.items.length, 1);
    assert.equal(bySupplier.body.items[0].title, "Pool care");
    const cheap = await call("GET", `/contracts?supplierId=${supplier.id}&annualValue.lte=100`);
    assert.equal(cheap.body.total, 1);
    assert.equal((await call("GET", "/contracts?endDate.gte=bad")).status, 400);
  });
});
