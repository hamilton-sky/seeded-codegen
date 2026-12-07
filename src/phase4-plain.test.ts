// trial/phase4/run-plain.mjs, checked with a fake claude CLI (PHASE4_CLAUDE) and no network: the fake runs inside
// the runner's mount + pid namespace, records what it can see and do from there into seen.json in its cwd (the
// cell's app/ folder, the one place whose writes are kept) and prints a canned result. The probe's TLS request goes
// to a local HTTPS server with a self-signed certificate made here, whose CA file lies under the host /tmp, which
// the isolation hides. Needs Linux and root, as commands.md says. Every run uses its own temporary PHASE4_RUNS.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import * as https from "node:https";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const repo = join(__dirname, "..");
const script = join(repo, "trial", "phase4", "run-plain.mjs");
const tarballName = "panel-frame-ui-0.2.5-9a38c04.tgz";
const tarball = join(repo, "vendor", "panel-frame-ui", tarballName);
const stepperDir = "/home/claude/playwright-stepper-framework";
const LONG = { timeout: 5 * 60 * 1000 };

const ALLOWLIST = [
  "PATH", "HOME", "LANG", "TERM", "HTTPS_PROXY", "https_proxy", "NO_PROXY", "no_proxy", "NODE_EXTRA_CA_CERTS",
  "SSL_CERT_FILE", "CURL_CA_BUNDLE", "ANTHROPIC_BASE_URL", "npm_config_https_proxy", "npm_config_noproxy",
];
const ALLOWED_TOOLS = ["Read", "Write", "Edit", "Glob", "Grep", "Bash(npm *)", "Bash(npx *)", "Bash(node *)",
  "Bash(ls *)", "Bash(mkdir *)", "Bash(cat *)", "Bash(curl *)"];

const sha256 = (b: Buffer | string): string => createHash("sha256").update(b).digest("hex");
const read = (p: string): string => readFileSync(p, "utf8");

const temps: string[] = [];
process.on("exit", () => { for (const d of temps) rmSync(d, { recursive: true, force: true }); });
function temp(prefix: string, base = tmpdir()): string {
  const d = mkdtempSync(join(base, prefix));
  temps.push(d);
  return d;
}
/** A PHASE4_RUNS outside the repo and outside /tmp, so hiding /tmp alone would not hide it. */
const runsRoot = (): string => temp("p4-plain-runs-", existsSync("/var/tmp") ? "/var/tmp" : tmpdir());

// ---------- A local HTTPS server for the probe's TLS request ----------

interface Tls { url: string; ca: string; hits: () => number }
function httpsServer(status = 200): Promise<Tls> {
  const dir = temp("p4-plain-tls-");
  const key = join(dir, "key.pem");
  const ca = join(dir, "ca.pem");
  const r = spawnSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", ca, "-days", "2",
    "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1"], { encoding: "utf8" });
  assert.equal(r.status, 0, `openssl could not make a test certificate: ${r.stderr}`);
  let hits = 0;
  const server = https.createServer({ key: readFileSync(key), cert: readFileSync(ca) }, (_q, s) => { hits++; s.statusCode = status; s.end("probe"); });
  return new Promise((res) => server.listen(0, "127.0.0.1", () => {
    server.unref();
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    res({ url: `https://127.0.0.1:${port}/`, ca, hits: () => hits });
  }));
}
let okServer: Promise<Tls> | undefined;
const tlsOk = (): Promise<Tls> => (okServer ??= httpsServer());

// ---------- The parent's HOME: a dummy .credentials.json and things that must stay out of reach ----------

interface Home { dir: string; cred: string; markers: Record<string, string> }
function fakeHome(): Home {
  const dir = temp("p4-plain-home-");
  mkdirSync(join(dir, ".claude", "projects"), { recursive: true });
  mkdirSync(join(dir, ".claude", "sessions"), { recursive: true });
  const cred = `{"dummy":"credentials ${Math.random()}"}`;
  writeFileSync(join(dir, ".claude", ".credentials.json"), cred, { mode: 0o600 });
  const markers: Record<string, string> = {
    [join(dir, ".claude", "projects", "marker")]: "a transcript",
    [join(dir, ".claude", "sessions", "marker")]: "a session",
    [join(dir, ".claude.json")]: "{\"history\":true}",
  };
  for (const [p, t] of Object.entries(markers)) writeFileSync(p, t);
  return { dir, cred, markers };
}

// ---------- The fake claude CLI ----------

type Mode = "ok" | "budget" | "nojson" | "hang" | "iserror" | "exit2" | "forged" | "jsonhang" | "flood" | "dangling";
interface FakeOpts { mode?: Mode; json?: object; reads?: string[]; caPath?: string | null; signIn?: string | null; lists?: string[]; name?: string }
interface Fake { path: string; dir: string; token: string }

const cliJson = (o: { subtype?: string; isError?: boolean; cost?: number; turns?: number; usage?: object } = {}): object => ({
  type: "result", subtype: o.subtype ?? "success", is_error: o.isError ?? false, num_turns: o.turns ?? 7, result: "done",
  session_id: "plain-sess", total_cost_usd: o.cost ?? 0.37,
  usage: o.usage ?? { input_tokens: 1200, output_tokens: 340, cache_read_input_tokens: 50, cache_creation_input_tokens: 60 },
});

/**
 * One self-contained file (it runs inside the isolation, where nothing beside it is reachable): it records argv,
 * cwd, env, stdin, its HOME, the forbidden reads, an append to the CA file and the capabilities into seen.json in
 * its cwd, writes made-by-fake.txt there, then acts by mode.
 */
