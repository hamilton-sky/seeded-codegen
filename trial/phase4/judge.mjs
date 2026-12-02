#!/usr/bin/env node
// The phase 4 judge (spec.md Story 4): judges any app folder, plain or seeded, the same way. --arm only labels the
// output; it changes nothing the judge does.
//
// usage: node trial/phase4/judge.mjs --arm <plain|seeded> --target <t> --app <dir> --out <dir>
//        (after npm run build: the reference site is rendered with the compiled dist/)
//
// env:   PHASE4_STEPPER_MJS       the script the workflows run with (default trial/stepper.mjs; tests use a fake)
//        STEPPER_DIR              passed on to it (its default: /home/claude/playwright-stepper-framework)
//        STEPPER_PYTHON           the Python for trial/screenshots.py (default /home/claude/.stepper-venv/bin/python)
//        BROWSER_EXECUTABLE_PATH  the browser (default /opt/pw-browsers/chromium)
//
// The target is read as trial/accept-ui.mjs reads it: the acceptance file from targets/<t>/target.json, the
// workflows from targets/<t>/workflows/*.json, the reference spec targets/<t>/spec.json when present, else
// target.json's "spec". From that spec it renders, with the compiled buildApiModel and renderWeb and no network,
// <out>/reference/stepper-site/ (poms/<t>/, stepper/sites/<t>/) and <out>/reference/ui-pages.json, and judges every
// app with them; an app's own stepper-site/ and ui-pages.json are never used.
//
// Then, in this order: `npm install --no-audit --no-fund` when <app>/node_modules/ is missing; `npm run build`
// (fits.build; a failure does not stop the later checks); the acceptance file over HTTP
// (`APP_DIR=<app> node --test --test-reporter=tap <file>`); the workflows
// (`node <PHASE4_STEPPER_MJS> run --site <out>/reference/stepper-site <app> <workflow.json>...`); the screenshots
// (`npm start` on a free port, `trial/screenshots.py <out>/reference <base> <out>/screenshots`, light and dark);
// the dependencies of spec.md § Decisions in package.json; `npm run typecheck`; `npm test`. An app with no
// package.json is judged without starting anything: every check fails with "no package.json".
// A Python target (target.json "backend": "python", HOUSE-STACK-PYTHON.md) is judged the same way, with three
// differences: after npm install, `<CODEGEN_PYTHON or python3.13> -m venv .venv` and `pip install -r requirements.txt`
// when <app>/.venv/ is missing; typecheck is `.venv/bin/python -m mypy` (then `npx tsc -p tsconfig.web.json` when that
// file is there) and test is `.venv/bin/python -m pytest -q`, not npm scripts; and the dependencies are react, the
// kit's package and fastapi, pydantic, sqlalchemy and alembic (requirements.txt or pyproject.toml). For either backend
// the UI package checked is the reference spec's `ui.kit`'s (KIT_PACKAGE), panel-frame-ui when it names none.
// Every child gets the allowlisted environment of spec.md § Interfaces ("Child environment"; CHILD_ENV below), never
// a copy of ours, and runs in its own process group under its timeout and is killed on SIGINT/SIGTERM; trial/stepper.mjs
// gets SIGINT forwarded and is waited for, so it removes what it installed. Logs land in <out>/logs/.
//
// Writes <out>/judge.json (spec.md § Interfaces) and prints, last,
// "judge <arm> <target>: acceptance <p>/<t>, workflows <p>/<t>, fits <yes|no>, screenshots <n>/<m>".
// Exit 0 when it judged, 1 when it could not (judge.json still written, infra: true): trial/stepper.mjs refused
// (exit 2) or ended without its "<P> passed, <F> failed" line, or the reference could not be rendered. 2 on usage.
import { spawn } from "node:child_process";
import {
  createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { shotRoles } from "../shot-roles.mjs";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const TARGETS = join(REPO, "targets");
const SCREENSHOTS_PY = join(REPO, "trial", "screenshots.py");
const STEPPER_MJS = resolve(process.env.PHASE4_STEPPER_MJS || join(REPO, "trial", "stepper.mjs"));
const PYTHON = process.env.STEPPER_PYTHON || "/home/claude/.stepper-venv/bin/python";
const BROWSER = process.env.BROWSER_EXECUTABLE_PATH || "/opt/pw-browsers/chromium";
/** spec.md § Decisions, "Fits the stack": the house stack's dependencies (a TypeScript target on panel-frame-ui). */
export const DEPS = ["express", "zod", "drizzle-orm", "@electric-sql/pglite", "react", "panel-frame-ui"];
/** The package that shows an app uses a UI kit (the reference spec's `ui.kit`), in place of panel-frame-ui. */
export const KIT_PACKAGE = Object.freeze({ "panel-frame-ui": "panel-frame-ui", shadcn: "tailwindcss", mui: "@mui/material" });
/** A Python target's dependencies: in package.json (the UI) and in requirements.txt or pyproject.toml (the server). */
export const PY_DEPS = ["fastapi", "pydantic", "sqlalchemy", "alembic"];
/** The interpreter a Python app's .venv is made with, when it has none (HOUSE-STACK-PYTHON.md). */
const APP_PYTHON = process.env.CODEGEN_PYTHON || "python3.13";
const MIN = 60_000;
const INSTALL_MS = 15 * MIN;
const BUILD_MS = 10 * MIN;
const ACCEPT_MS = 5 * MIN;
const WORKFLOWS_MS = 60 * MIN;
const SHOTS_MS = 15 * MIN;
const FITS_MS = 10 * MIN;
const APP_START_MS = 60_000;
/** How long trial/stepper.mjs gets after SIGINT to remove what it installed before its group is killed. */
const FORWARD_GRACE_MS = 2 * MIN;
/** The most of a child's output kept in memory (its log file gets all of it). */
const KEEP = 1 << 20;
const USAGE = "usage: node trial/phase4/judge.mjs --arm <plain|seeded> --target <t> --app <dir> --out <dir>";
/**
 * spec.md § Interfaces, "Child environment": the only variables of ours a child gets, each when it is set here. The
 * app's scripts, `npm start`, the acceptance run and the screenshots run code a model wrote, so the host's tokens
 * (GH_TOKEN, AWS_*, CLAUDE_*, ...) must never reach them; each call adds only its own variables (start()'s `add`).
 */
const CHILD_ENV = [
  "PATH", "HOME", "USER", "LANG", "LC_ALL", "TZ", "TERM", "TMPDIR", "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "http_proxy",
  "https_proxy", "no_proxy", "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "CURL_CA_BUNDLE", "REQUESTS_CA_BUNDLE", "npm_config_cache",
  "npm_config_https_proxy", "npm_config_noproxy", "NODE_OPTIONS", "PIP_CERT", "PIP_CONFIG_FILE", "PIP_INDEX_URL",
];
/** What the workflow run (trial/stepper.mjs) is passed on, when set here: it reads them for its own children. */
const STEPPER_ENV = ["STEPPER_DIR", "STEPPER_PYTHON", "BROWSER_EXECUTABLE_PATH"];

/** The allowlisted variables of ours that are set, plus `add` (never NODE_TEST_CONTEXT). */
function childEnv(add = {}) {
  const env = {};
  for (const k of CHILD_ENV) if (process.env[k] !== undefined) env[k] = process.env[k];
  Object.assign(env, add);
  delete env.NODE_TEST_CONTEXT;
  return env;
}

class Usage extends Error {}

/** True when p is root or inside it (both absolute). */
const inside = (root, p) => {
  const rel = relative(root, p);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
};

/** The real path of p, or of its nearest existing ancestor with the rest appended (p need not exist). */
function realPathOf(p) {
  let cur = resolve(p);
  const rest = [];
  while (!existsSync(cur)) {
    const up = dirname(cur);
    if (up === cur) break;
    rest.unshift(basename(cur));
    cur = up;
  }
  return join(realpathSync(cur), ...rest);
}

const isFolder = (p) => {
  try { return statSync(p).isDirectory(); } catch (e) { if (e.code === "ENOENT" || e.code === "ENOTDIR") return false; throw e; }
};

/** The last n non-empty lines of text. */
const lastLines = (text, n) => text.split("\n").map((l) => l.trimEnd()).filter(Boolean).slice(-n).join("\n");
const firstLine = (text) => String(text).split("\n")[0];

// ── Arguments and the target ──────────────────────────────────────────────────

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i];
    if (!["--arm", "--target", "--app", "--out"].includes(flag)) throw new Usage(`unknown argument ${flag}\n${USAGE}`);
    const key = flag.slice(2);
    if (key in opts) throw new Usage(`${flag} given twice\n${USAGE}`);
    if (argv[i + 1] === undefined || argv[i + 1] === "") throw new Usage(`${flag} needs a value\n${USAGE}`);
    opts[key] = argv[i + 1];
  }
  for (const k of ["arm", "target", "app", "out"]) if (!(k in opts)) throw new Usage(`--${k} is missing\n${USAGE}`);
  if (opts.arm !== "plain" && opts.arm !== "seeded") throw new Usage(`--arm must be plain or seeded, not ${opts.arm}\n${USAGE}`);
  const app = resolve(opts.app);
  if (!isFolder(app)) throw new Usage(`--app ${opts.app} is not a folder`);
  const out = resolve(opts.out);
  const realApp = realpathSync(app);
  const realOut = realPathOf(out);
  if (inside(realApp, realOut)) throw new Usage(`--out ${opts.out} is inside the app, and the judge never writes the app`);
  if (inside(realOut, realApp)) throw new Usage(`--out ${opts.out} holds the app; give a folder beside it`);
  return { arm: opts.arm, app, out, target: readTarget(opts.target) };
}

