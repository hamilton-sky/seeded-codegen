import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { after, before, test } from "node:test";
import { openDb } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base = "";

before(async () => {
  const { db } = await openDb();
  server = createApp(db).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

test("/ redirects to /ui/", async () => {
  const res = await fetch(`${base}/`, { redirect: "manual" });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("location"), "/ui/");
});

test("unknown routes and bad JSON answer JSON errors", async () => {
  const missing = await fetch(`${base}/nope`);
  assert.equal(missing.status, 404);
  assert.ok((await missing.json()).error);
  const bad = await fetch(`${base}/people`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{bad",
  });
  assert.equal(bad.status, 400);
  assert.ok((await bad.json()).error);
  const page = await (await fetch(`${base}/laptops`)).json();
  assert.deepEqual(page, { items: [], total: 0 });
});

const built = existsSync(new URL("../dist/web/index.html", import.meta.url));

test("client routes under /ui serve index.html", { skip: !built && "UI not built" }, async () => {
  for (const path of ["/ui/", "/ui/laptops/new", "/ui/people/abc/edit"]) {
    const res = await fetch(base + path);
    assert.equal(res.status, 200, path);
    const html = await res.text();
    assert.match(html, /<div id="root">/);
    assert.match(html, /panel-frame-theme/);
  }
});
