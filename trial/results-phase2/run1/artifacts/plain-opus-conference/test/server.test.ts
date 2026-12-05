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
  server = createApp(await openDatabase()).listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => server.close());

test("/ redirects to /ui/", async () => {
  const res = await fetch(base + "/", { redirect: "manual" });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("location"), "/ui/");
});

test("client routes under /ui/ get index.html once built", { skip: !existsSync("dist/web/index.html") }, async () => {
  for (const p of ["/ui/", "/ui/sessions/new", "/ui/speakers/abc/edit"]) {
    const res = await fetch(base + p);
    assert.equal(res.status, 200, p);
    assert.match(await res.text(), /<div id="root">/);
  }
  assert.equal((await fetch(base + "/ui/missing.js")).status, 404);
});

test("errors are JSON", async () => {
  const unknown = await fetch(base + "/nope");
  assert.equal(unknown.status, 404);
  assert.ok((await unknown.json()).error);
  const bad = await fetch(base + "/rooms", { method: "POST", headers: { "content-type": "application/json" }, body: "{bad" });
  assert.equal(bad.status, 400);
  assert.ok((await bad.json()).error);
  const none = await fetch(base + "/rooms", { method: "POST" });
  assert.equal(none.status, 400);
});

test("an unencoded + zone in a query still parses", async () => {
  const res = await fetch(base + "/sessions?startsAt.gte=2031-09-15T10:30:00+01:00");
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.deepEqual(body, { items: [], total: 0 });
  assert.equal((await fetch(base + "/sessions?startsAt.gte=2031-09-15T10:30:00")).status, 400);
  assert.equal((await fetch(base + "/sessions?limit=abc")).status, 400);
});

test("PATCH validation and ignored status", async () => {
  const room = await (await fetch(base + "/rooms", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Z", capacity: 10 }) })).json();
  const patch = await fetch(base + `/rooms/${room.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ capacity: "big" }) });
  assert.equal(patch.status, 400);
  assert.equal((await fetch(base + "/rooms/nope", { method: "PATCH", headers: { "content-type": "application/json" }, body: "{}" })).status, 404);
  assert.equal((await fetch(base + `/rooms/${room.id}`, { method: "DELETE" })).status, 204);
});
