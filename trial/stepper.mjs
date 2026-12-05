// Installs stepper parts (a generated app's stepper-site/) into a stepper checkout, runs workflows or the
// stepper's unit suite there, and removes exactly what it installed; validates workflows and reads the stepper's book
// with a site installed in a throw-away copy. The http domain the workflows use ships with the stepper itself
// (stepper/domains/http/, playwright-stepper-framework main since 491814f). validate, book and run need
// `npm run build` first: they use the compiled dist/web/stepper-tools.js (and validate/book --spec the renderer).
//
// usage: node trial/stepper.mjs install <src>...
//        node trial/stepper.mjs remove
//        node trial/stepper.mjs check <src>...
//        node trial/stepper.mjs run [--sandbox] [--site <dir>] <appDir> <workflow.json>...
//        node trial/stepper.mjs validate (--site <dir> | --spec <spec.json> --name <name>) <workflow.json>...
//        node trial/stepper.mjs book     (--site <dir> | --spec <spec.json> --name <name>) <chapter>...
//
// env:   STEPPER_DIR              the stepper checkout (default /home/claude/playwright-stepper-framework)
//        STEPPER_PYTHON           its Python (default /home/claude/.stepper-venv/bin/python)
//        BROWSER_EXECUTABLE_PATH  the browser for web steps (default /opt/pw-browsers/chromium)
//
// install copies every file under <src>/poms/ and <src>/stepper/ into the target, refusing before it copies
// anything when a target file already exists. Every file and folder it creates is recorded in
// out/stepper-installed.json as it goes, and remove deletes exactly those, never a path it did not create and
// never outside the target. check and run remove what they installed when they finish, fail, or get SIGINT
// or SIGTERM. --sandbox (always on for check) works in out/stepper-sandbox/, a copy of STEPPER_DIR without
// .git, so the real checkout is never written.
// The checkout lock (acquireStepperLock in the compiled dist/web/stepper-tools.js, so every subcommand needs
// `npm run build` first): run holds it from before its install (or sandbox copy) until what it installed is removed,
// install and remove for their own work, check while it copies the sandbox; validate and book while they copy the
// checkout. A process that holds it makes the others wait, and one that gave up waiting exits 2. An explicit install
// does not keep it until the matching remove: a validate or book copy taken between the two sees the installed site,
// so use run (as the judge does) whenever another process may copy the checkout meanwhile.
// run installs <appDir>/stepper-site/ (when present), or with --site <dir> the site in <dir> instead (a folder holding
// poms/<name>/ and stepper/sites/<name>/, such as the judge's reference site); <name> gives <NAME>_BASE_URL. A <dir>
// that is not a folder is a usage error.
// run refuses when STEPPER_DIR has no stepper/domains/http/register.py (a checkout older than main 491814f),
// and when stepper/sites/shared/artifacts/ already exists in the target: workflows outside a sites/<x>/
// folder write their screenshots there, and the run moves that folder to out/stepper-run/artifacts/shared/.
// The stepper's own reports (stepper/reports/: a folder per run, allure-results/, summary/) are put back as they
// were: what the run added moves to out/stepper-run/reports/, and a summary file it rewrote gets its old bytes.
//
// check: the unit suite before and after installing; "stepper check: ok" when the installed tests ran and
// passed and no test fails after that did not fail before. Exit 0 ok, 1 not. Unused: on main 491814f or later every
// install fails the stepper's own stepper/tests/unit/test_layout_pinned.py, which pins the set of components, so
// check reports failures for any site. It is left as it was.
// run:   installs, then validates every workflow there with the stepper's `validate --json` before starting any app.
// Any invalid: exit 2, first line "refusing to run: <stem> does not validate on <STEPPER_DIR>: <path> <code>: <message>",
// nothing started, the install removed. Then per workflow a fresh `npm start` of <appDir> on a free port,
// `stepper/main.py run <workflow> --heal 0`, and a judgement of its CI summary: every step passed, none failed, healed
// or skipped. Prints "<workflow>: passed" or "<workflow>: failed (<why>)" each and "<P> passed, <F> failed" last; exit
// 1 when any failed. <why> names the first step that did not pass: `<k> failed of <n> steps; first: step <i> of <n>
// "<description>" <action> <status> (<error>); log <file>`, <n> the workflow file's step count. Exit 2 on a usage or
// input error.
// validate: per workflow, in the order given, "<stem>: valid" and each warning as "  warning <path> <code>: <message>",
// or "<stem>: invalid" and each error as "  <path> <code>: <message>[; fix: <fix>][; see <see>]" (then its warnings);
// last "<V> valid, <I> invalid". Exit 0 when none is invalid, 1 otherwise.
// book:  each chapter in turn, separated by a blank line.
// validate and book work in their own mkdtemp copy of STEPPER_DIR (without .git, __pycache__, stepper/reports), with
// the site copied in: --site <dir> (a folder holding poms/ and stepper/), or --spec/--name, the site rendered from that
// spec with the compiled buildApiModel and renderWeb as the judge renders its reference. They never write STEPPER_DIR,
// out/stepper-sandbox/ or the install manifest. Exit 2 on a usage error, an unknown chapter (the stepper's suggestion
// passed on), a STEPPER_DIR without stepper/domains/http/register.py, or a stepper that could not run or gave no JSON
// (the message names the command and its last output lines).
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import {
  constants, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync,
  mkdtempSync, rmdirSync, rmSync, statSync, unlinkSync, writeFileSync,
} from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { loginEnv, stopFakeOidc } from "./app-env.mjs";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(repo, "out");
const MANIFEST = join(outDir, "stepper-installed.json");
const SANDBOX = join(outDir, "stepper-sandbox");
const STEPPER_DIR = resolve(process.env.STEPPER_DIR || "/home/claude/playwright-stepper-framework");
const PYTHON = process.env.STEPPER_PYTHON || "/home/claude/.stepper-venv/bin/python";
const BROWSER = process.env.BROWSER_EXECUTABLE_PATH || "/opt/pw-browsers/chromium";
const PARTS = ["poms", "stepper"];
const HTTP_DOMAIN = join("stepper", "domains", "http", "register.py");
const APP_START_MS = 60_000;
const WORKFLOW_MS = 15 * 60_000;
const SUITE_MS = 20 * 60_000;

