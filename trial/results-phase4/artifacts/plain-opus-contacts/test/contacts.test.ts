import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDb } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base: string;
let close: () => Promise<void>;

before(async () => {
  const opened = await openDb();
  close = opened.close;
  server = createApp(opened.db).listen(0);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await close();
});

async function req(method: string, path: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual",
  });
  const text = await res.text();
  return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null };
}

describe("contacts", () => {
  test("create, look up, delete", async () => {
    const created = await req("POST", "/contacts", { name: "Ada", email: "ada@example.com", phone: "555" });
    assert.equal(created.status, 201);
    assert.equal(typeof created.body.id, "string");
    assert.equal(created.body.phone, "555");

    const got = await req("GET", `/contacts/${created.body.id}`);
    assert.equal(got.status, 200);
    assert.deepEqual(got.body, created.body);

    assert.equal((await req("DELETE", `/contacts/${created.body.id}`)).status, 204);
    assert.equal((await req("GET", `/contacts/${created.body.id}`)).status, 404);
    assert.equal((await req("DELETE", `/contacts/${created.body.id}`)).status, 404);
  });

  test("phone is optional", async () => {
    const created = await req("POST", "/contacts", { name: "Bo", email: "bo@example.org" });
    assert.equal(created.status, 201);
    assert.equal(created.body.phone, null);
    await req("DELETE", `/contacts/${created.body.id}`);
  });

  test("bad bodies are 400 with an error", async () => {
    for (const body of [
      {},
      { name: "  ", email: "a@b.co" },
      { name: "A", email: "nope" },
      { name: "A", email: "a@b" },
      { name: "A" },
      { email: "a@b.co" },
    ]) {
      const res = await req("POST", "/contacts", body);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.equal(typeof res.body.error, "string");
    }
  });

  test("unknown id and route are 404 JSON", async () => {
    const res = await req("GET", "/contacts/nope");
    assert.equal(res.status, 404);
    assert.match(res.body.error, /not found/i);
    assert.equal((await req("GET", "/nothing-here")).status, 404);
  });

  test("list is sorted case-insensitively and paginated", async () => {
    const ids: string[] = [];
    for (const name of ["charlie", "Alice", "bob", "Dave"]) {
      ids.push((await req("POST", "/contacts", { name, email: `${name}@x.io` })).body.id);
    }
    const all = await req("GET", "/contacts");
    assert.equal(all.status, 200);
    assert.equal(all.body.total, 4);
    assert.deepEqual(
      all.body.items.map((c: { name: string }) => c.name),
      ["Alice", "bob", "charlie", "Dave"],
    );
    const page = await req("GET", "/contacts?limit=2&offset=1");
    assert.deepEqual(
      page.body.items.map((c: { name: string }) => c.name),
      ["bob", "charlie"],
    );
    assert.equal(page.body.total, 4);
    for (const q of ["limit=-1", "limit=101", "limit=1.5", "limit=abc", "offset=-2", "offset=x"]) {
      const res = await req("GET", `/contacts?${q}`);
      assert.equal(res.status, 400, q);
      assert.equal(typeof res.body.error, "string");
    }
    assert.equal((await req("GET", "/contacts?limit=100&offset=0")).status, 200);
    assert.equal((await req("GET", "/contacts?limit=0")).body.items.length, 0);
    for (const id of ids) await req("DELETE", `/contacts/${id}`);
  });

  test("malformed JSON is a 400 JSON error", async () => {
    const res = await fetch(base + "/contacts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{bad",
    });
    assert.equal(res.status, 400);
    assert.equal(typeof (await res.json()).error, "string");
  });

  test("client routes under /ui serve index.html", async (t) => {
    const { existsSync } = await import("node:fs");
    if (!existsSync(new URL("../dist/web/index.html", import.meta.url))) {
      t.skip("UI not built");
      return;
    }
    for (const path of ["/ui/", "/ui/contacts", "/ui/contacts/new", "/ui/contacts/abc"]) {
      const res = await fetch(base + path);
      assert.equal(res.status, 200, path);
      const html = await res.text();
      assert.match(html, /<div id="root">/, path);
      assert.match(html, /panel-frame-theme/, path);
    }
    assert.equal((await fetch(base + "/ui/missing.js")).status, 404);
  });

  test("/ redirects to /ui/", async () => {
    const res = await fetch(base + "/", { redirect: "manual" });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("location"), "/ui/");
  });
});