/** Folders under targets/ holding a target.json and a workflows/ folder (spec.md § Interfaces). */
function wiredTargets() {
  return readdirSync(TARGETS, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(TARGETS, d.name, "target.json")) && existsSync(join(TARGETS, d.name, "workflows")))
    .map((d) => d.name).sort();
}

/** The target as trial/accept-ui.mjs's readTarget() reads it, plus its acceptance file. Throws Usage when unfit. */
export function readTarget(name) {
  const known = wiredTargets();
  if (!known.includes(name)) throw new Usage(`unknown target ${name}; known: ${known.join(", ")}`);
  const file = join(TARGETS, name, "target.json");
  let t;
  try {
    t = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    throw new Usage(`${file} is not valid JSON: ${e.message}`);
  }
  if (typeof t?.acceptance !== "string" || t.acceptance === "") throw new Usage(`${file}: "acceptance" must be a repo-relative path`);
  const acceptance = join(REPO, t.acceptance);
  if (!existsSync(acceptance)) throw new Usage(`${file}: "acceptance" names ${t.acceptance}, which does not exist`);
  const wfDir = join(TARGETS, name, "workflows");
  const workflows = readdirSync(wfDir).filter((f) => f.endsWith(".json")).sort().map((f) => join(wfDir, f));
  if (!workflows.length) throw new Usage(`${wfDir} holds no workflow`);
  let spec = join(TARGETS, name, "spec.json");
  if (!existsSync(spec)) {
    if (typeof t?.spec !== "string" || t.spec === "") throw new Usage(`${file}: "spec" must be a repo-relative path`);
    spec = join(REPO, t.spec);
    if (!existsSync(spec)) throw new Usage(`${file}: "spec" names ${t.spec}, which does not exist`);
  }
  const backend = t.backend ?? "typescript";
  if (backend !== "typescript" && backend !== "python") throw new Usage(`${file}: "backend" must be "typescript" or "python"`);
  let kit = "panel-frame-ui";
  try {
    kit = JSON.parse(readFileSync(spec, "utf8"))?.ui?.kit ?? kit;
  } catch {
    // An unreadable spec is the reference renderer's to report.
  }
  if (!Object.hasOwn(KIT_PACKAGE, kit)) throw new Usage(`${spec}: ui.kit ${JSON.stringify(kit)} is not one of ${Object.keys(KIT_PACKAGE).join(", ")}`);
  return { name, acceptance, workflows, spec, backend, kit, deps: depsOf(backend, kit) };
}