class UsageError extends Error {}

/** A compiled module of this repo (dist/), loaded on first use. */
function compiled(rel) {
  const file = join(repo, "dist", rel);
  if (!existsSync(file)) throw new UsageError(`${relative(process.cwd(), file)} is missing; run npm run build first`);
  return createRequire(import.meta.url)(file);
}

// ── Children and signals ──────────────────────────────────────────────────────

/** Process groups still running (apps, Python runs): killed on exit and on SIGINT/SIGTERM. */
const children = new Set();
const killGroup = (proc) => {
  try { process.kill(-proc.pid, "SIGKILL"); } catch (e) { if (e.code !== "ESRCH") throw e; }
  children.delete(proc);
};

/** What a signal must undo: set while something is installed. */
let cleanup = null;

for (const [sig, code] of [["SIGINT", 130], ["SIGTERM", 143]]) {
  process.on(sig, () => {
    console.error(`\n${sig}: stopping and removing what was installed`);
    for (const proc of [...children]) killGroup(proc);
    try {
      if (cleanup) cleanup();
    } catch (e) {
      console.error(`could not remove everything: ${e.message}; run node trial/stepper.mjs remove`);
    }
    process.exit(code);
  });
}

/** Runs a command in its own process group; resolves with { code, timedOut }. Output goes to logFile. */
function runLogged(cmd, args, { cwd, env, logFile, timeoutMs }) {
  return new Promise((done, fail) => {
    let log = "";
    const proc = spawn(cmd, args, { cwd, env, stdio: ["ignore", "pipe", "pipe"], detached: true });
    children.add(proc);
    proc.stdout.on("data", (d) => { log += d; });
    proc.stderr.on("data", (d) => { log += d; });
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; killGroup(proc); }, timeoutMs);
    proc.on("error", (e) => { clearTimeout(timer); children.delete(proc); fail(new Error(`${cmd}: ${e.message}`)); });
    proc.on("close", (code) => {
      clearTimeout(timer);
      children.delete(proc);
      mkdirSync(dirname(logFile), { recursive: true });
      writeFileSync(logFile, log);
      done({ code, timedOut, log });
    });
  });
}

// The browser runs in UTC and en-US: the UI shows a date and time in the person's zone and an amount in their
// locale, and a flow states what it expects to read (generated flows say `2031-04-10 09:30 UTC` and `€25.00`).
const pythonEnv = (extra = {}) => {
  const env = { ...process.env, PYTHONDONTWRITEBYTECODE: "1", BROWSER_EXECUTABLE_PATH: BROWSER, TZ: "UTC", LANG: "en_US.UTF-8", LANGUAGE: "en_US", ...extra };
  // Under an outer `node --test`, keep that runner's context out of the children.
  delete env.NODE_TEST_CONTEXT;
  return env;
};

// ── Paths ─────────────────────────────────────────────────────────────────────

/** True when `p` is `root` or inside it (both absolute). */
const inside = (root, p) => {
  const rel = relative(root, p);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
};

/** True when `p` is a folder (not a symlink to one). */
const isDir = (p) => {
  try { return lstatSync(p).isDirectory(); } catch (e) { if (e.code === "ENOENT" || e.code === "ENOTDIR") return false; throw e; }
};

/** True when anything is at `p`, a dangling symlink included. */
const lexists = (p) => {
  try { lstatSync(p); return true; } catch (e) { if (e.code === "ENOENT" || e.code === "ENOTDIR") return false; throw e; }
};

/** The nearest existing ancestor of `p` (or `p`), resolved through symlinks. */
function realAncestor(p) {
  let cur = p;
  while (!existsSync(cur)) cur = dirname(cur);
  return realpathSync(cur);
}

