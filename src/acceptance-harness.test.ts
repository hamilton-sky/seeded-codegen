// trial/acceptance/harness.mjs startApp(dir, readyPath), checked against tiny stand-in apps: a folder whose
// package.json `start` runs a node server. The app counts as started once GET <readyPath> answers 2xx, with redirects
// not followed, whatever `/` does (spec.md § Story 1, § Interfaces: Acceptance harness). Run 1 scored an app 0 of 5
// API checks because its UI's `/` redirected to itself. TRIAL_HARNESS_START_MS, set only here, shortens the 60 s wait.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const repo = join(__dirname, "..");
const harness = join(repo, "trial", "acceptance", "harness.mjs");
const LOG_LINE = "STAND-IN-APP-LOG";

const temps: string[] = [];
process.on("exit", () => { for (const d of temps) rmSync(d, { recursive: true, force: true }); });

/** A stand-in app: `npm start` runs `source`, a CommonJS script that may use PORT. It ends itself after 2 minutes. */
function standIn(source: string): string {
  const dir = mkdtempSync(join(tmpdir(), "harness-app-"));
  temps.push(dir);
  const app = join(dir, "app");
  mkdirSync(app);
  writeFileSync(join(app, "package.json"), JSON.stringify({ name: "stand-in", private: true, scripts: { start: "node server.cjs" } }));
  writeFileSync(join(app, "server.cjs"), `console.log(${JSON.stringify(LOG_LINE)});\nsetTimeout(() => process.exit(0), 120000).unref();\n${source}\n`);
  return app;
}

/** A node server that answers each request with `handler(q, r)`'s body. */
const server = (handler: string): string =>
  `require("node:http").createServer((q, r) => { ${handler} }).listen(Number(process.env.PORT), "127.0.0.1");`;

/**
 * startApp(app, ...args) in a child node process, the wait shortened to waitMs. Resolves { ok: true } when it
 * resolved (the app is stopped at once), or { ok: false, message } with what it threw.
 */
function start(app: string, args: unknown[], waitMs: number): Promise<{ ok: boolean; message?: string }> {
  const script = `import { startApp } from ${JSON.stringify(pathToFileURL(harness).href)};
try { const a = await startApp(...JSON.parse(process.env.START_ARGS)); a.stop(); console.log(JSON.stringify({ ok: true })); }
catch (e) { console.log(JSON.stringify({ ok: false, message: e.message })); }`;
  const { NODE_TEST_CONTEXT: _outer, ...env } = process.env;
  return new Promise((res, rej) => {
    const p = spawn(process.execPath, ["--input-type=module", "-e", script], {
      env: { ...env, APP_DIR: app, START_ARGS: JSON.stringify([app, ...args]), TRIAL_HARNESS_START_MS: String(waitMs) },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let out = "";
    let err = "";
    p.stdout.on("data", (d) => { out += d; });
    p.stderr.on("data", (d) => { err += d; });
    p.on("error", rej);
    p.on("close", () => {
      const last = out.trim().split("\n").at(-1) ?? "";
      try { res(JSON.parse(last)); } catch { rej(new Error(`the child printed no result:\n${out}${err}`)); }
    });
  });
}

const LONG = { timeout: 60_000 };

test("an app whose / redirects to itself but whose readyPath answers 200 starts", LONG, async () => {
  const app = standIn(server(`if (q.url === "/things") { r.setHeader("content-type", "application/json"); r.end("[]"); return; }
    r.statusCode = 302; r.setHeader("location", "/"); r.end();`));
  const t0 = Date.now();
  const o = await start(app, ["/things"], 20_000);
  assert.deepEqual(o, { ok: true }, o.message);
  assert.ok(Date.now() - t0 < 15_000, "it should start as soon as /things answers, without waiting on /");
});

test("a readyPath that redirects to itself fails with a redirect loop, the app's log after it", LONG, async () => {
  const app = standIn(server(`r.statusCode = 302; r.setHeader("location", "/things"); r.end();`));
  const o = await start(app, ["/things"], 2_000);
  assert.equal(o.ok, false, "a /things that always redirects should never count as started");
  assert.match(o.message!, /^app did not start in \d+s: GET \/things: redirect loop \(302 to \/things\)\n/);
  assert.match(o.message!, new RegExp(LOG_LINE));
});

test("a readyPath that redirects elsewhere is not followed, and the error says where it pointed", LONG, async () => {
  const app = standIn(server(`if (q.url === "/things") { r.statusCode = 302; r.setHeader("location", "/login"); r.end(); return; }
    r.setHeader("content-type", "application/json"); r.end("[]");`));
  const o = await start(app, ["/things"], 2_000);
  assert.equal(o.ok, false, "a 302 at /things is not 2xx, so the app should never count as started");
  assert.match(o.message!, /^app did not start in \d+s: GET \/things: 302\b.*\/login/);
  assert.doesNotMatch(o.message!, /redirect loop/);
});

test("an app that never listens fails naming the path and the connection error", LONG, async () => {
  const app = standIn("setInterval(() => {}, 1000);");
  const o = await start(app, ["/things"], 2_000);
  assert.equal(o.ok, false, "nothing listens, so the app should never count as started");
  assert.match(o.message!, /^app did not start in \d+s: GET \/things: \S.*\n/);
  assert.match(o.message!, new RegExp(LOG_LINE));
});

test("readyPath is required and must start with /", LONG, async () => {
  const app = standIn(server(`r.setHeader("content-type", "application/json"); r.end("[]");`));
  for (const args of [[], ["things"]]) {
    const o = await start(app, args, 2_000);
    assert.equal(o.ok, false, `startApp(dir${args.map((a) => `, ${JSON.stringify(a)}`).join("")}) should be refused`);
    assert.match(o.message!, /readyPath/);
  }
});
