import { after, before, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDb } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

let server: Server;
let base = "";
let closeDb: () => Promise<void>;
const built = existsSync(new URL("../dist/web/index.html", import.meta.url));

before(async () => {
  const opened = await openDb();
  closeDb = opened.close;
  server = createApp(opened.db).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  server.close();
  await closeDb();
});

it("redirects / to /ui/", async () => {
  const res = await fetch(base + "/", { redirect: "manual" });
  assert.ok(res.status >= 300 && res.status < 400);
  assert.equal(res.headers.get("location"), "/ui/");
});

it("serves index.html for client routes", { skip: !built && "UI not built" }, async () => {
  for (const path of ["/ui/", "/ui/sessions/new", "/ui/speakers/abc/edit"]) {
    const res = await fetch(base + path);
    assert.equal(res.status, 200, path);
    const html = await res.text();
    assert.match(html, /<div id="root">/);
    assert.match(html, /panel-frame-theme/);
  }
  const missing = await fetch(base + "/ui/assets/nope.js");
  assert.equal(missing.status, 404);
});
