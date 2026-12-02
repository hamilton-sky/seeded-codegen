import assert from "node:assert/strict";
import { once } from "node:events";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { openDatabase } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base = "";

before(async () => {
  const app = createApp(await openDatabase());
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : undefined };
}

test("authors: add, list, look up, delete", async () => {
  const created = await call("POST", "/authors", { name: "Ada" });
  assert.equal(created.status, 201);
  assert.equal(created.json.name, "Ada");
  const id = created.json.id as string;

  const list = await call("GET", "/authors");
  assert.equal(list.status, 200);
  assert.ok(list.json.some((a: { id: string }) => a.id === id));

  const one = await call("GET", `/authors/${id}`);
  assert.equal(one.status, 200);
  assert.equal(one.json.name, "Ada");

  const gone = await call("DELETE", `/authors/${id}`);
  assert.equal(gone.status, 204);
  assert.equal(gone.json, undefined);
  assert.equal((await call("GET", `/authors/${id}`)).status, 404);
});

test("authors: bad input and unknown ids", async () => {
  const bad = await call("POST", "/authors", { name: "   " });
  assert.equal(bad.status, 400);
  assert.match(bad.json.error, /bad request/);

  const missing = await call("GET", "/authors/nope");
  assert.equal(missing.status, 404);
  assert.equal(missing.json.error, "not found");

  const route = await call("GET", "/nothing-here");
  assert.equal(route.status, 404);
  assert.equal(route.json.error, "not found");
});

test("posts: create, validate author, list published, change, delete", async () => {
  const author = await call("POST", "/authors", { name: "Grace" });
  const authorId = author.json.id as string;

  const unknownAuthor = await call("POST", "/posts", { authorId: "nope", title: "t", body: "b" });
  assert.equal(unknownAuthor.status, 400);

  const draft = await call("POST", "/posts", { authorId, title: "Draft", body: "text" });
  assert.equal(draft.status, 201);
  assert.equal(draft.json.published, false);

  const live = await call("POST", "/posts", { authorId, title: "Live", body: "text", published: true });
  assert.equal(live.status, 201);

  const all = await call("GET", "/posts");
  assert.equal(all.json.length >= 2, true);

  const published = await call("GET", "/posts?published=true");
  assert.equal(published.status, 200);
  assert.ok(published.json.every((p: { published: boolean }) => p.published === true));
  assert.ok(published.json.some((p: { id: string }) => p.id === live.json.id));
  assert.ok(!published.json.some((p: { id: string }) => p.id === draft.json.id));

  const changed = await call("PATCH", `/posts/${draft.json.id}`, { published: true });
  assert.equal(changed.status, 200);
  assert.equal(changed.json.published, true);
  assert.equal(changed.json.title, "Draft");

  const own = await call("GET", `/authors/${authorId}/posts`);
  assert.equal(own.status, 200);
  assert.equal(own.json.length, 2);

  const noAuthor = await call("GET", "/authors/nope/posts");
  assert.equal(noAuthor.status, 404);
  assert.equal(noAuthor.json.error, "not found");

  const conflict = await call("DELETE", `/authors/${authorId}`);
  assert.equal(conflict.status, 409);
  assert.match(conflict.json.error, /conflict/);

  assert.equal((await call("DELETE", `/posts/${draft.json.id}`)).status, 204);
  assert.equal((await call("DELETE", `/posts/${live.json.id}`)).status, 204);
  assert.equal((await call("DELETE", `/authors/${authorId}`)).status, 204);
});
