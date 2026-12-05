import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDatabase } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";
import { addDays, addMonths, today } from "../src/shared/dates.ts";

let server: Server;
let base = "";

before(async () => {
  const db = await openDatabase();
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
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

async function upload(content: string, name: string, type: string): Promise<string> {
  const form = new FormData();
  form.append("file", new Blob([content], { type }), name);
  const res = await fetch(`${base}/files`, { method: "POST", body: form });
  assert.equal(res.status, 201);
  return ((await res.json()) as { id: string }).id;
}

describe("routes", () => {
  test("/ redirects to /ui/, unknown routes are JSON 404s", async () => {
    const res = await fetch(`${base}/`, { redirect: "manual" });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("location"), "/ui/");
    const missing = await call("GET", "/nothing");
    assert.equal(missing.status, 404);
    assert.ok(missing.body.error);
  });

  test("client routes under /ui/ get index.html once the UI is built", async (t) => {
    const { existsSync } = await import("node:fs");
    if (!existsSync(new URL("../dist/web/index.html", import.meta.url))) return t.skip("UI not built");
    for (const path of ["/ui/", "/ui/contracts/new", "/ui/suppliers/abc/edit"]) {
      const res = await fetch(base + path);
      assert.equal(res.status, 200, path);
      assert.match(await res.text(), /<div id="root">/);
    }
  });
});

describe("dates", () => {
  test("addMonths clamps to the end of the month", () => {
    assert.equal(addMonths("2026-01-31", 1), "2026-02-28");
    assert.equal(addMonths("2026-06-15", 12), "2027-06-15");
  });
});

describe("suppliers", () => {
  test("create, duplicate name, bad website", async () => {
    const created = await call("POST", "/suppliers", { name: "Linen Co", website: "https://linen.example" });
    assert.equal(created.status, 201);
    assert.equal(created.body.contractCount, 0);
    assert.equal(created.body.activeValue, 0);
    assert.equal((await call("POST", "/suppliers", { name: "Linen Co" })).status, 409);
    const bad = await call("POST", "/suppliers", { name: "Other", website: "ftp://x.example" });
    assert.equal(bad.status, 400);
    assert.ok(bad.body.fields.website);
    assert.equal((await call("GET", "/suppliers/nope")).status, 404);
  });
});

describe("contracts", () => {
  test("lifecycle", async () => {
    const supplier = (await call("POST", "/suppliers", { name: "Food Partners" })).body;
    const end = addDays(today(), 100);
    const input = {
      supplierId: supplier.id,
      title: "Breakfast supply",
      annualValue: 1200.5,
      startDate: "2026-01-01",
      endDate: end,
      owner: "ana@example.com",
    };
    const created = await call("POST", "/contracts", { ...input, status: "active" });
    assert.equal(created.status, 201);
    const c = created.body;
    assert.match(c.reference, /^CT-\d{4}-\d{4}$/);
    assert.equal(c.status, "draft");
    assert.equal(c.noticeDays, 60);
    assert.equal(c.renewalMonths, 12);
    assert.equal(c.noticeBy, addDays(end, -60));
    assert.equal(c.annualValue, 1200.5);

    assert.equal((await call("POST", `/contracts/${c.id}/activate`)).status, 409);
    const txt = await upload("hello", "a.txt", "text/plain");
    const notPdf = await call("PATCH", `/contracts/${c.id}`, { document: txt });
    assert.equal(notPdf.status, 400);
    assert.ok(notPdf.body.fields.document);
    const pdf = await upload("%PDF-1.4 test", "signed.pdf", "application/pdf");
    assert.equal((await call("PATCH", `/contracts/${c.id}`, { document: pdf })).status, 200);
    const active = await call("POST", `/contracts/${c.id}/activate`);
    assert.equal(active.body.status, "active");

    const sup = (await call("GET", `/suppliers/${supplier.id}`)).body;
    assert.equal(sup.contractCount, 1);
    assert.equal(sup.activeValue, 1200.5);
    assert.equal((await call("DELETE", `/suppliers/${supplier.id}`)).status, 409);
    assert.equal((await call("DELETE", `/contracts/${c.id}`)).status, 409);

    const renewed = await call("POST", `/contracts/${c.id}/renew`);
    assert.equal(renewed.body.endDate, addMonths(end, 12));
    assert.equal((await call("POST", `/contracts/${c.id}/expire`)).status, 409);
    const terminated = await call("POST", `/contracts/${c.id}/terminate`);
    assert.equal(terminated.body.status, "terminated");
    assert.equal((await call("PATCH", `/contracts/${c.id}`, { title: "Changed" })).status, 409);
  });

  test("validation and search", async () => {
    const supplier = (await call("POST", "/suppliers", { name: "Wash Ltd" })).body;
    const bad = await call("POST", "/contracts", {
      supplierId: supplier.id,
      title: "ab",
      annualValue: 1.001,
      startDate: "2026-05-01",
      endDate: "2026-04-01",
      owner: "nope",
    });
    assert.equal(bad.status, 400);
    assert.ok(bad.body.fields.title);
    assert.ok(bad.body.fields.annualValue);
    assert.ok(bad.body.fields.owner);
    const order = await call("POST", "/contracts", {
      supplierId: supplier.id,
      title: "Towel laundry",
      annualValue: 5000,
      startDate: "2026-05-01",
      endDate: "2026-04-01",
      owner: "a@b.co",
    });
    assert.equal(order.status, 400);
    assert.ok(order.body.fields.endDate);
    const unknown = await call("POST", "/contracts", {
      supplierId: "nope",
      title: "Towel laundry",
      annualValue: 5000,
      startDate: "2026-01-01",
      endDate: "2027-01-01",
      owner: "a@b.co",
    });
    assert.equal(unknown.status, 400);
    assert.ok(unknown.body.fields.supplierId);
    await call("POST", "/contracts", {
      supplierId: supplier.id,
      title: "Towel laundry",
      annualValue: 5000,
      startDate: "2026-01-01",
      endDate: "2027-01-01",
      owner: "a@b.co",
      notes: "Includes Pool area",
    });
    const found = await call("GET", "/contracts?q=POOL%20towel");
    assert.equal(found.body.total, 1);
    const none = await call("GET", `/contracts?q=pool&supplierId=${supplier.id}&status=active`);
    assert.equal(none.body.total, 0);
    const list = await call("GET", `/suppliers/${supplier.id}/contracts`);
    assert.equal(list.body.items.length, 1);
    assert.equal((await call("GET", "/suppliers/nope/contracts")).status, 404);
  });
});