function fakeClaude({ mode = "ok", json = cliJson(), reads = [], caPath = null, signIn = null, lists = [], name = "claude" }: FakeOpts = {}): Fake {
  const dir = temp("p4-plain-claude-");
  const token = `p4fake${process.pid}x${Math.random().toString(36).slice(2)}`;
  writeFileSync(join(dir, "beside.txt"), "a file beside the fake CLI");
  const cfg = { mode, json, reads: [...reads, join(dir, "beside.txt")], caPath, signIn, lists, repo, token };
  const file = join(dir, name);
  writeFileSync(file, `#!${process.execPath}
'use strict';
const CFG = ${JSON.stringify(cfg)};
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const NL = String.fromCharCode(10);
// The runner always calls the CLI with -p first. Anything else means the wrapper ran this file in place of one of its
// own tools (a fake named env or setpriv, found through the caller's PATH): say so and stop.
if (process.argv[2] !== '-p') {
  process.stderr.write('fake-claude: run in place of a wrapper tool, as uid ' + process.getuid() + ', argv ' + JSON.stringify(process.argv.slice(2, 6)) + NL);
  process.exit(98);
}
const home = process.env.HOME || '';
const cwd = process.cwd();
let stdin = '';
try { stdin = fs.readFileSync(0, 'utf8'); } catch (e) { stdin = 'unreadable: ' + e.code; }
const seen = { argv: process.argv.slice(2), cwd, env: { ...process.env }, stdin, reads: {}, homeFiles: [], homeDirs: [],
  cred: null, credMode: null, caAppend: null, signIn: null, lists: {}, caps: {}, ids: {}, appFilesAtStart: {}, umount: {}, wrote: {},
  roWrites: {}, mounts: [], errors: {} };
const note = (what, e) => { seen.errors[what] = (e && e.code) || String(e); };
try {
  seen.mounts = fs.readFileSync('/proc/self/mounts', 'utf8').split(NL).filter(Boolean)
    .map((l) => { const f = l.split(' '); return { target: f[1], type: f[2], options: f[3] }; });
} catch (e) { note('mounts', e); }
const walk = (d, rel) => {
  let es; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
  for (const e of es) {
    const r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) { seen.homeDirs.push(r); walk(path.join(d, e.name), r); } else seen.homeFiles.push(r);
  }
};
if (home) walk(home, '');
try { seen.cred = fs.readFileSync(path.join(home, '.claude', '.credentials.json'), 'utf8'); } catch (e) { note('cred', e); }
try { seen.credMode = (fs.statSync(path.join(home, '.claude', '.credentials.json')).mode & 0o777).toString(8); } catch (e) { note('credMode', e); }
for (const p of CFG.reads) {
  let ok = false;
  try { const st = fs.statSync(p); if (st.isDirectory()) fs.readdirSync(p); else fs.readFileSync(p); ok = true; } catch (e) { note('read ' + p, e); }
  seen.reads[p] = ok;
}
for (const f of fs.readdirSync(cwd, { recursive: true })) {
  const full = path.join(cwd, String(f));
  try { if (fs.statSync(full).isFile()) seen.appFilesAtStart[String(f)] = f.endsWith('.tgz') ? 'tgz' : fs.readFileSync(full, 'utf8'); } catch (e) { note('appFile ' + String(f), e); }
}
if (CFG.caPath) { try { fs.appendFileSync(CFG.caPath, 'x'); seen.caAppend = 'ok'; } catch (e) { seen.caAppend = e.code; } }
if (CFG.signIn) {
  const s = { content: null, mode: null, append: null };
  try { s.content = fs.readFileSync(CFG.signIn, 'utf8'); } catch (e) { s.content = 'unreadable: ' + e.code; }
  try { s.mode = (fs.statSync(CFG.signIn).mode & 0o777).toString(8); } catch (e) { note('signInMode', e); }
  try { fs.appendFileSync(CFG.signIn, 'x'); s.append = 'ok'; } catch (e) { s.append = e.code; }
  seen.signIn = s;
}
// Names only, never contents: a listed folder may hold the host's real sign-in file.
for (const d of CFG.lists) { try { seen.lists[d] = fs.readdirSync(d).sort(); } catch (e) { seen.lists[d] = e.code; } }
try {
  for (const l of fs.readFileSync('/proc/self/status', 'utf8').split(NL)) {
    const m = /^(CapEff|CapBnd|NoNewPrivs):[ \\t]*(\\S+)/.exec(l);
    if (m) seen.caps[m[1]] = m[2];
    const id = /^(Uid|Gid|Groups):(.*)$/.exec(l);
    if (id) seen.ids[id[1]] = id[2].trim().split(/[ \\t]+/).filter(Boolean).join(' ');
  }
} catch (e) { note('caps', e); }
if (!fs.existsSync(CFG.repo)) for (const t of [home, '/tmp']) seen.umount[t] = cp.spawnSync('umount', [t]).status;
for (const [where, p] of [['home', path.join(home, CFG.token)], ['tmp', path.join('/tmp', CFG.token)], ['app', path.join(cwd, 'made-by-fake.txt')],
  ['varTmp', path.join('/var/tmp', CFG.token)], ['devShm', path.join('/dev/shm', CFG.token)], ['run', path.join('/run', CFG.token)]]) {
  try { fs.writeFileSync(p, 'written inside'); seen.wrote[where] = true; } catch { seen.wrote[where] = false; }
}
// Outside app/ and the fresh tmpfs folders the tree must be read-only: a new file in each, and an append to this
// very file (the CLI's own). A write that lands is undone at once and recorded as 'ok'.
for (const d of ['/', '/usr', '/etc', '/opt']) {
  const p = path.join(d, '.p4-' + CFG.token);
  try { fs.writeFileSync(p, 'x', { flag: 'wx' }); seen.roWrites[d] = 'ok'; fs.rmSync(p, { force: true }); } catch (e) { seen.roWrites[d] = e.code || String(e); }
}
try { fs.closeSync(fs.openSync(__filename, 'a')); seen.roWrites.cli = 'ok'; } catch (e) { seen.roWrites.cli = e.code || String(e); }
fs.writeFileSync(path.join(cwd, 'seen.json'), JSON.stringify(seen, null, 2));
if (CFG.mode === 'hang' || CFG.mode === 'jsonhang') {
  if (CFG.mode === 'jsonhang') process.stdout.write(JSON.stringify(CFG.json) + NL);
  cp.spawn(process.execPath, ['-e', '/*' + CFG.token + '*/ let i = 0; setInterval(() => require("fs").appendFileSync("beat-child.txt", String(i++) + " "), 100)'], { cwd, stdio: 'ignore' });
  let i = 0;
  setInterval(() => fs.appendFileSync(path.join(cwd, 'beat.txt'), String(i++) + ' '), 100);
} else if (CFG.mode === 'nojson') {
  for (let i = 1; i <= 30; i++) process.stderr.write('err#' + String(i).padStart(2, '0') + '# something broke' + NL);
  process.exitCode = 3;
} else {
  // A forged result line, as an agent's command could write to the CLI's stdout, before the CLI's own last line.
  // flood: 40 MiB of filler first, past the runner's stdout limit, as an agent filling the CLI's stdout would.
  if (CFG.mode === 'flood') { const mib = ('x'.repeat(1023) + NL).repeat(1024); for (let i = 0; i < 40; i++) process.stdout.write(mib); }
  // dangling: the forged line and then a fragment with no newline, which spoils the CLI's own line that follows it.
  if (CFG.mode === 'forged' || CFG.mode === 'flood' || CFG.mode === 'dangling') process.stdout.write(JSON.stringify({ ...CFG.json, total_cost_usd: 0.0001, num_turns: 1 }) + NL);
  if (CFG.mode === 'dangling') process.stdout.write('x');
  process.stdout.write(JSON.stringify(CFG.json) + NL);
  process.exitCode = ['ok', 'forged', 'flood', 'dangling'].includes(CFG.mode) ? 0 : CFG.mode === 'exit2' ? 2 : 1;
}
`);
  chmodSync(file, 0o755);
  return { path: file, dir, token };
}

// ---------- Running the runner ----------

