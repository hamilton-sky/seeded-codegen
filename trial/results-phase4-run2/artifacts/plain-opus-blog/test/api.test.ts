import { after, before, describe, it } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base = "";
let closeDb: () => Promise<void>;

before(async () => {
  const { db, close } = await openDb();
  closeDb = close;
  server = createApp(db).listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await closeDb();
});

async function call(method: string, path: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: body === undefined ? {} : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual",
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : undefined };
}

describe("authors", () => {
  it("creates, lists, looks up and deletes", async () => {
    const created = await call("POST", "/authors", { name: "Ada" });
    assert.equal(created.status, 201);
    assert.equal(created.body.name, "Ada");
    assert.equal(typeof created.body.id, "string");

    const list = await call("GET", "/authors");
    assert.equal(list.status, 200);
    assert.ok(list.body.some((a: { id: string }) => a.id === created.body.id));

    const one = await call("GET", `/authors/${created.body.id}`);
    assert.equal(one.status, 200);
    assert.deepEqual(one.body, created.body);

    const del = await call("DELETE", `/authors/${created.body.id}`);
    assert.equal(del.status, 204);
    assert.equal(del.body, undefined);
    assert.equal((await call("GET", `/authors/${created.body.id}`)).status, 404);
  });

  it("rejects bad input and unknown ids", async () => {
    const bad = await call("POST", "/authors", {});
    assert.equal(bad.status, 400);
    assert.equal(typeof bad.body.error, "string");
    assert.equal((await call("POST", "/authors", { name: "" })).status, 400);
    assert.equal((await call("POST", "/authors", { name: 5 })).status, 400);
    const missing = await call("GET", "/authors/nope");
    assert.equal(missing.status, 404);
    assert.equal(typeof missing.body.error, "string");
    assert.equal((await call("DELETE", "/authors/nope")).status, 404);
    assert.equal((await call("GET", "/authors/nope/posts")).status, 404);
  });

  it("refuses to delete an author with posts", async () => {
    const author = (await call("POST", "/authors", { name: "Grace" })).body;
    const post = (await call("POST", "/posts", { authorId: author.id, title: "T", body: "B" })).body;
    const refused = await call("DELETE", `/authors/${author.id}`);
    assert.equal(refused.status, 409);
    assert.equal(typeof refused.body.error, "string");
    assert.equal((await call("DELETE", `/posts/${post.id}`)).status, 204);
    assert.equal((await call("DELETE", `/authors/${author.id}`)).status, 204);
  });
});

describe("posts", () => {
  it("creates, changes, filters and deletes", async () => {
    const author = (await call("POST", "/authors", { name: "Linus" })).body;
    const created = await call("POST", "/posts", { authorId: author.id, title: "Hello", body: "World" });
    assert.equal(created.status, 201);
    assert.deepEqual(
      { ...created.body, id: undefined },
      { id: undefined, authorId: author.id, title: "Hello", body: "World", published: false },
    );

    const pub = (await call("POST", "/posts", { authorId: author.id, title: "P", body: "B", published: true })).body;
    assert.equal(pub.published, true);

    const all = (await call("GET", "/posts")).body as { id: string }[];
    assert.ok(all.some((p) => p.id === created.body.id) && all.some((p) => p.id === pub.id));

    const onlyPublished = (await call("GET", "/posts?published=true")).body as { published: boolean }[];
    assert.ok(onlyPublished.length > 0 && onlyPublished.every((p) => p.published));

    const patched = await call("PATCH", `/posts/${created.body.id}`, { title: "Changed" });
    assert.equal(patched.status, 200);
    assert.equal(patched.body.title, "Changed");
    assert.equal(patched.body.body, "World");

    const mine = await call("GET", `/authors/${author.id}/posts`);
    assert.equal(mine.status, 200);
    assert.equal(mine.body.length, 2);

    assert.equal((await call("GET", `/posts/${created.body.id}`)).body.title, "Changed");
    assert.equal((await call("DELETE", `/posts/${created.body.id}`)).status, 204);
    assert.equal((await call("GET", `/posts/${created.body.id}`)).status, 404);
  });

  it("rejects bad input", async () => {
    const author = (await call("POST", "/authors", { name: "Ken" })).body;
    assert.equal((await call("POST", "/posts", { authorId: "nope", title: "T", body: "B" })).status, 400);
    assert.equal((await call("POST", "/posts", { authorId: author.id, body: "B" })).status, 400);
    assert.equal((await call("POST", "/posts", { authorId: author.id, title: "T" })).status, 400);
    assert.equal(
      (await call("POST", "/posts", { authorId: author.id, title: "T", body: "B", published: "yes" })).status,
      400,
    );
    const post = (await call("POST", "/posts", { authorId: author.id, title: "T", body: "B" })).body;
    assert.equal((await call("PATCH", `/posts/${post.id}`, { title: "" })).status, 400);
    assert.equal((await call("PATCH", `/posts/${post.id}`, { authorId: "nope" })).status, 400);
    assert.equal((await call("PATCH", "/posts/nope", { title: "x" })).status, 404);
  });
});

describe("app", () => {
  it("redirects / to /ui/ and answers JSON 404 for unknown routes", async () => {
    const root = await fetch(base + "/", { redirect: "manual" });
    assert.ok(root.status >= 300 && root.status < 400);
    assert.equal(root.headers.get("location"), "/ui/");
    const ui = await fetch(base + "/ui/posts/abc/edit");
    if (ui.status === 200) {
      assert.match(ui.headers.get("content-type") ?? "", /text\/html/);
      assert.match(await ui.text(), /<div id="root">/);
    } else {
      assert.equal(ui.status, 404); // UI not built yet
      await ui.text();
    }
    const unknown = await call("GET", "/nothing-here");
    assert.equal(unknown.status, 404);
    assert.equal(typeof unknown.body.error, "string");
  });
});
