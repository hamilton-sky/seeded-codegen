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

async function makeContact(): Promise<{ id: string } & Record<string, unknown>> {
  const n = ++seq;
  const r = await call("POST", "/contacts", { name: `name-${n}`, email: `user${n}@example.com`, phone: `phone-${n}` });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}
test("Contact: generated contract", async () => {
  const row = await makeContact();
  assert.deepEqual((await call("GET", `/contacts/${row.id}`)).body, row);
  assert.equal((await call("GET", "/contacts/missing")).status, 404);
  const list = (await call("GET", "/contacts?limit=100")).body;
  assert.ok((list.items as { id: string }[]).some((x) => x.id === row.id));
  { const b = { ...row } as Record<string, unknown>; delete b.id; delete b.name; assert.equal((await call("POST", "/contacts", b)).status, 400, "missing name"); }
  { const b = { ...row } as Record<string, unknown>; delete b.id; delete b.email; assert.equal((await call("POST", "/contacts", b)).status, 400, "missing email"); }
  assert.equal((await call("DELETE", `/contacts/${row.id}`)).status, 204);
  assert.equal((await call("GET", `/contacts/${row.id}`)).status, 404);
});
