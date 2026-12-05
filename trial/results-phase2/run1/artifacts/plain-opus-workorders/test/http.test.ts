import { test, before, after } from "node:test";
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
  const { db, client } = await openDb();
  server = createApp(db).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = async () => {
    server.close();
    await client.close();
  };
});
after(async () => close());

test("/ redirects to /ui/", async () => {
  const res = await fetch(base + "/", { redirect: "manual" });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("location"), "/ui/");
});

test("client routes under /ui serve index.html once built", { skip: !existsSync(new URL("../dist/web/index.html", import.meta.url)) }, async () => {
  for (const path of ["/ui/", "/ui/work-orders/new", "/ui/locations/abc/edit"]) {
    const res = await fetch(base + path);
    assert.equal(res.status, 200, path);
    assert.match(res.headers.get("content-type") ?? "", /text\/html/);
    assert.match(await res.text(), /<div id="root">/);
  }
});

test("errors are JSON", async () => {
  const nf = await fetch(base + "/nope");
  assert.equal(nf.status, 404);
  assert.ok(((await nf.json()) as { error: string }).error);
  const bad = await fetch(base + "/locations", { method: "POST", headers: { "content-type": "application/json", "x-user-id": "a" }, body: "{bad" });
  assert.equal(bad.status, 400);
  assert.ok(((await bad.json()) as { error: string }).error);
  const unknown = await fetch(base + "/work-orders/nope/start", { method: "POST", headers: { "x-user-id": "a" } });
  assert.equal(unknown.status, 404);
  const page = await fetch(base + "/work-orders?dueBy.gte=2020-01-01&limit=2");
  assert.deepEqual(await page.json(), { items: [], total: 0 });
  const badDate = await fetch(base + "/work-orders?dueBy.lt=soon");
  assert.equal(badDate.status, 400);
});