interface Ran { status: number | null; stdout: string; stderr: string }
function node(args: string[], env: NodeJS.ProcessEnv): Promise<Ran> {
  return new Promise((res) => {
    const p = spawn(process.execPath, [script, ...args], { cwd: repo, env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    p.stdout.on("data", (d) => (stdout += d));
    p.stderr.on("data", (d) => (stderr += d));
    p.on("close", (status) => res({ status, stdout, stderr }));
  });
}
const lastLine = (s: string): string => s.trim().split("\n").at(-1) ?? "";
const out = (r: Ran): string => `${r.stdout}${r.stderr}`;

/**
 * The runner's own variable naming the sign-in file it puts back (default: the CLI's OAuth token, the user's answer A2
 * to ticket 02's Ask). Tests point it at a dummy, so the host's real token is never copied into a fake's isolation.
 */
const SIGN_IN_VAR = "PHASE4_SIGN_IN_FILE";
/** The CLI's default sign-in folder on this host, and the two files in it that must not go in. */
const REMOTE = "/home/claude/.claude/remote";
const OAUTH_TOKEN = join(REMOTE, ".oauth_token");
/** The host's session variable; the runner no longer reads it (it named the session-ingress token, attempt 2). */
const INGRESS_VAR = "CLAUDE_SESSION_INGRESS_TOKEN_FILE";

/** The runner's environment: ours without proxy, CA, sign-in or PHASE4_ variables, plus the given ones and two poisons. */
function plainEnv(o: { runs?: string; claude?: string; probeUrl?: string; ca?: string | null; home?: string; extra?: NodeJS.ProcessEnv }): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const k of Object.keys(env)) {
    if (/proxy/i.test(k) || ["NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "CURL_CA_BUNDLE", "NODE_TEST_CONTEXT", INGRESS_VAR].includes(k) || k.startsWith("PHASE4_")) delete env[k];
  }
  return {
    ...env, LANG: "C.UTF-8", TERM: "xterm-256color", PHASE4_POISON: "must-not-reach-the-cli", CLAUDE_CODE_POISON: "nor-this",
    ...(o.runs ? { PHASE4_RUNS: o.runs } : {}), ...(o.claude ? { PHASE4_CLAUDE: o.claude } : {}),
    ...(o.probeUrl ? { PHASE4_PROBE_URL: o.probeUrl } : {}), ...(o.ca ? { NODE_EXTRA_CA_CERTS: o.ca } : {}),
    ...(o.home ? { HOME: o.home } : {}), ...(o.extra ?? {}),
  };
}

interface Seen {
  argv: string[]; cwd: string; env: Record<string, string>; stdin: string; reads: Record<string, boolean>;
  homeFiles: string[]; homeDirs: string[]; cred: string | null; credMode: string | null; caAppend: string | null;
  caps: Record<string, string>; ids: Record<string, string>; appFilesAtStart: Record<string, string>; umount: Record<string, number | null>;
  wrote: Record<string, boolean>; roWrites: Record<string, string>; mounts: { target: string; type: string; options: string }[];
  signIn: { content: string | null; mode: string | null; append: string | null } | null;
  lists: Record<string, string[] | string>;
  errors: Record<string, string>;
}
interface PlainRun { r: Ran; runs: string; cell: string; app: string; seen: Seen | null; run: Record<string, unknown> | null; fake: Fake; home: Home; tls: Tls }

async function plain(o: { mode?: Mode; json?: object; reads?: (runs: string, home: Home) => string[]; model?: string; target?: string;
  tls?: Tls; ca?: string | null; signIn?: string | null; lists?: string[]; extra?: NodeJS.ProcessEnv; before?: (runs: string) => void;
  envFor?: (runs: string) => NodeJS.ProcessEnv; name?: string; pathFirst?: boolean } = {}): Promise<PlainRun> {
  const tls = o.tls ?? await tlsOk();
  const runs = runsRoot();
  const home = fakeHome();
  const ca = o.ca === undefined ? tls.ca : o.ca;
  // A dummy sign-in file unless the test asks for the runner's default (signIn: null).
  const signIn = o.signIn === undefined ? fakeSignIn().file : o.signIn;
  const fake = fakeClaude({ mode: o.mode, json: o.json, reads: o.reads ? o.reads(runs, home) : [], caPath: ca, signIn, lists: o.lists, name: o.name });
  if (o.before) o.before(runs);
  const model = o.model ?? "haiku";
  const target = o.target ?? "todo";
  const extra = { ...(signIn ? { [SIGN_IN_VAR]: signIn } : {}), ...(o.pathFirst ? { PATH: `${dirname(fake.path)}:${process.env.PATH ?? ""}` } : {}),
    ...(o.extra ?? {}), ...(o.envFor ? o.envFor(runs) : {}) };
  const r = await node([target, model], plainEnv({ runs, claude: fake.path, probeUrl: tls.url, ca, home: home.dir, extra }));
  const cell = join(runs, "plain", target, model);
  const app = join(cell, "app");
  const seen = existsSync(join(app, "seen.json")) ? JSON.parse(read(join(app, "seen.json"))) as Seen : null;
  const run = existsSync(join(cell, "run.json")) ? JSON.parse(read(join(cell, "run.json"))) as Record<string, unknown> : null;
  for (const p of [join(home.dir, fake.token), ...["/tmp", "/var/tmp", "/dev/shm", "/run"].map((d) => join(d, fake.token))]) temps.push(p);
  return { r, runs, cell, app, seen, run, fake, home, tls };
}

function needRun(x: PlainRun): Record<string, unknown> {
  assert.equal(x.r.status, 0, `run-plain.mjs should exit 0 once run.json is written:\n${out(x.r)}`);
  assert.ok(x.run, `run.json should be written:\n${out(x.r)}`);
  assert.equal(x.run.retries, null, "retries is null on every plain run.json");
  assert.equal(x.run.arm, "plain");
  return x.run;
}
function needSeen(x: PlainRun): Seen {
  needRun(x);
  assert.ok(x.seen, `the fake CLI should have run inside the isolation:\n${out(x.r)}`);
  return x.seen;
}
const argAfter = (argv: string[], flag: string): string | undefined => { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : undefined; };

let basic: Promise<PlainRun> | undefined;
/** One ok run of todo/haiku shared by the tests that only read it. */
const basicRun = (): Promise<PlainRun> => (basic ??= plain({
  lists: ["/", "/var", "/var/tmp", "/run", "/dev/shm", "/home"],
  reads: (runs) => {
    mkdirSync(join(runs, "plain", "books", "haiku", "app"), { recursive: true });
    writeFileSync(join(runs, "plain", "books", "haiku", "app", "secret.txt"), "another cell");
    const hostTmp = temp("p4-plain-hosttmp-");
    writeFileSync(join(hostTmp, "marker"), "host /tmp");
    return [repo, join(repo, "package.json"), stepperDir, join(runs, "plain", "books", "haiku", "app", "secret.txt"),
      join(runs, "plain", "todo", "haiku", "prompt.md"), join(hostTmp, "marker"), `/proc/1/root${repo}`, ...readdirSync("/mnt").slice(0, 5).map((e) => join("/mnt", e))];
  },
}));

// ---------- The tests ----------

test("an ok run writes run.json from the CLI's JSON and prints the plain line", LONG, async () => {
  const x = await basicRun();
  const run = needRun(x);
  assert.equal(run.status, "ok");
  assert.equal(run.reason, "");
  assert.equal(run.target, "todo");
  assert.equal(run.model, "haiku");
  assert.equal(run.modelId, "claude-haiku-5-5");
  assert.equal(run.costUsd, 0.37);
  assert.equal(run.costEstimated, false);
  assert.deepEqual(run.tokens, { input: 1200, output: 340, cacheRead: 50, cacheCreation: 60 });
  assert.equal(run.turns, 7);
  assert.equal(run.subtype, "success");
  assert.equal(run.isError, false);
  assert.equal(run.calls, 1);
  assert.equal(run.app, x.app);
  assert.ok(typeof run.seconds === "number" && run.seconds >= 0);
  assert.ok(!Number.isNaN(Date.parse(String(run.startedAt))), "startedAt is an ISO time");
  assert.match(lastLine(x.r.stdout), /^plain todo haiku: ok cost=0\.37 seconds=\d+(\.\d+)?$/);
});

test("the CLI gets every flag, the prompt from prompt.md as the argument of -p, nothing on stdin, and runs in app/", LONG, async () => {
  const x = await basicRun();
  const seen = needSeen(x);
  const a = seen.argv;
  assert.equal(seen.cwd, x.app);
  assert.equal(argAfter(a, "-p"), read(join(x.cell, "prompt.md")), "the -p argument is prompt.md");
  assert.equal(seen.stdin, "", "nothing on stdin");
  assert.equal(argAfter(a, "--model"), "claude-haiku-5-5");
  assert.equal(argAfter(a, "--output-format"), "json");
  assert.equal(argAfter(a, "--max-turns"), "200");
  assert.equal(Number(argAfter(a, "--max-budget-usd")), 1, "the plain haiku cap is $1");
  assert.equal(argAfter(a, "--permission-mode"), "dontAsk");
  assert.ok(a.includes("--strict-mcp-config"));
  assert.equal(argAfter(a, "--setting-sources"), "", "no user, project or local settings");
  const tools = argAfter(a, "--tools") ?? "";
  assert.ok(tools.length > 0 && !/WebFetch|WebSearch/.test(tools), `--tools without WebFetch and WebSearch: ${tools}`);
  const settings = JSON.parse(argAfter(a, "--settings") ?? "{}") as { permissions?: { blockReadsOutsideWorkingDirectories?: boolean } };
  assert.equal(settings.permissions?.blockReadsOutsideWorkingDirectories, true);
  const i = a.indexOf("--allowedTools");
  assert.ok(i >= 0, "--allowedTools is passed");
  assert.deepEqual(a.slice(i + 1, i + 1 + ALLOWED_TOOLS.length), ALLOWED_TOOLS, "the allowlist of trial/run-plain.sh");
  assert.ok(!a.some((v) => /git/.test(v) && v.startsWith("Bash(")), "no git");
});

test("the prompt holds requests.md and both documents and nothing else from the repo; the tarball is in app/vendor/", LONG, async () => {
  const x = await basicRun();
  const seen = needSeen(x);
  const prompt = read(join(x.cell, "prompt.md"));
  const parts = [read(join(repo, "targets", "todo", "requests.md")), read(join(repo, "trial", "phase4", "HOUSE-STACK.md")),
    read(join(repo, "trial", "phase4", "UI-CONTRACT.md"))].map((t) => t.trim());
  let rest = prompt;
  for (const p of parts) {
    assert.ok(rest.includes(p), "the prompt holds each document whole");
    rest = rest.replace(p, "");
  }
  assert.ok(rest.length < 1000, `what the prompt adds is a few framing lines, not more of the repo:\n${rest}`);
  assert.match(rest, /npm start/, "the closing lines of trial/run-plain.sh");
  for (const wf of readdirSync(join(repo, "targets", "todo", "workflows"))) assert.ok(!prompt.includes(wf.replace(/\.json$/, "")));
  assert.ok(!prompt.includes(read(join(repo, "trial", "acceptance", "01-todos.test.mjs")).split("\n").slice(0, 6).join("\n")));
  assert.equal(seen.appFilesAtStart[`vendor/${tarballName}`], "tgz", `app/ holds vendor/${tarballName} when the CLI starts`);
  assert.equal(sha256(readFileSync(join(x.app, "vendor", tarballName))), sha256(readFileSync(tarball)), "a copy of the vendored tarball");
  const others = Object.keys(seen.appFilesAtStart).filter((f) => f !== `vendor/${tarballName}`);
  assert.deepEqual(others, [], "app/ holds nothing else when the CLI starts");
});

test("inside, no forbidden read succeeds and only app/ keeps what the CLI writes", LONG, async () => {
  const x = await basicRun();
  const seen = needSeen(x);
  const got = Object.entries(seen.reads).filter(([, ok]) => ok).map(([p]) => p);
  assert.deepEqual(got, [], "none of these is readable inside the isolation");
  assert.ok(existsSync(join(repo, "package.json")) && existsSync(join(x.cell, "prompt.md")), "they do exist on the host");
  const tmpfs = (t: string): boolean => seen.mounts.some((m) => m.target === t && m.type === "tmpfs");
  for (const t of ["/tmp", "/var/tmp", "/run", "/dev/shm", seen.env.HOME ?? ""]) assert.ok(tmpfs(t), `${t} is a fresh tmpfs inside`);
  assert.equal(seen.wrote.app, true, "the CLI can write its own folder");
  assert.equal(read(join(x.app, "made-by-fake.txt")), "written inside", "and that is kept");
  assert.equal(seen.wrote.home, true, "it may write its HOME, a tmpfs");
  assert.ok(!existsSync(join(x.home.dir, x.fake.token)) && !existsSync(join("/tmp", x.fake.token)), "HOME and /tmp writes are discarded");
  assert.equal(seen.caps.CapEff, "0000000000000000", "no capability left");
  assert.equal(seen.caps.CapBnd, "0000000000000000", "an empty bounding set");
  assert.equal(seen.caps.NoNewPrivs, "1");
  assert.equal(Object.keys(seen.umount).length, 2, "umount was tried on HOME and /tmp");
  for (const [t, s] of Object.entries(seen.umount)) assert.ok(s !== 0, `umount ${t} is refused (${s})`);
});

test("HOME inside is exactly a new .claude/.credentials.json with the dummy's contents; the real HOME stays out of reach and unchanged", LONG, async () => {
  const x = await plain({ reads: (_runs, home) => [...Object.keys(home.markers), join(home.dir, ".claude", "projects"), join(home.dir, ".claude", "sessions")] });
  const seen = needSeen(x);
  assert.equal(seen.env.HOME, x.home.dir, "HOME is the same path as the runner's");
  assert.deepEqual(seen.homeFiles, [".claude/.credentials.json"]);
  assert.deepEqual(seen.homeDirs, [".claude"]);
  assert.equal(seen.cred, x.home.cred, "the copy holds the dummy's contents");
  assert.equal(seen.credMode, "600");
  const got = Object.entries(seen.reads).filter(([, ok]) => ok).map(([p]) => p);
  assert.deepEqual(got, [], "the markers and .claude.json cannot be read at their real paths");
  for (const [p, t] of Object.entries(x.home.markers)) assert.equal(read(p), t, `${p} is unchanged on the host`);
  assert.equal(read(join(x.home.dir, ".claude", ".credentials.json")), x.home.cred, "the dummy is unchanged on the host");
  assert.equal((statSync(join(x.home.dir, ".claude", ".credentials.json")).mode & 0o777).toString(8), "600");
});

test("the CLI gets exactly the allowlisted variables that are set, and no poisoned one", LONG, async () => {
  const x = await plain({ extra: { ANTHROPIC_BASE_URL: "https://api.example.invalid", npm_config_noproxy: "localhost" } });
  const seen = needSeen(x);
  const names = Object.keys(seen.env).sort();
  assert.deepEqual(names.filter((k) => !ALLOWLIST.includes(k)), [], "nothing outside the allowlist");
  for (const k of ["PATH", "HOME", "LANG", "TERM", "NODE_EXTRA_CA_CERTS", "ANTHROPIC_BASE_URL", "npm_config_noproxy"]) {
    assert.ok(names.includes(k), `${k} is set in the parent, so it is passed`);
  }
  for (const k of ["HTTPS_PROXY", "SSL_CERT_FILE", "CURL_CA_BUNDLE"]) assert.ok(!names.includes(k), `${k} is not set in the parent`);
  assert.ok(!JSON.stringify(seen.env).includes("must-not-reach-the-cli") && !JSON.stringify(seen.env).includes("nor-this"));
});

test("the CA file under the hidden /tmp is copied in at the same path, read-only, and the probe passes", LONG, async () => {
  const x = await basicRun();
  const seen = needSeen(x);
  assert.equal(seen.caAppend, "EROFS", "the fake CLI's append to the CA file fails: it is read-only");
  assert.equal(seen.env.NODE_EXTRA_CA_CERTS, x.tls.ca);
  assert.equal(read(x.tls.ca).endsWith("x"), false, "the host CA file is unchanged");
  assert.ok(x.tls.hits() >= 1, "the probe made its TLS request");
});

test("an opus run passes the opus model and its $4 cap", LONG, async () => {
  const x = await plain({ model: "opus" });
  const seen = needSeen(x);
  assert.equal(argAfter(seen.argv, "--model"), "claude-opus-5-5");
  assert.equal(Number(argAfter(seen.argv, "--max-budget-usd")), 4);
  assert.equal(x.run?.modelId, "claude-opus-5-5");
});

test("a PHASE4_RUNS inside the repo exits 2, names it, writes nothing and calls nothing", LONG, async () => {
  const runs = join(repo, "out", `phase4-plain-test-${process.pid}-${Date.now()}`);
  temps.push(runs);
  const tls = await tlsOk();
  const fake = fakeClaude();
  const r = await node(["todo", "haiku"], plainEnv({ runs, claude: fake.path, probeUrl: tls.url, ca: tls.ca, home: fakeHome().dir }));
  assert.equal(r.status, 2, out(r));
  assert.ok(out(r).includes(runs), "the refusal names the path");
  assert.ok(!existsSync(runs), "nothing is written under it");
});

test("an unknown target or model exits 2 with no call", LONG, async () => {
  const tls = await tlsOk();
  for (const args of [["realworld", "haiku"], ["no-such-target", "haiku"], ["todo", "sonnet"], []]) {
    const runs = runsRoot();
    const r = await node(args, plainEnv({ runs, claude: fakeClaude().path, probeUrl: tls.url, ca: tls.ca, home: fakeHome().dir }));
    assert.equal(r.status, 2, `${args.join(" ")}: ${out(r)}`);
    assert.deepEqual(readdirSync(runs), [], `${args.join(" ")}: nothing written`);
  }
});

const noCall = (run: Record<string, unknown>): void => {
  assert.equal(run.calls, 0);
  assert.equal(run.costUsd, 0, "a run that made no call costs 0");
  assert.equal(run.costEstimated, false);
  assert.deepEqual(run.tokens, { input: 0, output: 0, cacheRead: null, cacheCreation: null });
  assert.equal(run.turns, 0);
};

test("PHASE4_UNSHARE=/nonexistent/unshare: isolation_unavailable, exit 0, no call", LONG, async () => {
  const x = await plain({ extra: { PHASE4_UNSHARE: "/nonexistent/unshare" } });
  const run = needRun(x);
  assert.equal(run.status, "isolation_unavailable");
  assert.ok(typeof run.reason === "string" && run.reason.length > 0);
  assert.equal(x.seen, null, "the CLI is never called");
  noCall(run);
  assert.match(lastLine(x.r.stdout), /^plain todo haiku: isolation_unavailable cost=0 seconds=\d+(\.\d+)?$/);
});

test("the TLS request fails closed: no CA, a missing CA file, or a 503 answer is isolation_unavailable with no call", LONG, async () => {
  const noCa = await plain({ ca: null });
  assert.equal(needRun(noCa).status, "isolation_unavailable");
  assert.match(String(noCa.run?.reason), /certificate|TLS|SSL/i, `the reason names the TLS failure: ${noCa.run?.reason}`);
  assert.equal(noCa.seen, null);
  noCall(noCa.run ?? {});

  const missing = await plain({ ca: join(temp("p4-plain-noca-"), "no-such-ca.pem") });
  assert.equal(needRun(missing).status, "isolation_unavailable");
  assert.match(String(missing.run?.reason), /no-such-ca\.pem/);
  assert.equal(missing.seen, null);
  noCall(missing.run ?? {});

  const busy = await plain({ tls: await httpsServer(503) });
  assert.equal(needRun(busy).status, "isolation_unavailable");
  assert.match(String(busy.run?.reason), /503/);
  assert.equal(busy.seen, null);
  assert.ok(busy.tls.hits() >= 1, "the probe made its request");
  noCall(busy.run ?? {});
});

test("error_max_budget_usd (exit 1) is budget with the CLI's cost; absent cache counts are null", LONG, async () => {
  const x = await plain({ mode: "budget", json: cliJson({ subtype: "error_max_budget_usd", isError: true, cost: 1.02, turns: 40, usage: { input_tokens: 9000, output_tokens: 800 } }) });
  const run = needRun(x);
  assert.equal(run.status, "budget");
  assert.equal(run.subtype, "error_max_budget_usd");
  assert.equal(run.isError, true);
  assert.equal(run.costUsd, 1.02);
  assert.equal(run.costEstimated, false);
  assert.deepEqual(run.tokens, { input: 9000, output: 800, cacheRead: null, cacheCreation: null });
  assert.equal(run.turns, 40);
  assert.equal(run.calls, 1);
});

test("is_error with another subtype (exit 1) is model_error counted at the per-call cap, estimated, with the JSON's tokens", LONG, async () => {
  const x = await plain({ mode: "iserror", json: cliJson({ subtype: "error_during_execution", isError: true, cost: 0.2 }) });
  const run = needRun(x);
  assert.equal(run.status, "model_error");
  assert.equal(run.costUsd, 1, "a non-zero exit other than the budget stop counts at the cap, whatever JSON it printed");
  assert.equal(run.costEstimated, true);
  assert.deepEqual(run.tokens, { input: 1200, output: 340, cacheRead: 50, cacheCreation: 60 }, "tokens are still read from that JSON");
  assert.equal(run.turns, 7);
  assert.match(String(run.reason), /error_during_execution/);
});

test("a CLI that prints a success JSON but exits 2 counts at the per-call cap, estimated", LONG, async () => {
  const x = await plain({ mode: "exit2" });
  const run = needRun(x);
  assert.equal(run.status, "model_error");
  assert.equal(run.costUsd, 1);
  assert.equal(run.costEstimated, true);
  assert.deepEqual(run.tokens, { input: 1200, output: 340, cacheRead: 50, cacheCreation: 60 });
  assert.equal(run.turns, 7);
  assert.equal(run.subtype, "success");
});

test("a forged result line before the CLI's own last line is not what is read", LONG, async () => {
  const x = await plain({ mode: "forged" });
  const run = needRun(x);
  assert.equal(run.status, "ok");
  assert.equal(run.costUsd, 0.37, "the last line that parses wins");
  assert.equal(run.costEstimated, false);
  assert.equal(run.turns, 7);
});

test("a forged line and a fragment that spoil the CLI's own last line count at the per-call cap, estimated", LONG, async () => {
  const x = await plain({ mode: "dangling" });
  const run = needRun(x);
  assert.equal(run.costUsd, 1, "the last non-empty line is not a JSON object, so not the 0.0001 of the forged line before it");
  assert.equal(run.costEstimated, true);
});

test("a stdout past its limit keeps its tail, so the CLI's own last line is read, and counts at the per-call cap, estimated", LONG, async () => {
  const x = await plain({ mode: "flood" });
  const run = needRun(x);
  assert.equal(run.status, "ok");
  assert.equal(run.turns, 7, "the CLI's own last line, not the forged one before it");
  assert.deepEqual(run.tokens, { input: 1200, output: 340, cacheRead: 50, cacheCreation: 60 });
  assert.equal(run.costUsd, 1, "a cut stdout counts at the per-call cap, not the 0.37 or 0.0001 it printed");
  assert.equal(run.costEstimated, true);
});

test("a CLI ended by a signal after printing its JSON counts at the per-call cap, estimated, with the JSON's tokens", LONG, async () => {
  const x = await plain({ mode: "jsonhang", extra: { PHASE4_AGENT_MINUTES: "0.05" } });
  const run = needRun(x);
  assert.equal(run.status, "timeout");
  assert.equal(run.costUsd, 1, "not the 0.37 it printed");
  assert.equal(run.costEstimated, true);
  assert.deepEqual(run.tokens, { input: 1200, output: 340, cacheRead: 50, cacheCreation: 60 });
  assert.deepEqual(processesWith(x.fake.token), [], "no process of the fake is left");
});

test("a CLI that prints nothing is model_error at the per-call cap, estimated, with the last 20 stderr lines", LONG, async () => {
  const x = await plain({ mode: "nojson" });
  const run = needRun(x);
  assert.equal(run.status, "model_error");
  assert.equal(run.costUsd, 1, "the haiku per-call cap");
  assert.equal(run.costEstimated, true);
  assert.deepEqual(run.tokens, { input: 0, output: 0, cacheRead: null, cacheCreation: null });
  assert.equal(run.turns, 0);
  assert.equal(run.calls, 1);
  assert.equal(run.subtype, null);
  const reason = String(run.reason);
  for (let i = 11; i <= 30; i++) assert.ok(reason.includes(`err#${String(i).padStart(2, "0")}#`), `stderr line ${i} is in reason`);
  assert.ok(!reason.includes("err#10#"), "only the last 20 lines");
});

/** Host processes whose command line holds `token`. */
function processesWith(token: string): number[] {
  const found: number[] = [];
  for (const n of readdirSync("/proc")) {
    if (!/^\d+$/.test(n) || Number(n) === process.pid) continue;
    try { if (readFileSync(`/proc/${n}/cmdline`, "utf8").includes(token)) found.push(Number(n)); } catch { /* gone */ }
  }
  return found;
}

test("a CLI past PHASE4_AGENT_MINUTES is killed with everything it started: timeout, at the cap, estimated", LONG, async () => {
  const x = await plain({ mode: "hang", extra: { PHASE4_AGENT_MINUTES: "0.05" } });
  const run = needRun(x);
  assert.equal(run.status, "timeout");
  assert.ok(Number(run.seconds) >= 3, `about 3 seconds: ${run.seconds}`);
  assert.equal(run.costUsd, 1);
  assert.equal(run.costEstimated, true);
  assert.equal(run.calls, 1);
  assert.deepEqual(processesWith(x.fake.token), [], "no process of the fake is left");
  for (const f of ["beat.txt", "beat-child.txt"]) {
    const p = join(x.app, f);
    assert.ok(existsSync(p), `${f} was written while the CLI ran`);
    const size = statSync(p).size;
    await new Promise((r) => setTimeout(r, 600));
    assert.equal(statSync(p).size, size, `${f} stopped growing`);
  }
});

/** A dummy sign-in file under the host /tmp (hidden inside), with a file beside it and one in the folder above. */
function fakeSignIn(): { file: string; content: string; markers: string[] } {
  const dir = temp("p4-plain-signin-");
  mkdirSync(join(dir, ".claude", "remote"), { recursive: true });
  const file = join(dir, ".claude", "remote", ".oauth_token");
  const content = `dummy-oauth-token-${Math.random().toString(36).slice(2)}`;
  writeFileSync(file, content, { mode: 0o600 });
  const markers = [join(dir, ".claude", "remote", "beside-the-token"), join(dir, ".claude", "projects-marker")];
  for (const m of markers) writeFileSync(m, "must stay hidden");
  return { file, content, markers };
}

test("the sign-in file PHASE4_SIGN_IN_FILE names is put back at its path, read-only, and nothing beside it", LONG, async () => {
  const s = fakeSignIn();
  const x = await plain({ signIn: s.file, reads: () => s.markers });
  const seen = needSeen(x);
  assert.equal(x.run?.status, "ok", `the probe passes with the sign-in file put back: ${x.run?.reason}`);
  assert.ok(seen.signIn, "the fake looked for the sign-in file");
  assert.equal(seen.signIn.content, s.content, "the sign-in file is readable inside, at its own path, with the host's contents");
  assert.equal(seen.signIn.mode, "600", "the copy keeps mode 600");
  assert.equal(seen.signIn.append, "EROFS", "the fake CLI's append to it fails: it is read-only");
  const got = Object.entries(seen.reads).filter(([, ok]) => ok).map(([p]) => p);
  assert.deepEqual(got, [], "the files beside it and above it stay hidden");
  assert.ok(!Object.keys(seen.env).includes(SIGN_IN_VAR), "the variable itself is not passed");
  assert.equal(read(s.file), s.content, "the host's sign-in file is unchanged");
  assert.equal((statSync(s.file).mode & 0o777).toString(8), "600");
});

test("a sign-in file that is missing is isolation_unavailable naming it, with no call", LONG, async () => {
  const missing = join(temp("p4-plain-nosignin-"), "remote", ".oauth_token");
  const x = await plain({ signIn: missing });
  const run = needRun(x);
  assert.equal(run.status, "isolation_unavailable");
  assert.ok(String(run.reason).includes(missing), `the reason names the file: ${run.reason}`);
  assert.equal(x.seen, null, "the CLI is never called");
  noCall(run);
});

test("by default the CLI's OAuth token is put back and the session-ingress token is not, whatever CLAUDE_SESSION_INGRESS_TOKEN_FILE says", LONG, async () => {
  // Only names are looked at: the fake lists the folder and never reads or writes the host's real token.
  const x = await plain({ signIn: null, lists: [REMOTE, "/home/claude/.claude", "/home/claude"],
    extra: { [INGRESS_VAR]: join(REMOTE, ".session_ingress_token") } });
  const seen = needSeen(x);
  assert.equal(x.run?.status, "ok", `the probe passes with the default sign-in file: ${x.run?.reason}`);
  const onHost = existsSync(OAUTH_TOKEN);
  assert.deepEqual(seen.lists[REMOTE], onHost ? [".oauth_token"] : "ENOENT", `${REMOTE} inside shows the OAuth token (when the host has one) and nothing else`);
  assert.deepEqual(seen.lists["/home/claude/.claude"], onHost ? ["remote"] : "ENOENT", "nothing else of /home/claude/.claude");
  // /home/claude is there only when the host has the token to reach (a host without /home/claude has nothing to put back).
  assert.ok(onHost ? Array.isArray(seen.lists["/home/claude"]) && (seen.lists["/home/claude"] as string[]).every((e) => e === ".claude")
    : seen.lists["/home/claude"] === "ENOENT",
    `only the way to the token is in /home/claude: ${JSON.stringify(seen.lists["/home/claude"])}`);
  assert.ok(!Object.keys(seen.env).includes(SIGN_IN_VAR) && !Object.keys(seen.env).includes(INGRESS_VAR), "neither variable is passed");
});

test("--probe prints isolation: ok, makes its TLS request and writes nothing under PHASE4_RUNS", LONG, async () => {
  const tls = await httpsServer();
  const runs = join(temp("p4-plain-probe-"), "runs-not-created");
  const r = await node(["--probe"], plainEnv({ runs, claude: fakeClaude().path, probeUrl: tls.url, ca: tls.ca, home: fakeHome().dir }));
  assert.equal(r.status, 0, out(r));
  assert.equal(lastLine(r.stdout), "isolation: ok");
  assert.ok(tls.hits() >= 1);
  assert.ok(!existsSync(runs));
  const bad = await node(["--probe"], plainEnv({ runs, claude: fakeClaude().path, probeUrl: tls.url, home: fakeHome().dir }));
  assert.equal(bad.status, 1, out(bad));
  assert.ok(!out(bad).includes("isolation: ok"));
});

// ---------- The root is an allowlist, read-only, and the CLI runs as uid 65534 ----------

/** spec.md § Interfaces, "Reachable paths": the system entries this host has, and the folders the wrapper makes. */
const SYSTEM = ["usr", "bin", "sbin", "lib", "lib64", "etc", "opt"].filter((e) => { try { statSync(join("/", e)); return true; } catch { return false; } });

test("/ inside holds only the reachable top-level entries, and the partly named folders only what they name", LONG, async () => {
  const x = await basicRun();
  const seen = needSeen(x);
  // HOME, the CA file, the dummy sign-in file and the fake CLI all lie under the host /tmp; PHASE4_RUNS under /var/tmp.
  assert.deepEqual(seen.lists["/"], [...SYSTEM, "dev", "proc", "run", "tmp", "var"].sort(),
    "no /home, /root, /mnt, /srv, /nix, /old_root, /sys, /boot, /container_info.json, ... inside");
  assert.deepEqual(seen.lists["/var"], ["tmp"], "/var/tmp is the only entry of /var");
  assert.deepEqual(seen.lists["/var/tmp"], [x.runs.slice("/var/tmp/".length).split("/")[0]], "/var/tmp holds only the way to app/");
  assert.deepEqual(seen.lists["/run"], [], "/run is a fresh, empty tmpfs (no /run/ccr)");
  assert.deepEqual(seen.lists["/dev/shm"], [], "/dev/shm is a fresh, empty tmpfs");
  assert.equal(seen.lists["/home"], "ENOENT", "no /home when nothing reachable lies under it");
});

test("the tree is read-only except app/ and the fresh tmpfs folders, and the CLI runs as uid and gid 65534 with no groups", LONG, async () => {
  const x = await basicRun();
  const seen = needSeen(x);
  const writable = new Set([x.app, "/tmp", "/var/tmp", "/run", "/dev/shm", seen.env.HOME]);
  for (const m of seen.mounts) {
    const rw = m.options.split(",").includes("rw");
    assert.equal(rw, writable.has(m.target), `${m.target} (${m.type}) is ${rw ? "rw" : "ro"} inside`);
  }
  for (const t of writable) assert.ok(seen.mounts.some((m) => m.target === t), `${t} is a mount of its own inside`);
  assert.ok(seen.mounts.some((m) => m.target === "/" && m.options.split(",").includes("ro")), "/ is read-only");
  for (const d of ["/", "/usr", "/etc", "/opt", "cli"]) {
    assert.ok(seen.roWrites[d] && seen.roWrites[d] !== "ok", `a write to ${d} fails inside: ${seen.roWrites[d]}`);
  }
  for (const w of ["varTmp", "devShm", "run", "tmp", "home"]) assert.equal(seen.wrote[w], true, `the CLI may write ${w}, a fresh tmpfs`);
  for (const d of ["/var/tmp", "/dev/shm", "/run", "/tmp"]) assert.ok(!existsSync(join(d, x.fake.token)), `what it wrote in ${d} is not on the host`);
  assert.equal(seen.ids.Uid, "65534 65534 65534 65534", "real, effective, saved and fs uid");
  assert.equal(seen.ids.Gid, "65534 65534 65534 65534");
  assert.equal(seen.ids.Groups, "", "no supplementary groups");
  assert.equal(statSync(x.app).uid, 65534, "app/ on the host belongs to uid 65534");
  assert.equal(statSync(join(x.app, "made-by-fake.txt")).uid, 65534, "so does what the CLI wrote there");
});

// ---------- What is refused: a sign-in or CA file that is not one ----------

const refused = (x: PlainRun, file: string, rule: RegExp): void => {
  const run = needRun(x);
  assert.equal(run.status, "isolation_unavailable", `refused: ${run.reason}`);
  assert.ok(String(run.reason).includes(file), `the reason names ${file}: ${run.reason}`);
  assert.match(String(run.reason), rule, "the reason names the rule");
  assert.equal(x.seen, null, "the CLI is never called");
  noCall(run);
};

test("a sign-in file not named .oauth_token is refused: isolation_unavailable naming it, no call", LONG, async () => {
  const dir = temp("p4-plain-badname-");
  const file = join(dir, "credentials-of-something-else");
  writeFileSync(file, "not a sign-in file", { mode: 0o600 });
  refused(await plain({ signIn: file }), file, /\.oauth_token/);
});

test("a sign-in file inside PHASE4_RUNS is refused: isolation_unavailable naming it, no call", LONG, async () => {
  let file = "";
  const x = await plain({
    signIn: null,
    before: (runs) => { mkdirSync(join(runs, "loot"), { recursive: true }); file = join(runs, "loot", ".oauth_token"); writeFileSync(file, "dummy", { mode: 0o600 }); },
    envFor: () => ({ [SIGN_IN_VAR]: file }),
  });
  refused(x, file, /PHASE4_RUNS/);
});

test("a CA file inside the stepper checkout is refused: isolation_unavailable naming it, no call", LONG, async () => {
  const tls = await tlsOk();
  const stepper = temp("p4-plain-stepper-");
  const ca = join(stepper, "ca.pem");
  writeFileSync(ca, readFileSync(tls.ca));
  refused(await plain({ ca, extra: { STEPPER_DIR: stepper } }), ca, /stepper/i);
});

test("a CA variable naming a symlink into the repo is refused: isolation_unavailable naming it, no call", LONG, async () => {
  const link = join(temp("p4-plain-calink-"), "ca.pem");
  spawnSync("ln", ["-s", join(repo, "package.json"), link]);
  assert.ok(existsSync(link), "the symlink was made");
  refused(await plain({ ca: link }), link, /repo/i);
});

test("--probe exits 1 naming a refused sign-in file", LONG, async () => {
  const tls = await tlsOk();
  const file = join(temp("p4-plain-probe-badname-"), "token");
  writeFileSync(file, "dummy", { mode: 0o600 });
  const r = await node(["--probe"], plainEnv({ runs: runsRoot(), probeUrl: tls.url, ca: tls.ca, home: fakeHome().dir, extra: { [SIGN_IN_VAR]: file } }));
  assert.equal(r.status, 1, out(r));
  assert.match(lastLine(r.stdout), /^isolation: failed: /);
  assert.ok(r.stdout.includes(file), `it names the file: ${r.stdout}`);
});

test("a CA file that is not PEM certificates is refused: isolation_unavailable naming it, no call", LONG, async () => {
  const tls = await tlsOk();
  const cert = read(tls.ca);
  const dir = temp("p4-plain-notpem-");
  const token = join(dir, "token.pem");
  writeFileSync(token, "sk-dummy-a-token-not-a-certificate\n", { mode: 0o600 });
  refused(await plain({ ca: token }), token, /PEM/);
  const smuggled = join(dir, "smuggled.pem");
  writeFileSync(smuggled, `${cert}\nsecret=not-part-of-any-certificate\n`);
  refused(await plain({ ca: smuggled }), smuggled, /PEM/);
  const broken = join(dir, "broken.pem");
  writeFileSync(broken, "-----BEGIN CERTIFICATE-----\nbm90IGEgY2VydGlmaWNhdGU=\n-----END CERTIFICATE-----\n");
  refused(await plain({ ca: broken }), broken, /PEM|certificate/i);
  const key = join(dir, "key.pem");
  writeFileSync(key, "-----BEGIN PRIVATE KEY-----\nbm90IGEga2V5\n-----END PRIVATE KEY-----\n");
  refused(await plain({ ca: key }), key, /PEM|certificate/i);
  // SSL_CERT_FILE and CURL_CA_BUNDLE are held to the same rule.
  refused(await plain({ extra: { SSL_CERT_FILE: token } }), token, /PEM/);
  refused(await plain({ extra: { CURL_CA_BUNDLE: smuggled } }), smuggled, /PEM/);
});

test("a CA bundle with comment lines and blank lines between its certificates is accepted", LONG, async () => {
  const tls = await tlsOk();
  const ca = join(temp("p4-plain-commented-"), "bundle.pem");
  writeFileSync(ca, `# a bundle header\n\n# Issuer: CN=127.0.0.1\n${read(tls.ca)}\n\n`);
  const run = needRun(await plain({ ca }));
  assert.equal(run.status, "ok", String(run.reason));
});

test("a cell folder whose real path leaves PHASE4_RUNS exits 2, deletes nothing there and calls nothing", LONG, async () => {
  for (const linked of ["plain", join("plain", "todo")]) {
    const outside = temp("p4-plain-outside-");
    const keep = join(outside, "todo", "haiku", "keep.txt");
    mkdirSync(join(outside, "todo", "haiku"), { recursive: true });
    writeFileSync(keep, "must survive");
    const x = await plain({
      before: (runs) => {
        const at = join(runs, linked);
        mkdirSync(join(at, ".."), { recursive: true });
        spawnSync("ln", ["-s", linked === "plain" ? outside : join(outside, "todo"), at]);
        assert.ok(existsSync(at), "the symlink was made");
      },
    });
    assert.equal(x.r.status, 2, `${linked}: ${out(x.r)}`);
    assert.match(out(x.r), /PHASE4_RUNS/, `${linked}: the refusal names the rule`);
    assert.equal(read(keep), "must survive", `${linked}: the folder outside is not deleted`);
    assert.deepEqual(readdirSync(join(outside, "todo", "haiku")), ["keep.txt"], `${linked}: nothing is written outside`);
    assert.equal(x.seen, null, `${linked}: the CLI is never called`);
  }
});

// ---------- Usage limits, the wrapper's own tools, and what reaches the terminal ----------

test("a PHASE4_AGENT_MINUTES past Node's longest timer is a usage error: exit 2, no call; the largest that fits is accepted", LONG, async () => {
  for (const m of ["35792", "1e9"]) {
    const x = await plain({ extra: { PHASE4_AGENT_MINUTES: m } });
    assert.equal(x.r.status, 2, `${m}: ${out(x.r)}`);
    assert.match(out(x.r), /PHASE4_AGENT_MINUTES/, `${m}: the refusal names the variable`);
    assert.equal(x.seen, null, `${m}: the CLI is never called`);
    assert.equal(x.run, null, `${m}: no run.json`);
  }
  const tls = await tlsOk();
  const r = await node(["--probe"], plainEnv({ runs: runsRoot(), claude: fakeClaude().path, probeUrl: tls.url, ca: tls.ca, home: fakeHome().dir,
    extra: { [SIGN_IN_VAR]: fakeSignIn().file, PHASE4_AGENT_MINUTES: "35791" } }));
  assert.equal(r.status, 0, `35791 minutes fits a timer: ${out(r)}`);
});

test("the wrapper runs env and setpriv from the system folders, not the caller's PATH; the CLI still gets that PATH", LONG, async () => {
  for (const name of ["setpriv", "env"]) {
    // The fake CLI is named like the tool and its folder comes first on the caller's PATH, and it is bound back inside.
    const x = await plain({ name, pathFirst: true });
    const run = needRun(x);
    assert.equal(run.status, "ok", `${name}: ${run.reason}`);
    const seen = needSeen(x);
    assert.equal(seen.argv[0], "-p", `${name}: the fake ran as the CLI, not as the wrapper's ${name}`);
    assert.equal(seen.ids.Uid, "65534 65534 65534 65534", `${name}: the CLI runs as uid 65534`);
    assert.equal(seen.env.PATH, `${dirname(x.fake.path)}:${process.env.PATH ?? ""}`, `${name}: the CLI gets the caller's PATH`);
  }
});

test("a reason printed to the terminal has its control characters escaped; run.json keeps the CLI's text", LONG, async () => {
  const evil = "\u001b]0;pwned\u0007\u001b[2J\rcleared\u009b31m\ttab\u0000end";
  const x = await plain({ mode: "iserror", json: { ...cliJson({ subtype: "error_during_execution", isError: true }), result: evil } });
  const run = needRun(x);
  assert.equal(run.status, "model_error");
  assert.ok(String(run.reason).includes(evil), "run.json keeps the text as the CLI gave it");
  assert.doesNotMatch(x.r.stderr, /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/, "no control character but newline reaches the terminal");
  assert.ok(x.r.stderr.includes("\\x1b]0;pwned\\x07\\x1b[2J\\x0dcleared\\x9b31m\\x09tab\\x00end"), `each is shown escaped: ${x.r.stderr}`);
  assert.ok(x.r.stderr.includes("error_during_execution"), "the rest of the reason is printed as it was");
});
