import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDatabase } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base = "";

before(async () => {
  const { db } = await openDatabase();
  server = createApp(db).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

test("/ redirects to /ui/", async () => {
  const res = await fetch(base + "/", { redirect: "manual" });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("location"), "/ui/");
});

test("unknown routes answer JSON 404", async () => {
  const res = await fetch(base + "/nope");
  assert.equal(res.status, 404);
  assert.ok((await res.json()).error);
});

const built = existsSync(new URL("../dist/web/index.html", import.meta.url));

test("client routes under /ui/ get index.html", { skip: !built && "UI not built" }, async () => {
  for (const path of ["/ui/", "/ui/contracts", "/ui/contracts/new", "/ui/suppliers/abc/edit"]) {
    const res = await fetch(base + path);
    assert.equal(res.status, 200, path);
    const html = await res.text();
    assert.match(html, /<div id="root">/);
    assert.match(html, /panel-frame-theme/);
  }
  const missing = await fetch(base + "/ui/assets/missing.js");
  assert.equal(missing.status, 404);
});
