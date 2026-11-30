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

async function makeAuthor(): Promise<{ id: string } & Record<string, unknown>> {
  const n = ++seq;
  const r = await call("POST", "/authors", { name: `name-${n}` });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}
async function makePost(): Promise<{ id: string } & Record<string, unknown>> {
  const n = ++seq;
  const r = await call("POST", "/posts", { title: `title-${n}`, body: `body-${n}`, published: true, authorId: (await makeAuthor()).id });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return r.body;
}
test("Author: generated contract", async () => {
  const row = await makeAuthor();
  assert.deepEqual((await call("GET", `/authors/${row.id}`)).body, row);
  assert.equal((await call("GET", "/authors/missing")).status, 404);
  const list = (await call("GET", "/authors")).body;
  assert.ok((list as { id: string }[]).some((x) => x.id === row.id));
  { const b = { ...row } as Record<string, unknown>; delete b.id; delete b.name; assert.equal((await call("POST", "/authors", b)).status, 400, "missing name"); }
});
test("Post: generated contract", async () => {
  const row = await makePost();
  assert.deepEqual((await call("GET", `/posts/${row.id}`)).body, row);
  assert.equal((await call("GET", "/posts/missing")).status, 404);
  const list = (await call("GET", "/posts")).body;
  assert.ok((list as { id: string }[]).some((x) => x.id === row.id));
  { const b = { ...row } as Record<string, unknown>; delete b.id; delete b.title; assert.equal((await call("POST", "/posts", b)).status, 400, "missing title"); }
  { const b = { ...row } as Record<string, unknown>; delete b.id; delete b.body; assert.equal((await call("POST", "/posts", b)).status, 400, "missing body"); }
  { const b = { ...row } as Record<string, unknown>; delete b.id; delete b.authorId; assert.equal((await call("POST", "/posts", b)).status, 400, "missing authorId"); }
  assert.equal((await call("DELETE", `/posts/${row.id}`)).status, 204);
  assert.equal((await call("GET", `/posts/${row.id}`)).status, 404);
});
