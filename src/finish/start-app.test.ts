// startApp against a tiny fixture server (an npm package whose `start` serves HTTP on $PORT): the port is free, health is
// waited for, and stop() kills the whole process group, grandchildren included.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as net from "node:net";
import { AppStartError, appKind, freePort, startApp } from "./start-app";

const dirs: string[] = [];
process.on("exit", () => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

/** An app folder: package.json with `start`, and the server file. */
function fixture(server: string, manifestFiles?: string[]): string {
  const dir = mkdtempSync(join(tmpdir(), "finish-app-"));
  dirs.push(dir);
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "fixture", scripts: { start: "node server.js" } }));
  writeFileSync(join(dir, "server.js"), server);
  if (manifestFiles) writeFileSync(join(dir, ".codegen-manifest.json"), JSON.stringify({ generator: "seeded-codegen", files: Object.fromEntries(manifestFiles.map((f) => [f, "0".repeat(64)])) }));
  return dir;
}

/** Running, not a zombie: a killed grandchild whose parent died too stays a zombie until PID 1 reaps it, and `kill -0` still finds it. */
const alive = (pid: number): boolean => {
  try { process.kill(pid, 0); } catch { return false; }
  try { return !/^\d+ \(.*\) Z/.test(readFileSync(`/proc/${pid}/stat`, "utf8")); } catch { return true; }
};
const portFree = (port: number): Promise<boolean> => new Promise((res) => {
  const s = net.createServer();
  s.once("error", () => res(false));
  s.listen(port, "127.0.0.1", () => s.close(() => res(true)));
});

const SERVER = `require("http").createServer((req, res) => { res.statusCode = req.url === "/health" ? 200 : 404; res.end("hi"); }).listen(Number(process.env.PORT), "127.0.0.1");`;

test("freePort gives a port nothing listens on", async () => {
  assert.ok(await portFree(await freePort()));
});

test("appKind reads the backend off the manifest and refuses a folder that is not a generated app", () => {
  assert.equal(appKind(fixture("", ["src/server/main.ts"])), "typescript");
  assert.equal(appKind(fixture("", ["server/main.py", "pyproject.toml"])), "python");
  assert.throws(() => appKind(fixture("")), (e) => e instanceof AppStartError && /no \.codegen-manifest\.json/.test(e.message));
  assert.throws(() => appKind(fixture("", ["README.md"])), /neither src\/server\/main\.ts nor server\/main\.py/);
  const dir = fixture("");
  writeFileSync(join(dir, ".codegen-manifest.json"), "{ not json");
  assert.throws(() => appKind(dir), /cannot be read as the generator's manifest/);
  writeFileSync(join(dir, ".codegen-manifest.json"), JSON.stringify({ generator: "someone-else", files: {} }));
  assert.throws(() => appKind(dir), /cannot be read/);
});

test("it starts the app on a free port, waits for health, and stop() frees the port and kills the group", async () => {
  const app = await startApp(fixture(SERVER, ["src/server/main.ts"]));
  try {
    assert.equal(app.kind, "typescript");
    const res = await fetch(`${app.base}/health`);
    assert.equal(res.status, 200);
    assert.ok(alive(app.pid));
    assert.equal(await portFree(app.port), false, "the app holds its port");
  } finally {
    await app.stop();
  }
  assert.equal(alive(app.pid), false, "the leader is gone");
  assert.ok(await portFree(app.port), "the port is free again");
  await app.stop();   // twice is fine
});

test("any HTTP answer counts as healthy: a generated app has no /health route and answers 404", async () => {
  const app = await startApp(fixture(`require("http").createServer((q, r) => { r.statusCode = 404; r.end(); }).listen(Number(process.env.PORT), "127.0.0.1");`), { anyApp: true });
  try { assert.equal((await fetch(`${app.base}/health`)).status, 404); } finally { await app.stop(); }
});

test("a grandchild of the app dies with it", async () => {
  const dir = fixture(`
const { spawn } = require("node:child_process");
const kid = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], { stdio: "ignore" });
console.log("KID " + kid.pid);
${SERVER}`);
  const app = await startApp(dir, { anyApp: true });
  const kid = Number(/KID (\d+)/.exec(await waitFor(() => app.output(), /KID \d+/))![1]);
  assert.ok(alive(kid));
  await app.stop();
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(alive(kid), false, "the group's other members are killed too");
});

async function waitFor(read: () => string, re: RegExp): Promise<string> {
  for (let i = 0; i < 50; i++) { const t = read(); if (re.test(t)) return t; await new Promise((r) => setTimeout(r, 50)); }
  throw new Error(`never printed ${re}`);
}

test("an app that exits before answering is an AppStartError with its last output", async () => {
  const dir = fixture(`console.error("boom: cannot bind"); process.exit(3);`);
  await assert.rejects(startApp(dir, { anyApp: true }), (e) => e instanceof AppStartError && /exited before answering/.test(e.message) && /boom: cannot bind/.test(e.message));
});

test("an app that never answers is killed at the timeout", async () => {
  const dir = fixture(`console.log("started but silent"); setInterval(() => {}, 1000);`);
  const t0 = Date.now();
  await assert.rejects(startApp(dir, { anyApp: true, timeoutMs: 600, pollMs: 50 }), (e) => e instanceof AppStartError && /did not answer \/health within 0\.6s/.test(e.message) && /started but silent/.test(e.message));
  assert.ok(Date.now() - t0 < 10_000);
});
