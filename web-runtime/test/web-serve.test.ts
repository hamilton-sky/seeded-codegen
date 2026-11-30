// The UI on the app's port: /ui/ serves the built dist/web (vite build runs before the tests in the CLI gate),
// client routes get index.html, a missing asset or a path that tries to leave dist/web is the JSON 404.
// Copied as is into every --ui app (test/web-serve.test.ts).
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { readdirSync, readFileSync } from "node:fs";
import http, { type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { openDb, type Db } from "../src/db/client.ts";
import { createApp } from "../src/server/app.ts";

const webDir = new URL("../dist/web/", import.meta.url);
const packageJson = readFileSync(new URL("../package.json", import.meta.url), "utf8");

let db: Db;
let server: Server;
let port: number;

before(async () => {
  db = await openDb();
  server = createApp(db).listen(0, "127.0.0.1");
  await once(server, "listening");
  port = (server.address() as AddressInfo).port;
});

after(async () => {
  server.close();
  await db.$client.close();
});

type Answer = { status: number; type: string; location: string | undefined; text: string };

/** A GET with the path sent exactly as written: fetch would normalise `%2e%2e` and `..` away. */
function get(path: string): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path, method: "GET" }, (res) => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => (text += chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, type: res.headers["content-type"] ?? "", location: res.headers.location, text }));
    });
    req.on("error", reject);
    req.end();
  });
}

function assertJson404(r: Answer, what: string): void {
  assert.equal(r.status, 404, `${what}: ${r.status} ${r.text.slice(0, 200)}`);
  assert.match(r.type, /application\/json/, what);
  assert.equal(typeof (JSON.parse(r.text) as { error?: unknown }).error, "string", what);
}

test("GET / redirects to /ui/", async () => {
  const r = await get("/");
  assert.equal(r.status, 302);
  assert.equal(r.location, "/ui/");
});

test("GET /ui/ is the built index.html", async () => {
  const r = await get("/ui/");
  assert.equal(r.status, 200);
  assert.match(r.type, /text\/html/);
  assert.equal(r.text, readFileSync(new URL("index.html", webDir), "utf8"));
});

test("a client route answers the same index.html", async () => {
  const index = (await get("/ui/")).text;
  for (const path of ["/ui/things", "/ui/things/new", "/ui/things/some-id", "/ui/things/some-id/edit"]) {
    const r = await get(path);
    assert.equal(r.status, 200, path);
    assert.match(r.type, /text\/html/, path);
    assert.equal(r.text, index, path);
  }
});

test("a built asset is served as is", async () => {
  const assets = readdirSync(new URL("assets/", webDir));
  const js = assets.find((f) => f.endsWith(".js"));
  assert.ok(js, `dist/web/assets holds a .js file: ${assets.join(", ")}`);
  const r = await get(`/ui/assets/${js}`);
  assert.equal(r.status, 200);
  assert.equal(r.text, readFileSync(new URL(`assets/${js}`, webDir), "utf8"));
});

test("a missing asset is the JSON 404", async () => {
  assertJson404(await get("/ui/assets/nope.js"), "/ui/assets/nope.js");
});

test("a path that tries to leave dist/web never returns a file outside it", async () => {
  for (const path of ["/ui/..%2fpackage.json", "/ui/%2e%2e/package.json", "/ui/../package.json", "/ui/assets/..%2f..%2f..%2fpackage.json", "/ui/%2e%2e%2fpackage.json"]) {
    const r = await get(path);
    assert.notEqual(r.text, packageJson, path);
    assert.ok(!r.text.includes('"dependencies"'), `${path}: ${r.status} ${r.text.slice(0, 200)}`);
    assert.notEqual(r.status, 200, path);
  }
});

test("a POST under /ui/ is not answered with the page", async () => {
  const r = await new Promise<Answer>((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: "/ui/things", method: "POST" }, (res) => {
      let text = "";
      res.on("data", (chunk: Buffer) => (text += chunk.toString("utf8")));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, type: res.headers["content-type"] ?? "", location: undefined, text }));
    });
    req.on("error", reject);
    req.end();
  });
  assertJson404(r, "POST /ui/things");
});

test("an API route still answers JSON beside the UI", async () => {
  assertJson404(await get("/no-such-route"), "/no-such-route");
});