/** Every regular file under dir, as paths relative to base. Refuses symlinks; skips bytecode. */
function filesUnder(dir, base) {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.name === "__pycache__" || entry.name.endsWith(".pyc")) continue;
    if (entry.isSymbolicLink()) throw new UsageError(`${full} is a symlink; install copies regular files only`);
    if (entry.isDirectory()) found.push(...filesUnder(full, base));
    else if (entry.isFile()) found.push(relative(base, full));
    else throw new UsageError(`${full} is not a regular file`);
  }
  return found;
}

// ── The manifest ──────────────────────────────────────────────────────────────

const saveManifest = (m) => {
  mkdirSync(outDir, { recursive: true });
  writeFileSync(MANIFEST, JSON.stringify(m, null, 2) + "\n");
};

function readManifest() {
  let m;
  try {
    m = JSON.parse(readFileSync(MANIFEST, "utf8"));
  } catch (e) {
    throw new UsageError(`${MANIFEST} is not valid JSON (${e.message}); remove what it lists by hand`);
  }
  const ok = m && typeof m.stepperDir === "string" && isAbsolute(m.stepperDir) && Array.isArray(m.created)
    && m.created.every((c) => c && (c.type === "file" || c.type === "dir") && typeof c.path === "string"
      && c.path !== "" && !isAbsolute(c.path) && !c.path.split(/[\\/]/).includes(".."));
  if (!ok) throw new UsageError(`${MANIFEST} does not look like an install record; remove what it lists by hand`);
  return m;
}

// ── install / remove ──────────────────────────────────────────────────────────

/** What installing srcs into target would create; throws UsageError (writing nothing) when it must refuse. */
function planInstall(target, srcs) {
  if (existsSync(MANIFEST)) {
    throw new UsageError(`${MANIFEST} records an install that was not removed; run node trial/stepper.mjs remove first`);
  }
  if (!existsSync(target) || !statSync(target).isDirectory()) throw new UsageError(`${target} is not a directory`);
  const root = realpathSync(target);

  // Plan everything, and refuse, before anything is written.
  const files = new Map();   // relative target path -> absolute source file
  for (const src of srcs) {
    const from = resolve(src);
    if (!existsSync(from) || !statSync(from).isDirectory()) throw new UsageError(`${src} is not a directory`);
    const parts = PARTS.filter((p) => existsSync(join(from, p)));
    if (!parts.length) throw new UsageError(`${src} has neither poms/ nor stepper/ to install`);
    for (const part of parts) {
      for (const rel of filesUnder(join(from, part), from)) {
        if (files.has(rel)) throw new UsageError(`${rel} is in more than one source`);
        files.set(rel, join(from, rel));
      }
    }
  }
  const existing = [];
  const dirs = new Set();
  for (const rel of files.keys()) {
    const dest = join(root, rel);
    if (!inside(root, realAncestor(dest))) throw new UsageError(`${dest} would land outside ${root} (a symlinked folder)`);
    let probe = true;
    try { lstatSync(dest); } catch (e) { if (e.code !== "ENOENT" && e.code !== "ENOTDIR") throw e; probe = false; }
    if (probe) existing.push(rel);
    for (let d = dirname(rel); d !== "."; d = dirname(d)) {
      const full = join(root, d);
      if (existsSync(full)) {
        if (!statSync(full).isDirectory()) existing.push(d);
        break;
      }
      dirs.add(d);
    }
  }
  if (existing.length) {
    throw new UsageError(`refusing to install: ${existing.length} path(s) already exist in ${root}:\n  ${existing.sort().join("\n  ")}`);
  }
  return { root, files, dirs };
}

/** Copies every file under each src's poms/ and stepper/ into target; returns the manifest. */
function install(target, srcs, plan = planInstall(target, srcs)) {
  const { root, files, dirs } = plan;
  const manifest = { stepperDir: root, created: [] };
  saveManifest(manifest);
  cleanup = () => removeInstalled();
  try {
    // Shallow folders first; each is recorded as soon as it exists.
    for (const d of [...dirs].sort((a, b) => a.split(sep).length - b.split(sep).length || a.localeCompare(b))) {
      mkdirSync(join(root, d));
      manifest.created.push({ type: "dir", path: d });
      saveManifest(manifest);
    }
    for (const [rel, from] of [...files].sort(([a], [b]) => a.localeCompare(b))) {
      copyFileSync(from, join(root, rel), constants.COPYFILE_EXCL);
      manifest.created.push({ type: "file", path: rel });
      saveManifest(manifest);
    }
  } catch (e) {
    removeInstalled();
    throw new Error(`install failed and was rolled back: ${e.message}`);
  }
  return manifest;
}

