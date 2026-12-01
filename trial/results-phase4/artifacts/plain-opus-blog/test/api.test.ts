import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDatabase } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base = "";
let close: () => Promise<void>;

before(async () => {
  const { db, client } = await openDatabase();
  server = createApp(db).listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await client.close();
  };
});

after(async () => {
  await close();
});

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

test("authors: create, list, get, validation and not found", async () => {
  const bad = await call("POST", "/authors", {});
  assert.equal(bad.status, 400);
  assert.equal(typeof bad.body.error, "string");

  const created = await call("POST", "/authors", { name: "Ada" });
  assert.equal(created.status, 201);
  assert.equal(created.body.name, "Ada");
  assert.equal(typeof created.body.id, "string");

  const list = await call("GET", "/authors");
  assert.ok(list.body.some((a: { id: string }) => a.id === created.body.id));

  assert.equal((await call("GET", `/authors/${created.body.id}`)).status, 200);
  const missing = await call("GET", "/authors/nope");
  assert.equal(missing.status, 404);
  assert.equal(typeof missing.body.error, "string");
  assert.equal((await call("GET", "/authors/nope/posts")).status, 404);
});

test("posts: lifecycle, filters and author conflicts", async () => {
  const author = (await call("POST", "/authors", { name: "Grace" })).body;

  assert.equal((await call("POST", "/posts", { authorId: "nope", title: "T", body: "B" })).status, 400);
  assert.equal((await call("POST", "/posts", { authorId: author.id, title: "T" })).status, 400);

  const draft = await call("POST", "/posts", { authorId: author.id, title: "Draft", body: "..." });
  assert.equal(draft.status, 201);
  assert.equal(draft.body.published, false);

  const live = await call("POST", "/posts", { authorId: author.id, title: "Live", body: "x", published: true });
  assert.equal(live.body.published, true);

  const published = await call("GET", "/posts?published=true");
  const ids = published.body.map((p: { id: string }) => p.id);
  assert.ok(ids.includes(live.body.id));
  assert.ok(!ids.includes(draft.body.id));

  const mine = await call("GET", `/authors/${author.id}/posts`);
  assert.equal(mine.body.length, 2);

  const patched = await call("PATCH", `/posts/${draft.body.id}`, { published: true });
  assert.equal(patched.status, 200);
  assert.equal(patched.body.published, true);
  assert.equal(patched.body.title, "Draft");
  assert.equal((await call("PATCH", `/posts/${draft.body.id}`, { title: "" })).status, 400);
  assert.equal((await call("PATCH", `/posts/${draft.body.id}`, { authorId: "nope" })).status, 400);
  assert.equal((await call("PATCH", "/posts/nope", { title: "x" })).status, 404);

  assert.equal((await call("DELETE", `/authors/${author.id}`)).status, 409);
  assert.equal((await call("DELETE", `/posts/${draft.body.id}`)).status, 204);
  assert.equal((await call("DELETE", `/posts/${live.body.id}`)).status, 204);
  assert.equal((await call("GET", `/posts/${live.body.id}`)).status, 404);
  assert.equal((await call("DELETE", `/authors/${author.id}`)).status, 204);
  assert.equal((await call("DELETE", `/authors/${author.id}`)).status, 404);
});

test("/ redirects to /ui/ and client routes serve index.html", async () => {
  const root = await fetch(`${base}/`, { redirect: "manual" });
  assert.ok(root.status >= 300 && root.status < 400);
  assert.equal(root.headers.get("location"), "/ui/");

  const page = await fetch(`${base}/ui/posts/abc/edit`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get("content-type") ?? "", /text\/html/);
  assert.match(await page.text(), /<div id="root">/);

  const missingAsset = await fetch(`${base}/ui/assets/missing.js`);
  assert.equal(missingAsset.status, 404);
});

test("unknown routes and malformed JSON are JSON errors", async () => {
  const unknown = await call("GET", "/nothing-here");
  assert.equal(unknown.status, 404);
  assert.equal(typeof unknown.body.error, "string");

  const res = await fetch(`${base}/authors`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{oops",
  });
  assert.equal(res.status, 400);
  assert.equal(typeof (await res.json()).error, "string");
});
