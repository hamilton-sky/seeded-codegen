import { after, before, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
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
  await new Promise<void>((r) => server.once("listening", () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  await closeDb();
});

it("redirects / to /ui/", async () => {
  const res = await fetch(base + "/", { redirect: "manual" });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get("location"), "/ui/");
});

it("serves index.html for client routes", { skip: !built && "UI not built" }, async () => {
  for (const path of ["/ui/", "/ui/appointments/new", "/ui/patients/abc/edit"]) {
    const res = await fetch(base + path);
    assert.equal(res.status, 200, path);
    assert.match(res.headers.get("content-type") ?? "", /text\/html/);
    assert.match(await res.text(), /<div id="root">/);
  }
  const missing = await fetch(base + "/ui/assets/missing.js");
  assert.equal(missing.status, 404);
});

it("answers every error as JSON", async () => {
  const unknown = await fetch(base + "/nope");
  assert.equal(unknown.status, 404);
  assert.ok((await unknown.json()).error);

  const badJson = await fetch(base + "/patients", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{bad",
  });
  assert.equal(badJson.status, 400);
  assert.ok((await badJson.json()).error);

  const reception = { "x-user-id": "rita", "x-user-role": "reception" };
  const unknownMove = await fetch(base + "/appointments/nope/fly", { method: "POST", headers: reception });
  assert.equal(unknownMove.status, 404);
  const unknownRow = await fetch(base + "/appointments/nope/arrive", { method: "POST", headers: reception });
  assert.equal(unknownRow.status, 404);
  const anonymous = await fetch(base + "/appointments/nope/arrive", { method: "POST" });
  assert.equal(anonymous.status, 401);

  const list = await fetch(base + "/appointments?limit=abc");
  assert.equal(list.status, 400);
  const empty = await (await fetch(base + "/appointments")).json();
  assert.deepEqual(empty, { items: [], total: 0 });
});
