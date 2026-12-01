import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb } from "../src/db/client.ts";
import type { OpenedDb } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let opened: OpenedDb;
let server: Server;
let base: string;

before(async () => {
  opened = await openDb();
  server = createApp(opened.db).listen(0, "127.0.0.1");
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await opened.close();
});

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await res.json();
  return { status: res.status, body: json as Record<string, unknown> & unknown[] };
}

test("root redirects to the UI", async () => {
  const res = await fetch(base + "/", { redirect: "manual" });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("location"), "/ui/");
});

test("authors: create, list, look up, delete", async () => {
  const created = await call("POST", "/authors", { name: "Ada" });
  assert.equal(created.status, 201);
  const id = (created.body as unknown as { id: string }).id;
  assert.equal(typeof id, "string");

  const list = await call("GET", "/authors");
  assert.equal(list.status, 200);
  assert.equal(list.body.length, 1);

  const one = await call("GET", `/authors/${id}`);
  assert.equal(one.status, 200);
  assert.equal((one.body as unknown as { name: string }).name, "Ada");

  const del = await call("DELETE", `/authors/${id}`);
  assert.equal(del.status, 200);
  assert.equal((await call("GET", `/authors/${id}`)).status, 404);
});

test("authors: bad input and unknown ids", async () => {
  const blank = await call("POST", "/authors", { name: "   " });
  assert.equal(blank.status, 400);
  assert.match(String(blank.body.error), /bad request/);

  const missing = await call("POST", "/authors", {});
  assert.equal(missing.status, 400);

  const nope = await call("GET", "/authors/nope");
  assert.equal(nope.status, 404);
  assert.match(String(nope.body.error), /not found/);

  const unknownRoute = await call("GET", "/nothing-here");
  assert.equal(unknownRoute.status, 404);
  assert.ok(typeof unknownRoute.body.error === "string");
});

test("posts: default unpublished, author must exist, filter, patch, delete", async () => {
  const author = (await call("POST", "/authors", { name: "Grace" })).body as unknown as { id: string };

  const noAuthor = await call("POST", "/posts", { authorId: "nope", title: "T", body: "B" });
  assert.equal(noAuthor.status, 400);

  const post = await call("POST", "/posts", { authorId: author.id, title: "Hello", body: "World" });
  assert.equal(post.status, 201);
  const p = post.body as unknown as { id: string; published: boolean };
  assert.equal(p.published, false);

  const pub = await call("POST", "/posts", {
    authorId: author.id,
    title: "Live",
    body: "Post",
    published: true,
  });
  assert.equal(pub.status, 201);

  assert.equal((await call("GET", "/posts")).body.length, 2);
  assert.equal((await call("GET", "/posts?published=true")).body.length, 1);
  assert.equal((await call("GET", "/posts?published=false")).body.length, 1);
  assert.equal((await call("GET", "/posts?published=maybe")).status, 400);

  const patched = await call("PATCH", `/posts/${p.id}`, { published: true });
  assert.equal(patched.status, 200);
  assert.equal((patched.body as unknown as { title: string; published: boolean }).title, "Hello");
  assert.equal((patched.body as unknown as { published: boolean }).published, true);

  const badPatch = await call("PATCH", `/posts/${p.id}`, { authorId: "nope" });
  assert.equal(badPatch.status, 400);

  assert.equal((await call("GET", `/posts/${p.id}`)).status, 200);
  assert.equal((await call("DELETE", `/posts/${p.id}`)).status, 200);
  assert.equal((await call("GET", `/posts/${p.id}`)).status, 404);
});

test("author posts and the conflict on deleting an author with posts", async () => {
  const author = (await call("POST", "/authors", { name: "Linus" })).body as unknown as { id: string };
  const post = (await call("POST", "/posts", { authorId: author.id, title: "T", body: "B" }))
    .body as unknown as { id: string };

  const posts = await call("GET", `/authors/${author.id}/posts`);
  assert.equal(posts.status, 200);
  assert.equal(posts.body.length, 1);

  const missing = await call("GET", "/authors/nope/posts");
  assert.equal(missing.status, 404);
  assert.match(String(missing.body.error), /not found/);

  const refused = await call("DELETE", `/authors/${author.id}`);
  assert.equal(refused.status, 409);
  assert.match(String(refused.body.error), /conflict/);

  await call("DELETE", `/posts/${post.id}`);
  assert.equal((await call("DELETE", `/authors/${author.id}`)).status, 200);
});

test("malformed JSON is a JSON 400", async () => {
  const res = await fetch(base + "/authors", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{not json",
  });
  assert.equal(res.status, 400);
  const json = (await res.json()) as { error: string };
  assert.match(json.error, /bad request/);
});
