import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base = "";
let close: () => Promise<void>;

before(async () => {
  const opened = await openDb();
  close = opened.close;
  server = createApp(opened.db).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise((r) => server.close(r));
  await close();
});

test("/ redirects to /ui/", async () => {
  const res = await fetch(`${base}/`, { redirect: "manual" });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("location"), "/ui/");
});

test("client routes under /ui/ get index.html", { skip: !existsSync(new URL("../dist/web/index.html", import.meta.url)) }, async () => {
  for (const path of ["/ui/", "/ui/laptops/abc/edit", "/ui/people/new"]) {
    const res = await fetch(base + path);
    assert.equal(res.status, 200, path);
    assert.match(await res.text(), /<div id="root">/);
  }
  assert.equal((await fetch(`${base}/ui/missing.js`)).status, 404);
});

test("errors are JSON", async () => {
  const unknown = await fetch(`${base}/nothing`);
  assert.equal(unknown.status, 404);
  assert.ok((await unknown.json()).error);

  const bad = await fetch(`${base}/people`, { method: "POST", headers: { "content-type": "application/json" }, body: "{bad" });
  assert.equal(bad.status, 400);
  assert.ok((await bad.json()).error);

  const noBody = await fetch(`${base}/laptops`, { method: "POST", headers: { "x-user-id": "a", "x-user-role": "it" } });
  assert.equal(noBody.status, 400);

  const anon = await fetch(`${base}/laptops`, { method: "POST" });
  assert.equal(anon.status, 401);

  const page = await fetch(`${base}/laptops`);
  assert.deepEqual(await page.json(), { items: [], total: 0 });
});