/** The packages an app of this backend and kit must name: package.json's, then (Python) the server's. */
export function depsOf(backend = "typescript", kit = "panel-frame-ui") {
  const ui = KIT_PACKAGE[kit] ?? KIT_PACKAGE["panel-frame-ui"];
  return backend === "python" ? ["react", ui, ...PY_DEPS] : [...DEPS.filter((d) => d !== "panel-frame-ui"), ui];
}

// ── Children and signals ──────────────────────────────────────────────────────

/** Running children: { proc, forward, closed }. Each runs in its own process group. */
const children = new Set();
let stopping = false;

const killGroup = (proc, sig = "SIGKILL") => {
  try { process.kill(-proc.pid, sig); } catch (e) { if (e.code !== "ESRCH") throw e; }
};

/** The pids of every live descendant of pid, read from /proc (none where there is no /proc). */
function descendants(pid) {
  let names;
  try { names = readdirSync("/proc"); } catch (e) { if (e.code === "ENOENT") return []; throw e; }
  const kids = new Map();
  for (const n of names) {
    if (!/^\d+$/.test(n)) continue;
    let stat;
    // A pid whose stat cannot be read is skipped, whatever the error: it ended between readdir and read (ENOENT,
    // ESRCH), or /proc hides it (EACCES under hidepid). This runs inside timeout callbacks, where a throw would crash.
    try { stat = readFileSync(`/proc/${n}/stat`, "utf8"); } catch { continue; }
    const ppid = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
    if (!kids.has(ppid)) kids.set(ppid, []);
    kids.get(ppid).push(Number(n));
  }
  const found = [];
  for (let todo = [pid]; todo.length;) {
    const next = kids.get(todo.pop()) ?? [];
    found.push(...next);
    todo.push(...next);
  }
  return found;
}

/**
 * Kills a child's process group and every descendant's group: the acceptance harness starts the app detached, in a
 * group of its own, and an app that never answers otherwise outlives the killed test run.
 */
function killTree(proc) {
  const ds = descendants(proc.pid);
  killGroup(proc);
  for (const pid of ds) {
    for (const target of [-pid, pid]) {
      try { process.kill(target, "SIGKILL"); } catch (e) { if (e.code !== "ESRCH") throw e; }
    }
  }
}

