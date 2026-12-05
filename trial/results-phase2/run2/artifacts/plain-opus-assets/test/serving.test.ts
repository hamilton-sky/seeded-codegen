import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base = "";
const built = existsSync(new URL("../dist/web/index.html", import.meta.url));

before(async () => {
  server = createApp(await openDb()).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
});

test("/ redirects to /ui/", async () => {
  const res = await fetch(`${base}/`, { redirect: "manual" });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("location"), "/ui/");
});

test("unknown routes and bad JSON answer JSON errors", async () => {
  const missing = await fetch(`${base}/nope`);
  assert.equal(missing.status, 404);
  assert.ok((await missing.json()).error);
  const bad = await fetch(`${base}/people`, { method: "POST", headers: { "content-type": "application/json" }, body: "{" });
  assert.equal(bad.status, 400);
  assert.ok((await bad.json()).error);
});

test("client routes under /ui/ serve index.html", { skip: !built && "UI not built" }, async () => {
  for (const path of ["/ui/", "/ui/laptops", "/ui/laptops/new", "/ui/people/abc/edit"]) {
    const res = await fetch(base + path);
    assert.equal(res.status, 200, path);
    assert.match(res.headers.get("content-type") ?? "", /text\/html/);
    assert.match(await res.text(), /<div id="root">/);
  }
  const asset = await fetch(`${base}/ui/assets/missing.js`);
  assert.equal(asset.status, 404);
});
