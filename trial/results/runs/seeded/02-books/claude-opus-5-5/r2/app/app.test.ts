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

async function makeBook(): Promise<{ id: string } & Record<string, unknown>> {
  const n = ++seq;
  const r = await call("POST", "/books", { title: `title-${n}`, author: `author-${n}`, isbn: `isbn-${n}`, price: 0 });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}
test("Book: generated contract", async () => {
  const row = await makeBook();
  assert.deepEqual((await call("GET", `/books/${row.id}`)).body, row);
  assert.equal((await call("GET", "/books/missing")).status, 404);
  const list = (await call("GET", "/books")).body;
  assert.ok((list as { id: string }[]).some((x) => x.id === row.id));
  { const b = { ...row } as Record<string, unknown>; delete b.id; delete b.title; assert.equal((await call("POST", "/books", b)).status, 400, "missing title"); }
  { const b = { ...row } as Record<string, unknown>; delete b.id; delete b.author; assert.equal((await call("POST", "/books", b)).status, 400, "missing author"); }
  { const b = { ...row } as Record<string, unknown>; delete b.id; delete b.isbn; assert.equal((await call("POST", "/books", b)).status, 400, "missing isbn"); }
  { const b = { ...row } as Record<string, unknown>; delete b.id; delete b.price; assert.equal((await call("POST", "/books", b)).status, 400, "missing price"); }
  { const b = { ...row } as Record<string, unknown>; delete b.id; assert.equal((await call("POST", "/books", b)).status, 409, "duplicate isbn"); }
  assert.equal((await call("DELETE", `/books/${row.id}`)).status, 204);
  assert.equal((await call("GET", `/books/${row.id}`)).status, 404);
});