/** Stops a child: a forwarded one gets SIGINT (so it can clean up) and its group SIGKILL after a grace period. */
function stopChild(c) {
  if (!c.forward) { killTree(c.proc); return; }
  try { c.proc.kill("SIGINT"); } catch (e) { if (e.code !== "ESRCH") throw e; }
  const timer = setTimeout(() => killGroup(c.proc), FORWARD_GRACE_MS);
  timer.unref();
  c.closed.then(() => { clearTimeout(timer); killGroup(c.proc); });
}

/** True when this file is the process's entry point, not imported (the driver imports DEPS and notJudged). */
const MAIN = Boolean(process.argv[1]) && realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url));

if (MAIN) for (const [sig, code] of [["SIGINT", 130], ["SIGTERM", 143]]) {
  process.on(sig, () => {
    if (stopping) return;
    stopping = true;
    console.error(`\n${sig}: stopping`);
    const waits = [];
    for (const c of [...children]) {
      stopChild(c);
      if (c.forward) waits.push(c.closed);
    }
    Promise.all(waits).then(() => process.exit(code));
  });
}

/**
 * Starts cmd in its own process group under timeoutMs, with the allowlisted environment plus `add` (childEnv); returns
 * { child, done }, done resolving with { code, signal, timedOut, output } (output: the last KEEP characters; logFile
 * gets all of it). A command that cannot start resolves with code null and why; after a signal nothing starts.
 */
function start(cmd, args, { cwd = REPO, add = {}, timeoutMs, logFile, forward = false }) {
  let child = null;
  const done = new Promise((done) => {
    if (stopping) { done({ code: null, signal: null, timedOut: false, output: "", error: "stopped by a signal" }); return; }
    mkdirSync(dirname(logFile), { recursive: true });
    const log = createWriteStream(logFile);
    let output = "";
    const take = (d) => {
      log.write(d);
      output += d;
      if (output.length > 2 * KEEP) output = output.slice(-KEEP);
    };
    const proc = spawn(cmd, args, { cwd, env: childEnv(add), stdio: ["ignore", "pipe", "pipe"], detached: true });
    let close;
    const c = { proc, forward, closed: new Promise((r) => { close = r; }) };
    child = c;
    children.add(c);
    proc.stdout.on("data", take);
    proc.stderr.on("data", take);
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; stopChild(c); }, timeoutMs);
    const finish = (r) => {
      clearTimeout(timer);
      children.delete(c);
      close();
      log.end();
      done({ ...r, timedOut, output: output.slice(-KEEP) });
    };
    proc.on("error", (e) => finish({ code: null, signal: null, error: `${cmd}: ${e.message}` }));
    proc.on("close", (code, signal) => finish({ code, signal }));
  });
  return { child, done };
}

const run = (cmd, args, opts) => start(cmd, args, opts).done;

/** "exit 1", "killed by SIGTERM", "timed out after 10 minutes" or why it could not start. */
const how = (r, ms) => (r.timedOut ? `timed out after ${ms / MIN} minutes` : r.error ?? (r.code === null ? `killed by ${r.signal}` : `exit ${r.code}`));

const freePort = () => new Promise((res, rej) => {
  const s = net.createServer();
  s.on("error", rej);
  s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); });
});

