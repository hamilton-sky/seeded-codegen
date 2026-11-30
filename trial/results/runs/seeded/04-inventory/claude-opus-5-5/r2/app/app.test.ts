import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createApp } from "./server.ts";

const server = createApp();
let base = "";
let seq = 0;
before(() => new Promise<void>((done) => server.listen(0, () => { base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; done(); })));
after(() => { server.close(); });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function call(method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
  const r = await fetch(base + path, { method, headers: body === undefined ? {} : { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : undefined };
}

async function makeItem(): Promise<{ id: string } & Record<string, unknown>> {
  const n = ++seq;
  const r = await call("POST", "/items", { sku: `sku-${n}`, name: `name-${n}`, quantity: 0 });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}
test("Item: generated contract", async () => {
  const row = await makeItem();
  assert.deepEqual((await call("GET", `/items/${row.id}`)).body, row);
  assert.equal((await call("GET", "/items/missing")).status, 404);
  const list = (await call("GET", "/items")).body;
  assert.ok((list as { id: string }[]).some((x) => x.id === row.id));
  { const b = { ...row } as Record<string, unknown>; delete b.id; delete b.sku; assert.equal((await call("POST", "/items", b)).status, 400, "missing sku"); }
  { const b = { ...row } as Record<string, unknown>; delete b.id; delete b.name; assert.equal((await call("POST", "/items", b)).status, 400, "missing name"); }
  { const b = { ...row } as Record<string, unknown>; delete b.id; assert.equal((await call("POST", "/items", b)).status, 409, "duplicate sku"); }
  assert.equal((await call("DELETE", `/items/${row.id}`)).status, 204);
  assert.equal((await call("GET", `/items/${row.id}`)).status, 404);
});