/** Deletes exactly what the manifest records, files first, folders deepest first; then the manifest. */
function removeInstalled() {
  if (!existsSync(MANIFEST)) { cleanup = null; return { removed: 0, left: [] }; }
  const m = readManifest();
  const root = m.stepperDir;
  const left = [];
  let removed = 0;
  const files = m.created.filter((c) => c.type === "file");
  const dirs = m.created.filter((c) => c.type === "dir")
    .sort((a, b) => b.path.split(/[\\/]/).length - a.path.split(/[\\/]/).length);
  for (const entry of [...files, ...dirs]) {
    const full = join(root, entry.path);
    if (!inside(root, full)) { left.push(entry); continue; }
    let st;
    try { st = lstatSync(full); } catch (e) { if (e.code === "ENOENT") continue; throw e; }
    if (entry.type === "file") {
      if (!st.isFile()) { left.push(entry); continue; }
      unlinkSync(full);
    } else {
      if (!st.isDirectory()) { left.push(entry); continue; }
      try { rmdirSync(full); } catch (e) {
        if (e.code === "ENOTEMPTY" || e.code === "EEXIST") { left.push(entry); continue; }
        throw e;
      }
    }
    removed++;
  }
  if (left.length) {
    m.created = left;
    saveManifest(m);
    throw new Error(`could not remove ${left.length} path(s) from ${root} (changed since install, or a folder `
      + `holds files install did not create):\n  ${left.map((c) => c.path).join("\n  ")}\n`
      + `They stay recorded in ${MANIFEST}.`);
  }
  unlinkSync(MANIFEST);
  cleanup = null;
  return { removed, left };
}

/**
 * fn() while this process holds STEPPER_DIR's lock (src/web/stepper-tools.ts), released afterwards whatever fn did; a
 * lock that stays held too long is a UsageError (exit 2).
 */
async function withCheckoutLock(fn) {
  const { acquireStepperLock, StepperUnavailable } = compiled(join("web", "stepper-tools.js"));
  let release;
  try {
    release = await acquireStepperLock(STEPPER_DIR);
  } catch (e) {
    if (e instanceof StepperUnavailable) throw new UsageError(e.message);
    throw e;
  }
  try {
    return await fn();
  } finally {
    release();
  }
}

/** A fresh copy of STEPPER_DIR without .git (or __pycache__) at out/stepper-sandbox/. */
function makeSandbox() {
  if (!existsSync(STEPPER_DIR)) throw new UsageError(`STEPPER_DIR ${STEPPER_DIR} does not exist`);
  if (existsSync(MANIFEST)) {
    throw new UsageError(`${MANIFEST} records an install that was not removed; run node trial/stepper.mjs remove first`);
  }
  rmSync(SANDBOX, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  cpSync(STEPPER_DIR, SANDBOX, {
    recursive: true,
    verbatimSymlinks: true,
    filter: (src) => basename(src) !== ".git" && basename(src) !== "__pycache__",
  });
  return SANDBOX;
}

// ── check ─────────────────────────────────────────────────────────────────────

/** Node ids by outcome from a `pytest -rA` summary. */
function outcomes(log) {
  const byStatus = { PASSED: new Set(), FAILED: new Set(), ERROR: new Set() };
  for (const line of log.split("\n")) {
    const m = /^(PASSED|FAILED|ERROR) (\S+?\.py(?:::\S.*?)?)(?: - .*)?$/.exec(line.trimEnd());
    if (m) byStatus[m[1]].add(m[2]);
  }
  return byStatus;
}

async function suite(dir, label) {
  const logFile = join(outDir, "stepper-check", `${label}.log`);
  const r = await runLogged(PYTHON, ["-m", "pytest", "stepper/tests/unit", "-q", "-rA", "-p", "no:cacheprovider"],
    { cwd: dir, env: pythonEnv(), logFile, timeoutMs: SUITE_MS });
  // pytest: 0 all passed, 1 some failed; anything else means the suite did not run as a suite.
  if (r.timedOut || (r.code !== 0 && r.code !== 1)) {
    throw new Error(`the unit suite ${label} the install did not complete (exit ${r.code}${r.timedOut ? ", timed out" : ""}); see ${logFile}`);
  }
  const o = outcomes(r.log);
  const bad = new Set([...o.FAILED, ...o.ERROR]);
  console.log(`${label}: ${o.PASSED.size} passed, ${bad.size} failed (log ${relative(process.cwd(), logFile)})`);
  return { passed: o.PASSED, bad };
}

async function check(srcs) {
  const dir = await withCheckoutLock(async () => makeSandbox());
  console.log(`sandbox: ${dir}`);
  const plan = planInstall(dir, srcs);
  const before = await suite(dir, "before");
  const manifest = install(dir, srcs, plan);
  const tests = manifest.created.filter((c) => c.type === "file" && /(^|[\\/])test_[^\\/]*\.py$/.test(c.path));
  let after;
  try {
    after = await suite(dir, "after");
  } finally {
    removeInstalled();
  }
  const problems = [];
  const added = [...after.bad].filter((id) => !before.bad.has(id)).sort();
  if (added.length) problems.push(`${added.length} test(s) fail after the install that did not before:\n  ${added.join("\n  ")}`);
  for (const t of tests) {
    const id = t.path.split(sep).join("/");
    const ran = [...after.passed].filter((n) => n.startsWith(`${id}::`)).length;
    if (!ran) problems.push(`the installed ${id} ran no passing test`);
    else console.log(`${id}: ${ran} passed`);
  }
  if (problems.length) {
    console.log(`stepper check: failed\n${problems.join("\n")}`);
    return 1;
  }
  console.log("stepper check: ok");
  return 0;
}

// ── run ───────────────────────────────────────────────────────────────────────

const freePort = () => new Promise((res, rej) => {
  const s = net.createServer();
  s.on("error", rej);
  s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); });
});