/** `npm start` in appDir on a free port; resolves with { base, stop } once it answers HTTP, else throws why not. */
async function startApp(appDir, logFile) {
  const port = await freePort();
  // The app runs until stopped; the limit only guards against a judge that never gets to stop it.
  const { child, done } = start("npm", ["start", "--silent"], { cwd: appDir, add: { PORT: String(port) }, timeoutMs: 24 * 60 * MIN, logFile });
  let exited = false;
  done.then(() => { exited = true; });
  const stopApp = () => { if (child) killTree(child.proc); };
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + APP_START_MS;
  for (;;) {
    if (stopping) { stopApp(); throw new Error("stopped"); }
    if (exited) throw new Error(`the app exited before answering; see ${logFile}`);
    try {
      await fetch(`${base}/`, { redirect: "manual", signal: AbortSignal.timeout(5000) });
      break;
    } catch (e) {
      if (Date.now() > deadline) {
        stopApp();
        throw new Error(`the app did not answer within ${APP_START_MS / 1000}s (${e.message}); see ${logFile}`);
      }
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  return { base, stop: stopApp };
}

// ── The reference site ────────────────────────────────────────────────────────

/** Writes <out>/reference/stepper-site/ and ui-pages.json from the target's reference spec; returns the page count. */
function renderReference(target, refDir) {
  const require = createRequire(import.meta.url);
  const { buildApiModel } = require(join(REPO, "dist", "http", "generate.js"));
  const { renderWeb } = require(join(REPO, "dist", "web", "render.js"));
  const spec = JSON.parse(readFileSync(target.spec, "utf8"));
  const files = renderWeb(buildApiModel(spec), target.name);
  let pages = null;
  for (const [rel, text] of files) {
    if (rel !== "ui-pages.json" && !rel.startsWith("stepper-site/")) continue;
    const dest = join(refDir, rel);
    if (!inside(refDir, dest)) throw new Error(`renderWeb returned ${rel}, outside the reference folder`);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, text);
    if (rel === "ui-pages.json") pages = JSON.parse(text).pages;
  }
  if (!Array.isArray(pages)) throw new Error("renderWeb returned no ui-pages.json with a pages list");
  for (const part of [join("poms", target.name), join("stepper", "sites", target.name)]) {
    if (!isFolder(join(refDir, "stepper-site", part))) throw new Error(`renderWeb returned no stepper-site/${part}/`);
  }
  return pages;
}

// ── The checks ────────────────────────────────────────────────────────────────

/** `npm run <name>` (`npm test` for test) as { ok, reason }; a missing script is "no <name> script". */
async function script(name, app, scripts, logs) {
  if (typeof scripts[name] !== "string" || scripts[name] === "") return { ok: false, reason: `no ${name} script` };
  const args = name === "test" ? ["test"] : ["run", name];
  const timeoutMs = name === "build" ? BUILD_MS : FITS_MS;
  const r = await run("npm", args, { cwd: app, timeoutMs, logFile: join(logs, `${name}.log`) });
  if (r.code === 0 && !r.timedOut) return { ok: true, reason: "" };
  const tail = lastLines(r.output, 15);
  return { ok: false, reason: `${how(r, timeoutMs)}${tail ? `\n${tail}` : ""}` };
}

/** "<name> (<first line of its error>)" for the first top-level `not ok` of a TAP stream, or null. */
function firstFailure(tap) {
  const lines = tap.split("\n");
  const at = lines.findIndex((l) => /^not ok \d+ - /.test(l));
  if (at < 0) return null;
  const name = lines[at].replace(/^not ok \d+ - /, "").trimEnd();
  for (let i = at + 1; i < lines.length && !/^\s*\.\.\.$/.test(lines[i]) && !/^(not )?ok \d+/.test(lines[i]); i++) {
    const m = /^\s+error: (.*)$/.exec(lines[i]);
    if (!m) continue;
    const value = /^[|>][-+]?$/.test(m[1].trim()) ? (lines[i + 1] ?? "").trim() : m[1].trim().replace(/^'(.*)'$/, "$1");
    return value ? `${name} (${value})` : name;
  }
  return name;
}

/** The acceptance file over HTTP, pass and fail from its TAP summary (cancelled tests count as failed). */
async function acceptance(target, app, logs) {
  const r = await run(process.execPath, ["--test", "--test-reporter=tap", target.acceptance],
    { add: { APP_DIR: app }, timeoutMs: ACCEPT_MS, logFile: join(logs, "acceptance.log") });
  const count = (k) => {
    const m = new RegExp(`^# ${k} (\\d+)$`, "m").exec(r.output);
    return m ? Number(m[1]) : null;
  };
  let pass = count("pass");
  let fail = count("fail");
  const summary = pass !== null && fail !== null;
  if (summary) fail += count("cancelled") ?? 0;
  else {
    // No summary (killed on its timeout, a crash): the top-level results it printed before that.
    pass = (r.output.match(/^ok \d+ /gm) ?? []).length;
    fail = (r.output.match(/^not ok \d+ /gm) ?? []).length;
    if (pass + fail === 0) {
      return { ok: false, ran: true, pass: 0, fail: 0,
        reason: `the acceptance file printed no TAP result (${how(r, ACCEPT_MS)}); see ${join(logs, "acceptance.log")}` };
    }
  }
  const ok = summary && !r.timedOut && fail === 0 && pass > 0 && r.code === 0;
  let reason = "";
  if (!ok) {
    const first = firstFailure(r.output);
    if (fail) reason = `${fail} of ${pass + fail} failed${first ? `; first: ${first}` : ""}`;
    else if (pass === 0) reason = "the acceptance file ran no test";
    else if (summary) reason = `the acceptance file ended badly (${how(r, ACCEPT_MS)})`;
    else reason = `${pass} passed`;
    if (!summary) reason = `no TAP summary (${how(r, ACCEPT_MS)}); ${reason}`;
  }
  return { ok, ran: true, pass, fail, reason };
}

const workflowName = (p) => basename(p).replace(/\.json$/, "");

/** The workflows through PHASE4_STEPPER_MJS with the reference site; infra when it refused or gave no totals. */
async function workflows(target, app, siteDir, logs) {
  const names = target.workflows.map(workflowName);
  const logFile = join(logs, "stepper.log");
  const passOn = Object.fromEntries(STEPPER_ENV.filter((k) => process.env[k] !== undefined).map((k) => [k, process.env[k]]));
  const r = await run(process.execPath, [STEPPER_MJS, "run", "--site", siteDir, app, ...target.workflows],
    { add: passOn, timeoutMs: WORKFLOWS_MS, logFile, forward: true });
  const totals = /^(\d+) passed, (\d+) failed$/m.exec(r.output);
  if (r.code === 2 || !totals || r.timedOut || stopping) {
    // A refusal (exit 2) is its message, whose first line says what is wrong (the multi-line "refusing to install"
    // lists paths under it); anything else is cut off, and its last line is the latest news.
    const said = r.code === 2 ? r.output.split("\n").map((l) => l.trimEnd()).find(Boolean) ?? "" : lastLines(r.output, 1);
    const reason = r.code === 2
      ? `trial/stepper.mjs could not run the workflows (exit 2): ${said}`
      : `trial/stepper.mjs ended without its "<P> passed, <F> failed" line (${how(r, WORKFLOWS_MS)})${said ? `: ${firstLine(said)}` : ""}`;
    return { infra: true, check: { ok: false, ran: false, passed: 0, failed: names.length,
      results: names.map((w) => ({ workflow: w, passed: false, reason })), reason } };
  }
  const verdicts = new Map();
  for (const line of r.output.split("\n")) {
    const m = /^(\S+): (passed|failed \((.*)\))$/.exec(line.trimEnd());
    if (m && names.includes(m[1])) verdicts.set(m[1], m[2] === "passed" ? "" : m[3]);
  }
  const results = names.map((w) => {
    const why = verdicts.has(w) ? verdicts.get(w) : `trial/stepper.mjs printed no verdict for it; see ${logFile}`;
    return { workflow: w, passed: why === "", reason: why };
  });
  const passed = results.filter((x) => x.passed).length;
  const bad = results.find((x) => !x.passed);
  return { infra: false, check: { ok: !bad, ran: true, passed, failed: names.length - passed, results,
    reason: bad ? `${bad.workflow}: ${bad.reason}` : "" } };
}

/** A fresh `npm start` and trial/screenshots.py over <out>/reference/ui-pages.json, counted against its pages. */
async function screenshots(app, refDir, shotsDir, pages, logs, roles = "") {
  const want = pages.flatMap((p) => ["light", "dark"].map((th) => `${p.resource}-${p.page}-${th}.png`));
  let problem = "";
  try {
    const server = await startApp(app, join(logs, "screenshots.app.log"));
    try {
      const py = await run(PYTHON, [SCREENSHOTS_PY, refDir, server.base, shotsDir], {
        add: { BROWSER_EXECUTABLE_PATH: BROWSER, PYTHONDONTWRITEBYTECODE: "1", SCREENSHOT_ROLES: roles },
        timeoutMs: SHOTS_MS, logFile: join(logs, "screenshots.log"),
      });
      if (py.code !== 0 || py.timedOut) {
        const said = lastLines(py.output.split("\n").filter((l) => !l.trimEnd().endsWith(".png")).join("\n"), 1);
        problem = `trial/screenshots.py ${how(py, SHOTS_MS)}${said ? `: ${firstLine(said)}` : ""}`;
      }
    } finally {
      server.stop();
    }
  } catch (e) {
    problem = e.message;
  }
  const files = want.filter((f) => existsSync(join(shotsDir, f))).map((f) => join(shotsDir, f));
  const expected = want.length;
  const ok = expected > 0 && files.length === expected;
  let reason = "";
  if (!ok) {
    reason = expected === 0 ? "the reference ui-pages.json lists no page"
      : problem || `${expected - files.length} of ${expected} screenshots missing`;
  }
  return { ok, ran: true, taken: files.length, expected, files, reason };
}

/** A Python distribution name as pip compares them: lower case, runs of -_. as one -. */
const pyName = (n) => n.toLowerCase().replace(/[-_.]+/g, "-");

/** The distributions requirements.txt and pyproject.toml name (any line or quoted entry that starts with a name). */
function pythonNames(app) {
  const names = new Set();
  for (const f of ["requirements.txt", "pyproject.toml"]) {
    let text;
    try { text = readFileSync(join(app, f), "utf8"); } catch { continue; }
    const found = f === "requirements.txt"
      ? text.split("\n").map((l) => /^\s*([A-Za-z0-9][A-Za-z0-9._-]*)/.exec(l.replace(/#.*/, ""))?.[1])
      : [...text.matchAll(/["']([A-Za-z0-9][A-Za-z0-9._-]*)\s*(?:\[[^\]]*\])?\s*(?:[<>=!~;].*?)?["']/g)].map((m) => m[1]);
    for (const n of found) if (n) names.add(pyName(n));
  }
  return names;
}

/**
 * The target's dependencies not named: npm packages in package.json's dependencies or devDependencies, and for a
 * Python target the server's in requirements.txt or pyproject.toml.
 */
function missingDeps(pkg, target, app) {
  const named = new Set();
  for (const k of ["dependencies", "devDependencies"]) {
    if (pkg[k] && typeof pkg[k] === "object" && !Array.isArray(pkg[k])) for (const d of Object.keys(pkg[k])) named.add(d);
  }
  const py = target.backend === "python" ? pythonNames(app) : new Set();
  return (target.deps ?? DEPS).filter((d) => (PY_DEPS.includes(d) ? !py.has(pyName(d)) : !named.has(d)));
}

/** The app's own interpreter, <app>/.venv/bin/python. */
const venvPython = (app) => join(app, ".venv", "bin", "python");

/**
 * A Python app's .venv, made when it is missing (HOUSE-STACK-PYTHON.md): `<CODEGEN_PYTHON or python3.13> -m venv .venv`,
 * then `pip install -r requirements.txt` (or `pip install .` with only a pyproject.toml). The checks that need it say so
 * when it could not be made.
 */
async function pythonInstall(app, logs) {
  if (existsSync(venvPython(app))) return;
  const log = join(logs, "venv.log");
  const venv = await run(APP_PYTHON, ["-m", "venv", ".venv"], { cwd: app, timeoutMs: INSTALL_MS, logFile: log });
  if (venv.code !== 0 || venv.timedOut) { console.log(`python venv: ${how(venv, INSTALL_MS)}; see ${log}`); return; }
  const args = existsSync(join(app, "requirements.txt")) ? ["-r", "requirements.txt"] : existsSync(join(app, "pyproject.toml")) ? ["."] : null;
  if (!args) { console.log("pip install: no requirements.txt or pyproject.toml"); return; }
  const pipLog = join(logs, "pip.log");
  const r = await run(venvPython(app), ["-m", "pip", "install", "--no-input", "-q", ...args], { cwd: app, timeoutMs: INSTALL_MS, logFile: pipLog });
  console.log(r.code === 0 && !r.timedOut ? "pip install: ok" : `pip install: ${how(r, INSTALL_MS)}; see ${pipLog}`);
}

/** A command as { ok, reason }, like script(): its exit status, and the tail of its output when it failed. */
async function check(name, cmd, args, app, logs) {
  const r = await run(cmd, args, { cwd: app, timeoutMs: FITS_MS, logFile: join(logs, `${name}.log`) });
  if (r.code === 0 && !r.timedOut) return { ok: true, reason: "" };
  const tail = lastLines(r.output, 15);
  return { ok: false, reason: `${how(r, FITS_MS)}${tail ? `\n${tail}` : ""}` };
}

/**
 * A Python app's typecheck and tests (HOUSE-STACK-PYTHON.md): `.venv/bin/python -m mypy`, then the UI's
 * `npx tsc -p tsconfig.web.json` when that file is there; `.venv/bin/python -m pytest -q`.
 */
async function pythonFits(app, logs) {
  if (!existsSync(venvPython(app))) {
    const step = { ok: false, reason: "no .venv/bin/python (the venv could not be made; see venv.log and pip.log)" };
    return { typecheck: step, test: { ...step } };
  }
  let typecheck = await check("typecheck", venvPython(app), ["-m", "mypy"], app, logs);
  if (typecheck.ok && existsSync(join(app, "tsconfig.web.json"))) {
    typecheck = await check("typecheck-web", "npx", ["--no-install", "tsc", "-p", "tsconfig.web.json"], app, logs);
  }
  const test = await check("test", venvPython(app), ["-m", "pytest", "-q"], app, logs);
  return { typecheck, test };
}

/** Every check failed, not attempted, for the same reason (no package.json, an unreadable one, no reference). */
export function notJudged(target, expected, reason) {
  const step = { ok: false, reason };
  return {
    acceptance: { ok: false, ran: false, pass: 0, fail: 0, reason },
    workflows: { ok: false, ran: false, passed: 0, failed: target.workflows.length,
      results: target.workflows.map((w) => ({ workflow: workflowName(w), passed: false, reason })), reason },
    fits: { ok: false, ran: false, missingDeps: [...(target.deps ?? DEPS)], typecheck: step, test: { ...step }, build: { ...step }, reason },
    screenshots: { ok: false, ran: false, taken: 0, expected, files: [], reason },
  };
}

// ── main ──────────────────────────────────────────────────────────────────────

async function judge({ arm, target, app, out }) {
  const started = Date.now();
  const refDir = join(out, "reference");
  const shotsDir = join(out, "screenshots");
  const logs = join(out, "logs");
  for (const d of [refDir, shotsDir, logs, join(out, "judge.json")]) rmSync(d, { recursive: true, force: true });
  mkdirSync(logs, { recursive: true });

  let infra = false;
  let checks;
  let pages = null;
  try {
    pages = renderReference(target, refDir);
  } catch (e) {
    infra = true;
    checks = notJudged(target, 0, `could not render the reference site from ${relative(REPO, target.spec)}: ${firstLine(e.message)}`);
  }
  if (pages) {
    const expected = 2 * pages.length;
    let pkg = null;
    const pkgFile = join(app, "package.json");
    if (!existsSync(pkgFile)) checks = notJudged(target, expected, "no package.json");
    else {
      try {
        pkg = JSON.parse(readFileSync(pkgFile, "utf8"));
        if (!pkg || typeof pkg !== "object" || Array.isArray(pkg)) throw new Error("not an object");
      } catch (e) {
        pkg = null;
        checks = notJudged(target, expected, `package.json is not a JSON object (${firstLine(e.message)})`);
      }
    }
    if (pkg) {
      const scripts = pkg.scripts && typeof pkg.scripts === "object" ? pkg.scripts : {};
      if (!existsSync(join(app, "node_modules"))) {
        const r = await run("npm", ["install", "--no-audit", "--no-fund"], { cwd: app, timeoutMs: INSTALL_MS, logFile: join(logs, "install.log") });
        console.log(r.code === 0 && !r.timedOut ? "npm install: ok" : `npm install: ${how(r, INSTALL_MS)}; see ${join(logs, "install.log")}`);
      }
      if (target.backend === "python") await pythonInstall(app, logs);
      const build = await script("build", app, scripts, logs);
      console.log(`build: ${build.ok ? "ok" : firstLine(build.reason)}`);
      const acc = await acceptance(target, app, logs);
      console.log(`acceptance: ${acc.pass}/${acc.pass + acc.fail}${acc.reason ? ` (${acc.reason})` : ""}`);
      const wf = await workflows(target, app, join(refDir, "stepper-site"), logs);
      infra = wf.infra;
      console.log(`workflows: ${wf.check.passed}/${target.workflows.length}${wf.check.reason ? ` (${wf.check.reason})` : ""}`);
      const shots = await screenshots(app, refDir, shotsDir, pages, logs, shotRoles(target.spec));
      console.log(`screenshots: ${shots.taken}/${shots.expected}${shots.reason ? ` (${shots.reason})` : ""}`);
      const missing = missingDeps(pkg, target, app);
      const { typecheck, test } = target.backend === "python"
        ? await pythonFits(app, logs)
        : { typecheck: await script("typecheck", app, scripts, logs), test: await script("test", app, scripts, logs) };
      const sub = [["build", build], ["typecheck", typecheck], ["test", test]];
      const badSub = sub.find(([, s]) => !s.ok);
      let fitsReason = "";
      if (!build.ok) fitsReason = `build: ${firstLine(build.reason)}`;
      else if (missing.length) fitsReason = `missing dependencies: ${missing.join(", ")}`;
      else if (badSub) fitsReason = `${badSub[0]}: ${firstLine(badSub[1].reason)}`;
      checks = {
        acceptance: acc,
        workflows: wf.check,
        fits: { ok: fitsReason === "", ran: true, missingDeps: missing, typecheck, test, build, reason: fitsReason },
        screenshots: shots,
      };
    }
  }
  if (stopping) return null;

  const order = ["acceptance", "workflows", "fits", "screenshots"];
  const failing = order.find((k) => !checks[k].ok);
  const result = {
    arm, target: target.name, app, infra, judgeSeconds: Math.round((Date.now() - started) / 1000),
    reason: failing ? checks[failing].reason : "all checks passed",
    ...checks,
  };
  mkdirSync(out, { recursive: true });
  const tmp = join(out, `.judge.json.${process.pid}`);
  writeFileSync(tmp, JSON.stringify(result, null, 2) + "\n");
  renameSync(tmp, join(out, "judge.json"));
  const { acceptance: a, workflows: w, fits: f, screenshots: s } = result;
  console.log(`judge ${arm} ${target.name}: acceptance ${a.pass}/${a.pass + a.fail}, workflows ${w.passed}/${target.workflows.length}, `
    + `fits ${f.ok ? "yes" : "no"}, screenshots ${s.taken}/${s.expected}`);
  return infra ? 1 : 0;
}

// A promise chain, not a top-level await: the driver imports this module, and require() refuses a module that has one.
if (MAIN) {
  Promise.resolve()
    .then(() => judge(parseArgs(process.argv.slice(2))))
    .then(
      (code) => { if (code !== null) process.exitCode = code; },
      (e) => {
        console.error(e instanceof Usage ? e.message : `error: ${e.stack ?? e.message}`);
        process.exitCode = e instanceof Usage ? 2 : 1;
      },
    )
    .finally(() => { if (!stopping) for (const c of [...children]) killTree(c.proc); });
}