/** `npm start` in appDir on a free port; resolves once it answers HTTP. */
async function startApp(appDir, logFile) {
  const port = await freePort();
  let log = "";
  const env = { ...process.env, PORT: String(port), ...(await loginEnv(appDir, port)) };
  delete env.NODE_TEST_CONTEXT;
  const proc = spawn("npm", ["start", "--silent"], { cwd: appDir, env, stdio: ["ignore", "pipe", "pipe"], detached: true });
  children.add(proc);
  proc.stdout.on("data", (d) => { log += d; });
  proc.stderr.on("data", (d) => { log += d; });
  const base = `http://127.0.0.1:${port}`;
  const stop = () => {
    killGroup(proc);
    mkdirSync(dirname(logFile), { recursive: true });
    writeFileSync(logFile, log);
  };
  const deadline = Date.now() + APP_START_MS;
  for (;;) {
    if (proc.exitCode !== null) { stop(); throw new Error(`the app exited before answering; see ${logFile}`); }
    try { await fetch(base + "/", { redirect: "manual" }); break; } catch (e) {
      if (Date.now() > deadline) { stop(); throw new Error(`the app did not answer within ${APP_START_MS / 1000}s; see ${logFile}`); }
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  return { base, stop };
}

/** The verdict on one CI summary: "" when every step passed, else why not. n is the workflow file's step count. */
function judge(summary, code, n) {
  if (!summary) return `exit ${code}, no CI summary was written`;
  const { total_steps: total, passed, failed, healed, skipped } = summary;
  if (![total, passed, failed, healed, skipped].every(Number.isInteger)) return "the CI summary is missing its counts";
  if (total > 0 && passed === total && failed === 0 && healed === 0 && skipped === 0 && code === 0) return "";
  const counts = [failed && `${failed} failed`, healed && `${healed} healed`, skipped && `${skipped} skipped`]
    .filter(Boolean).join(", ");
  const steps = Array.isArray(summary.steps) ? summary.steps : [];
  const at = steps.findIndex((s) => s?.status !== "passed");
  const first = steps[at];
  const detail = first ? `; first: step ${at + 1} of ${n} "${String(first.description ?? "").split("\n")[0]}" ${first.action} ${first.status}`
    + `${first.error ? ` (${String(first.error).split("\n")[0].slice(0, 300)})` : ""}` : "";
  if (total === 0) return "the workflow has no steps";
  return `${counts || `exit ${code}`} of ${n} steps${detail}`;
}

/** The site NAME from appDir/stepper-site/poms/<name>/, or null when there is none. */
function siteName(siteDir) {
  const poms = join(siteDir, "poms");
  if (!existsSync(poms)) return null;
  const names = readdirSync(poms, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== "shared").map((d) => d.name);
  if (names.length > 1) throw new UsageError(`${poms} holds more than one site: ${names.join(", ")}`);
  return names[0] ?? null;
}

const RUN_USAGE = "usage: node trial/stepper.mjs run [--sandbox] [--site <dir>] <appDir> <workflow.json>...";

async function runWorkflows(args) {
  let sandbox = false;
  let siteArg = null;
  let rest = args;
  for (;;) {
    if (rest[0] === "--sandbox" && !sandbox) { sandbox = true; rest = rest.slice(1); }
    else if (rest[0] === "--site" && siteArg === null) {
      if (rest[1] === undefined) throw new UsageError(RUN_USAGE);
      siteArg = rest[1];
      rest = rest.slice(2);
    } else break;
  }
  const [appArg, ...workflowArgs] = rest;
  if (!appArg || !workflowArgs.length) throw new UsageError(RUN_USAGE);
  const appDir = resolve(appArg);
  if (!existsSync(join(appDir, "package.json"))) throw new UsageError(`${appArg} has no package.json, so it is not an app to start`);
  const workflows = workflowArgs.map((w) => resolve(w));
  const stepCounts = new Map();   // workflow -> the file's step count
  for (const [i, w] of workflows.entries()) {
    if (!existsSync(w) || !statSync(w).isFile()) throw new UsageError(`${workflowArgs[i]} is not a file`);
    let parsed;
    try { parsed = JSON.parse(readFileSync(w, "utf8")); } catch (e) { throw new UsageError(`${workflowArgs[i]} is not valid JSON: ${e.message}`); }
    stepCounts.set(w, Array.isArray(parsed?.steps) ? parsed.steps.length : 0);
  }
  if (siteArg !== null && !isDir(resolve(siteArg))) throw new UsageError(`--site ${siteArg} is not a folder`);
  const siteDir = siteArg !== null ? resolve(siteArg) : join(appDir, "stepper-site");
  const srcs = existsSync(siteDir) ? [siteDir] : [];
  const name = existsSync(siteDir) ? siteName(siteDir) : null;

  if (!existsSync(join(STEPPER_DIR, HTTP_DOMAIN))) {
    throw new UsageError(`${STEPPER_DIR} has no ${HTTP_DOMAIN}: the workflows need the stepper's http domain, `
      + "so update the checkout to playwright-stepper-framework main 491814f or later");
  }
  const target = sandbox ? makeSandbox() : STEPPER_DIR;
  // A workflow whose path has no sites/<x>/ in it (targets/<t>/workflows/) gets site "shared", so its screenshots
  // land in stepper/sites/shared/artifacts/. Only a folder this run created can be told apart from someone
  // else's, so an existing one is a refusal before anything is installed.
  const sharedDir = join(target, "stepper", "sites", "shared");
  const sharedArtifacts = join(sharedDir, "artifacts");
  if (lexists(sharedArtifacts)) {
    throw new UsageError(`refusing to start: ${sharedArtifacts} already exists, and this run would write its `
      + "screenshots there; move it away first");
  }
  const sharedExisted = existsSync(sharedDir);
  // Each run also writes stepper/reports/<date>_<workflow>_NNN/, a file in reports/allure-results/, and rewrites
  // reports/summary/all_tests_summary.json. What these folders held before is noted here; afterwards every new
  // entry moves to out/stepper-run/reports/ and every file that was there before gets its old bytes back.
  const reportsDir = join(target, "stepper", "reports");
  const reportDirs = [reportsDir, join(reportsDir, "allure-results"), join(reportsDir, "summary")];
  const reportsBefore = new Map();   // folder -> Set of entry names, for folders that existed
  const summaryBefore = new Map();   // file in reports/summary/ -> its bytes
  for (const dir of reportDirs) {
    if (!isDir(dir)) continue;
    reportsBefore.set(dir, new Set(readdirSync(dir)));
    if (dir === reportDirs[2]) {
      for (const f of readdirSync(dir)) if (lstatSync(join(dir, f)).isFile()) summaryBefore.set(join(dir, f), readFileSync(join(dir, f)));
    }
  }
  const manifest = install(target, srcs);
  const runDir = join(outDir, "stepper-run");
  // The CI summary of each workflow is written by the stepper into runDir, which must exist before it starts.
  mkdirSync(runDir, { recursive: true });
  // The stepper writes a run's screenshots to stepper/sites/<site>/artifacts/, <site> read off the workflow's path.
  // Under a site folder this install created, or under shared/ (refused above when it was there before), that is
  // this run's output: it moves to out/stepper-run/artifacts/ before remove, which otherwise finds the folder not
  // empty. A shared/ this run created goes too once it is empty.
  const keepArtifacts = () => {
    const sites = manifest.created.filter((x) => x.type === "dir" && /^stepper[\\/]sites[\\/][^\\/]+$/.test(x.path))
      .map((c) => join(target, c.path));
    for (const dir of [...sites, sharedDir]) {
      const made = join(dir, "artifacts");
      if (!existsSync(made)) continue;
      cpSync(made, join(runDir, "artifacts", basename(dir)), { recursive: true });
      rmSync(made, { recursive: true, force: true });
    }
    if (!sharedExisted && existsSync(sharedDir) && readdirSync(sharedDir).length === 0) rmdirSync(sharedDir);
  };
  const keepReports = () => {
    const keptReports = join(runDir, "reports");
    const keep = (from) => {
      cpSync(from, join(keptReports, relative(reportsDir, from)), { recursive: true, verbatimSymlinks: true });
      rmSync(from, { recursive: true, force: true });
    };
    if (!reportsBefore.has(reportsDir)) {
      if (isDir(reportsDir)) keep(reportsDir);
      return;
    }
    for (const [dir, names] of reportsBefore) {
      if (!isDir(dir)) continue;
      for (const name of readdirSync(dir)) if (!names.has(name)) keep(join(dir, name));
    }
    for (const [file, bytes] of summaryBefore) {
      let now = null;
      try { now = readFileSync(file); } catch (e) { if (e.code !== "ENOENT") throw e; }
      if (now && now.equals(bytes)) continue;
      if (now) {
        mkdirSync(join(keptReports, "summary"), { recursive: true });
        writeFileSync(join(keptReports, relative(reportsDir, file)), now);
      }
      writeFileSync(file, bytes);
    }
  };
  // Each step runs even when the one before it threw.
  const tidy = () => { try { try { keepArtifacts(); } finally { keepReports(); } } finally { removeInstalled(); } };
  cleanup = tidy;
  let passed = 0;
  let failed = 0;
  try {
    await refuseInvalid(target, workflows);
    for (const [i, wf] of workflows.entries()) {
      const label = basename(wf).replace(/\.json$/, "");
      const stem = `${String(i + 1).padStart(2, "0")}-${label}`;
      const ciFile = join(runDir, `${stem}.json`);
      rmSync(ciFile, { force: true });
      let why;
      try {
        const app = await startApp(appDir, join(runDir, `${stem}.app.log`));
        try {
          const env = pythonEnv({ STEPPER_HTTP_BASE_URL: app.base, ...(name ? { [`${name.toUpperCase()}_BASE_URL`]: `${app.base}/ui` } : {}) });
          const r = await runLogged(PYTHON, ["stepper/main.py", "run", wf, "--heal", "0", "--ci", "--ci-output", ciFile],
            { cwd: target, env, logFile: join(runDir, `${stem}.log`), timeoutMs: WORKFLOW_MS });
          let summary = null;
          if (existsSync(ciFile)) {
            try { summary = JSON.parse(readFileSync(ciFile, "utf8")); } catch { summary = null; }
          }
          why = r.timedOut ? `timed out after ${WORKFLOW_MS / 60_000} minutes` : judge(summary, r.code, stepCounts.get(wf));
          if (why) why += `; log ${relative(process.cwd(), join(runDir, `${stem}.log`))}`;
        } finally {
          app.stop();
        }
      } catch (e) {
        why = e.message;
      }
      if (why) { failed++; console.log(`${label}: failed (${why})`); }
      else { passed++; console.log(`${label}: passed`); }
    }
  } finally {
    tidy();
  }
  console.log(`${passed} passed, ${failed} failed`);
  return failed ? 1 : 0;
}

/** One issue as validate prints it, without the indent. */
const issueLine = (i) => `${i.path ? `${i.path} ` : ""}${i.code}: ${i.message}${i.fix ? `; fix: ${i.fix}` : ""}${i.see ? `; see ${i.see}` : ""}`;
const stemOf = (wf) => basename(wf).replace(/\.json$/, "");

/**
 * Validates the workflows in target, where run installed the site, with the stepper's own validator; throws a
 * UsageError (exit 2) naming the first invalid workflow and its first error, or that the validator could not run.
 */
async function refuseInvalid(target, workflows) {
  const { validateIn, StepperUnavailable } = compiled(join("web", "stepper-tools.js"));
  let reports;
  try {
    reports = await validateIn(target, workflows, PYTHON);
  } catch (e) {
    if (e instanceof StepperUnavailable) throw new UsageError(`refusing to run: could not validate the workflows on ${STEPPER_DIR}: ${e.message}`);
    throw e;
  }
  const bad = reports.filter((r) => !r.ok);
  if (!bad.length) return;
  const first = bad[0];
  const lines = [`refusing to run: ${stemOf(first.path)} does not validate on ${STEPPER_DIR}: `
    + `${first.errors[0] ? `${first.errors[0].path} ${first.errors[0].code}: ${first.errors[0].message}` : "no error was given"}`];
  for (const r of bad) {
    lines.push(`${stemOf(r.path)}: invalid`);
    for (const i of r.errors) lines.push(`  ${issueLine(i)}`);
  }
  throw new UsageError(lines.join("\n"));
}

// ── validate / book ───────────────────────────────────────────────────────────

const SITE_USAGE = "(--site <dir> | --spec <spec.json> --name <name>)";
const VALIDATE_USAGE = `usage: node trial/stepper.mjs validate ${SITE_USAGE} <workflow.json>...`;
const BOOK_USAGE = `usage: node trial/stepper.mjs book ${SITE_USAGE} <chapter>...`;

/** The leading --site <dir> or --spec <f> --name <n> (in any order), then the rest; UsageError when not exactly one. */
function siteOptions(args, usage) {
  const o = {};
  let rest = args;
  for (;;) {
    const flag = rest[0];
    if (!["--site", "--spec", "--name"].includes(flag)) break;
    const key = flag.slice(2);
    if (rest[1] === undefined || o[key] !== undefined) throw new UsageError(usage);
    o[key] = rest[1];
    rest = rest.slice(2);
  }
  const bySite = o.site !== undefined;
  const bySpec = o.spec !== undefined || o.name !== undefined;
  if (bySite === bySpec || (bySpec && (o.spec === undefined || o.name === undefined)) || !rest.length) throw new UsageError(usage);
  if (bySite && !isDir(resolve(o.site))) throw new UsageError(`--site ${o.site} is not a folder`);
  return { ...o, rest };
}

/**
 * fn(siteDir) with the site the options name: --site as given, or --spec/--name rendered into a temp folder
 * (removed afterwards) with the compiled buildApiModel and renderWeb, as the judge renders its reference.
 */
async function withSite(o, fn) {
  if (o.site !== undefined) return fn(resolve(o.site));
  const { validateApiSpec } = compiled(join("http", "spec.js"));
  const { buildApiModel } = compiled(join("http", "generate.js"));
  const { renderWeb, uiNameErrors } = compiled(join("web", "render.js"));
  const nameProblems = uiNameErrors(o.name);
  if (nameProblems.length) throw new UsageError(`--name: ${nameProblems.join(" ")}`);
  let spec;
  try { spec = JSON.parse(readFileSync(o.spec, "utf8")); } catch (e) { throw new UsageError(`--spec ${o.spec} cannot be read as JSON: ${e.message}`); }
  const problems = validateApiSpec(spec);
  if (problems.length) throw new UsageError(`--spec ${o.spec} is not a valid spec:\n  ${problems.join("\n  ")}`);
  const dir = mkdtempSync(join(tmpdir(), "stepper-mjs-site-"));
  cleanup = () => rmSync(dir, { recursive: true, force: true });
  try {
    for (const [rel, text] of renderWeb(buildApiModel(spec), o.name)) {
      if (!rel.startsWith("stepper-site/")) continue;
      const dest = join(dir, rel);
      if (!inside(dir, dest)) throw new Error(`renderWeb returned ${rel}, outside the site folder`);
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, text);
    }
    const site = join(dir, "stepper-site");
    for (const part of [join("poms", o.name), join("stepper", "sites", o.name)]) {
      if (!isDir(join(site, part))) throw new Error(`renderWeb returned no stepper-site/${part}/`);
    }
    return await fn(site);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    cleanup = null;
  }
}

/** Runs a stepper-tools call; every error it throws is an exit 2 (validate's 1 means "some invalid"). */
async function tool(fn) {
  try { return await fn(); } catch (e) { throw e instanceof UsageError ? e : new UsageError(e.message); }
}

async function validate(args) {
  const o = siteOptions(args, VALIDATE_USAGE);
  const workflows = o.rest.map((w) => resolve(w));
  for (const [i, w] of workflows.entries()) if (!existsSync(w) || !statSync(w).isFile()) throw new UsageError(`${o.rest[i]} is not a file`);
  const { validateWorkflows } = compiled(join("web", "stepper-tools.js"));
  const { reports } = await withSite(o, (siteDir) => tool(() => validateWorkflows({ siteDir, workflows, stepperDir: STEPPER_DIR, python: PYTHON })));
  let invalid = 0;
  for (const r of reports) {
    console.log(`${stemOf(r.path)}: ${r.ok ? "valid" : "invalid"}`);
    if (!r.ok) invalid++;
    for (const i of r.errors) console.log(`  ${issueLine(i)}`);
    for (const i of r.warnings) console.log(`  warning ${issueLine(i)}`);
  }
  console.log(`${reports.length - invalid} valid, ${invalid} invalid`);
  return invalid ? 1 : 0;
}

async function book(args) {
  const o = siteOptions(args, BOOK_USAGE);
  const { readBook } = compiled(join("web", "stepper-tools.js"));
  const chapters = await withSite(o, (siteDir) => tool(() => readBook({ siteDir, chapters: o.rest, stepperDir: STEPPER_DIR, python: PYTHON })));
  console.log(chapters.map((c) => c.text).join("\n\n"));
  return 0;
}

// ── main ──────────────────────────────────────────────────────────────────────

async function main(argv) {
  const [cmd, ...args] = argv;
  switch (cmd) {
    case "install": {
      if (!args.length) throw new UsageError("usage: node trial/stepper.mjs install <src>...");
      const m = await withCheckoutLock(async () => install(STEPPER_DIR, args));
      cleanup = null;   // an explicit install stays until an explicit remove
      console.log(`installed ${m.created.filter((c) => c.type === "file").length} file(s) into ${m.stepperDir}; `
        + `recorded in ${relative(process.cwd(), MANIFEST)}`);
      return 0;
    }
    case "remove": {
      if (args.length) throw new UsageError("usage: node trial/stepper.mjs remove");
      if (!existsSync(MANIFEST)) { console.log("nothing is installed"); return 0; }
      const { removed } = await withCheckoutLock(async () => removeInstalled());
      console.log(`removed ${removed} path(s)`);
      return 0;
    }
    case "check":
      if (!args.length) throw new UsageError("usage: node trial/stepper.mjs check <src>...");
      return check(args);
    case "run":
      return withCheckoutLock(() => runWorkflows(args));
    case "validate":
      return validate(args);
    case "book":
      return book(args);
    default:
      throw new UsageError("usage: node trial/stepper.mjs install <src>... | remove | check <src>... | run [--sandbox] [--site <dir>] <appDir> <workflow.json>... "
        + `| validate ${SITE_USAGE} <workflow.json>... | book ${SITE_USAGE} <chapter>...`);
  }
}

try {
  process.exitCode = await main(process.argv.slice(2));
} catch (e) {
  console.error(e instanceof UsageError ? e.message : `error: ${e.message}`);
  process.exitCode = e instanceof UsageError ? 2 : 1;
} finally {
  for (const proc of [...children]) killGroup(proc);
  await stopFakeOidc();
}
