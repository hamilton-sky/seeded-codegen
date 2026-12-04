// Phase 2's done-when in one command: generate every wired target with its UI, run the target's stepper
// workflows against it in the stepper checkout, and screenshot every generated page in light and dark.
// usage: node trial/accept-ui.mjs [--backend typescript|python] [<target> ...]
//   (after npm run build; npm run accept:ui does both)
//
// env: STEPPER_DIR              the stepper checkout (default /home/claude/playwright-stepper-framework)
//      STEPPER_PYTHON           its Python, with playwright (default /home/claude/.stepper-venv/bin/python)
//      BROWSER_EXECUTABLE_PATH  the browser (default /opt/pw-browsers/chromium)
//
// Targets are targets/<t>/ with a target.json ({"spec": "<repo path>", ...}) and a workflows/ folder, in name
// order, or the names given. A target may also hold spec.json, the UI trial's spec, used instead of target.json's
// "spec" when present (accept:backend keeps target.json's), and custom/, hand-written files laid out as in the
// app (for example custom/src/server/item.custom.ts), copied into the app before it is generated. The backend is
// --backend when given (for every target), else target.json's "backend" ("typescript" or "python"; any other value is
// that target's error line), else TypeScript. A Python target is built with --backend python into
// out/accept-ui-python/<t>/app/, with custom-python/ copied instead of custom/, and screenshot into
// out/screenshots-python/<t>/. A --backend that is not one of the two, or given twice, exits 1 before anything else.
// A target.json may name the app with "ui" (a UI name has no dash: library-tags is "libtags"); else it is the folder name.
// Before anything else it refuses to start when STEPPER_DIR already holds a path
// trial/stepper.mjs would install (poms/<t>/, stepper/sites/<t>/) or the run would write
// (stepper/sites/shared/artifacts/), and when it lacks the stepper's own http domain (stepper/domains/http/, main
// 491814f or later); that last refusal exits 2, as trial/stepper.mjs does.
// Per target: out/accept-ui/<t>/ is removed and recreated; targets/<t>/custom/ (when present) is copied into
// out/accept-ui/<t>/app/; `node dist/backend/build.js <spec> out/accept-ui/<t>/app --ui <t>` (a failed generation counts every workflow of the target as failed);
// `node trial/stepper.mjs run out/accept-ui/<t>/app targets/<t>/workflows/*.json` against STEPPER_DIR (it
// installs, runs with --heal 0, judges every step and removes what it installed); then one more `npm start` of
// the app and trial/screenshots.py into out/screenshots/<t>/. Logs and CI summaries land in out/accept-ui/<t>/.
// Prints "<t>: <W> workflows passed, <F> failed, <S> screenshots" per target and
// "accept:ui: <W> workflows passed, <F> failed, <S> screenshots" last; exits 1 when any workflow failed or any
// expected screenshot is missing, else 0. SIGINT/SIGTERM stop the children; trial/stepper.mjs removes what it
// installed before this exits.
import { spawn } from "node:child_process";
import { copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import net from "node:net";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loginOf, loginEnv, stopFakeOidc } from "./app-env.mjs";
import { shotRoles } from "./shot-roles.mjs";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const targetsDir = join(repo, "targets");
const BACKENDS = ["typescript", "python"];
/**
 * The --ui name of a target: the "ui" key of its target.json (library-tags is "libtags"), else its folder name without
 * dashes (a --ui name is [a-z][a-z0-9]*): board-demo is boarddemo, and its actions boarddemo_*.
 */
const uiNameOf = (target) => {
  try {
    const t = JSON.parse(readFileSync(join(targetsDir, target, "target.json"), "utf8"));
    if (typeof t?.ui === "string") return t.ui;
  } catch {
    // No readable target.json: readTarget reports it.
  }
  return target.replace(/[^a-z0-9]/g, "");
};
/** Where a target's app and logs go, and its screenshots, per backend. */
const outRoot = (python) => join(repo, "out", python ? "accept-ui-python" : "accept-ui");
const shotsRoot = (python) => join(repo, "out", python ? "screenshots-python" : "screenshots");
const cli = join(repo, "dist", "backend", "build.js");
const layoutCli = join(repo, "dist", "backend", "check-layout.js");
const stepperMjs = join(repo, "trial", "stepper.mjs");
const screenshotsPy = join(repo, "trial", "screenshots.py");
const stepperRun = join(repo, "out", "stepper-run");
const manifest = join(repo, "out", "stepper-installed.json");
const STEPPER_DIR = resolve(process.env.STEPPER_DIR || "/home/claude/playwright-stepper-framework");
const PYTHON = process.env.STEPPER_PYTHON || "/home/claude/.stepper-venv/bin/python";
const BROWSER = process.env.BROWSER_EXECUTABLE_PATH || "/opt/pw-browsers/chromium";
const GENERATE_MS = 15 * 60_000;
const STEPPER_MS = 60 * 60_000;
const SHOTS_MS = 15 * 60_000;
const APP_START_MS = 60_000;

const fail = (message, code = 1) => {
  console.error(message);
  process.exit(code);
};

if (!existsSync(cli)) fail(`${cli} is missing: run npm run build first (npm run accept:ui does).`);

const known = readdirSync(targetsDir, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(join(targetsDir, d.name, "target.json"))
    && existsSync(join(targetsDir, d.name, "workflows")))
  .map((d) => d.name)
  .sort();

/** --backend typescript|python, at most once; every other argument is a target name. */
let cliBackend;
const asked = [];
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  if (argv[i] !== "--backend") {
    asked.push(argv[i]);
    continue;
  }
  if (cliBackend !== undefined || !BACKENDS.includes(argv[i + 1])) {
    fail(`--backend takes "typescript" or "python", once. usage: node trial/accept-ui.mjs [--backend typescript|python] [<target> ...]`);
  }
  cliBackend = argv[++i];
}
const unknown = asked.filter((n) => !known.includes(n));
if (unknown.length) fail(`unknown target${unknown.length > 1 ? "s" : ""}: ${unknown.join(", ")}. Known: ${known.join(", ")}`);
const names = asked.length ? known.filter((n) => asked.includes(n)) : known;
if (!names.length) fail(`no target has a target.json and a workflows/ folder under ${targetsDir}`);

// ── Children and signals ──────────────────────────────────────────────────────

// Generation, the app and the browser run get their own process group, so a kill reaches everything they
// started. trial/stepper.mjs is forwarded the signal and awaited: it removes what it
// installed from STEPPER_DIR before it exits.
const children = new Set();
let stopping = false;

function killChild(c) {
  try {
    if (c.group) process.kill(-c.proc.pid, "SIGKILL");
    else c.proc.kill(c.forward ? "SIGINT" : "SIGKILL");
  } catch (e) {
    if (e.code !== "ESRCH") throw e;
  }
}

for (const [sig, code] of [["SIGINT", 130], ["SIGTERM", 143]]) {
  process.on(sig, () => {
    if (stopping) return;
    stopping = true;
    console.error(`\n${sig}: stopping`);
    const waits = [];
    for (const c of [...children]) {
      killChild(c);
      if (c.forward) waits.push(c.closed);
    }
    Promise.all(waits).then(() => {
      if (existsSync(manifest)) console.error(`${manifest} still records an install; run node trial/stepper.mjs remove`);
      process.exit(code);
    });
  });
}

/** Runs a command; resolves with { code, signal, timedOut, output }. Output also goes to logFile when given. */
function run(cmd, args, { cwd = repo, env = process.env, timeoutMs, logFile, group = false, forward = false }) {
  return new Promise((done, failed) => {
    const childEnv = { ...env };
    delete childEnv.NODE_TEST_CONTEXT;   // under an outer `node --test`, keep that runner's context out
    const proc = spawn(cmd, args, { cwd, env: childEnv, stdio: ["ignore", "pipe", "pipe"], detached: group });
    let output = "";
    const closed = new Promise((r) => proc.on("close", r));
    const c = { proc, group, forward, closed };
    children.add(c);
    const take = (d) => { output += d; };
    proc.stdout.on("data", take);
    proc.stderr.on("data", take);
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; killChild(c); }, timeoutMs);
    proc.on("error", (e) => { clearTimeout(timer); children.delete(c); failed(new Error(`${cmd}: ${e.message}`)); });
    proc.on("close", (code, signal) => {
      clearTimeout(timer);
      children.delete(c);
      if (logFile) writeFileSync(logFile, output);
      done({ code, signal, timedOut, output });
    });
  });
}

// ── Refuse before anything else ───────────────────────────────────────────────

const present = (p) => {
  try { lstatSync(p); return true; } catch (e) { if (e.code === "ENOENT" || e.code === "ENOTDIR") return false; throw e; }
};

function refuseIfOccupied() {
  if (!existsSync(STEPPER_DIR) || !statSync(STEPPER_DIR).isDirectory()) fail(`STEPPER_DIR ${STEPPER_DIR} is not a directory`);
  if (existsSync(manifest)) fail(`${manifest} records an install that was not removed; run node trial/stepper.mjs remove first`);
  if (!existsSync(join(STEPPER_DIR, "stepper", "domains", "http", "register.py"))) {
    fail(`${STEPPER_DIR} has no stepper/domains/http/register.py: the workflows need the stepper's http domain, so `
      + "update the checkout to playwright-stepper-framework main 491814f or later", 2);
  }
  const paths = [];
  for (const t of names) paths.push(join("poms", uiNameOf(t)), join("stepper", "sites", uiNameOf(t)));
  // Where the run's screenshots land (the workflows' path has no sites/<x>/): trial/stepper.mjs refuses it too.
  paths.push(join("stepper", "sites", "shared", "artifacts"));
  const taken = paths.filter((p) => present(join(STEPPER_DIR, p))).sort();
  if (taken.length) {
    fail(`refusing to start: ${taken.length} path(s) it would install already exist in ${STEPPER_DIR}:\n  ${taken.join("\n  ")}`);
  }
}

refuseIfOccupied();

// ── One target ────────────────────────────────────────────────────────────────

/**
 * The spec as an absolute path (targets/<t>/spec.json when it exists, else target.json's), whether the target is
 * built with Python (--backend, else target.json's "backend"), the custom/ folder (custom-python/ for Python; or
 * null) and the workflows, or a message saying what is wrong.
 */
function readTarget(name) {
  const file = join(targetsDir, name, "target.json");
  let t;
  try {
    t = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    return { error: `${file} is not valid JSON: ${e.message}`, workflows: [] };
  }
  const wfDir = join(targetsDir, name, "workflows");
  const workflows = readdirSync(wfDir).filter((f) => f.endsWith(".json")).sort().map((f) => join(wfDir, f));
  if (t?.backend !== undefined && !BACKENDS.includes(t.backend)) return { error: `${file}: "backend" must be "typescript" or "python"`, workflows };
  const python = (cliBackend ?? t?.backend ?? "typescript") === "python";
  const uiSpec = join(targetsDir, name, "spec.json");
  const customDir = join(targetsDir, name, python ? "custom-python" : "custom");
  const custom = existsSync(customDir) ? customDir : null;
  let spec = uiSpec;
  if (!existsSync(uiSpec)) {
    if (typeof t?.spec !== "string" || t.spec === "") return { error: `${file}: "spec" must be a repo-relative path`, workflows };
    spec = join(repo, t.spec);
    if (!existsSync(spec)) return { error: `${file}: "spec" names ${t.spec}, which does not exist`, workflows };
  }
  if (custom && !statSync(custom).isDirectory()) return { error: `${custom} is not a folder`, workflows };
  if (!workflows.length) return { error: `${wfDir} holds no workflow`, workflows };
  // The generated site and its actions are named by the UI name, which has no dash: a target may say it ("ui").
  const ui = uiNameOf(name);
  return { spec, python, custom, workflows, ui };
}

const freePort = () => new Promise((res, rej) => {
  const s = net.createServer();
  s.on("error", rej);
  s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); });
});

/** `npm start` in appDir on a free port; resolves with { base, stop } once it answers HTTP. */
async function startApp(appDir, logFile) {
  const port = await freePort();
  let output = "";
  const env = { ...process.env, PORT: String(port), ...(await loginEnv(appDir, port)) };
  delete env.NODE_TEST_CONTEXT;
  const proc = spawn("npm", ["start", "--silent"], { cwd: appDir, env, stdio: ["ignore", "pipe", "pipe"], detached: true });
  const c = { proc, group: true, forward: false, closed: new Promise((r) => proc.on("close", r)) };
  children.add(c);
  proc.stdout.on("data", (d) => { output += d; });
  proc.stderr.on("data", (d) => { output += d; });
  const stop = () => {
    killChild(c);
    children.delete(c);
    writeFileSync(logFile, output);
  };
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + APP_START_MS;
  for (;;) {
    if (proc.exitCode !== null) { stop(); throw new Error(`the app exited before answering; see ${logFile}`); }
    try { await fetch(`${base}/`, { redirect: "manual" }); break; } catch {
      if (Date.now() > deadline) { stop(); throw new Error(`the app did not answer within ${APP_START_MS / 1000}s; see ${logFile}`); }
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  return { base, stop };
}

/** The workflow verdicts trial/stepper.mjs printed: its "<P> passed, <F> failed" line, or null. */
function stepperTotals(output) {
  const m = /^(\d+) passed, (\d+) failed$/m.exec(output);
  return m ? { passed: Number(m[1]), failed: Number(m[2]) } : null;
}

/** Copies this run's CI summaries and logs from out/stepper-run/ (named <NN>-<workflow>.*) into dest. */
function keepRunFiles(workflows, dest) {
  mkdirSync(dest, { recursive: true });
  workflows.forEach((wf, i) => {
    const stem = `${String(i + 1).padStart(2, "0")}-${wf.split(/[\\/]/).pop().replace(/\.json$/, "")}`;
    for (const ext of [".json", ".log", ".app.log"]) {
      const from = join(stepperRun, stem + ext);
      if (existsSync(from)) copyFileSync(from, join(dest, stem + ext));
    }
  });
}

/** The PNG names ui-pages.json asks for, or null when it cannot be read. */
function expectedShots(appDir) {
  try {
    const { pages } = JSON.parse(readFileSync(join(appDir, "ui-pages.json"), "utf8"));
    if (!Array.isArray(pages)) return null;
    return pages.flatMap((p) => ["light", "dark"].map((theme) => `${p.resource}-${p.page}-${theme}.png`));
  } catch {
    return null;
  }
}

async function acceptTarget(name) {
  const target = readTarget(name);
  const total = target.workflows.length || 1;
  if (target.error) {
    console.log(target.error);
    return { passed: 0, failed: total, shots: 0, shotsMissing: true };
  }
  const out = join(outRoot(target.python), name);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const app = join(out, "app");
  if (target.custom) cpSync(target.custom, app, { recursive: true });

  const gen = await run(process.execPath, [cli, target.spec, app, "--ui", uiNameOf(name), ...(target.python ? ["--backend", "python"] : [])],
    { timeoutMs: GENERATE_MS, logFile: join(out, "generate.log"), group: true });
  if (gen.code !== 0) {
    console.log(`${name}: generation failed (${gen.timedOut ? "timed out" : `exit ${gen.code ?? gen.signal}`}); see ${relative(repo, join(out, "generate.log"))}:`);
    console.log(gen.output.trimEnd().split("\n").slice(-20).join("\n"));
    return { passed: 0, failed: total, shots: 0, shotsMissing: true };
  }
  // The generator owns the layout: every file must be generated and unedited, custom or kept.
  const lay = await run(process.execPath, [layoutCli, app], { timeoutMs: GENERATE_MS, logFile: join(out, "layout.log") });
  if (lay.code !== 0) {
    console.log(`${name}: layout check failed (exit ${lay.code ?? lay.signal}):`);
    console.log(lay.output.trimEnd());
    return { passed: 0, failed: total, shots: 0, shotsMissing: true };
  }

  // Workflows: trial/stepper.mjs installs into the real STEPPER_DIR, runs, judges and removes.
  const st = await run(process.execPath, [stepperMjs, "run", app, ...target.workflows], {
    env: { ...process.env, STEPPER_DIR, STEPPER_PYTHON: PYTHON, BROWSER_EXECUTABLE_PATH: BROWSER },
    timeoutMs: STEPPER_MS, logFile: join(out, "stepper.log"), forward: true,
  });
  if (st.output.trim()) console.log(st.output.trimEnd().split("\n").map((l) => `  ${l}`).join("\n"));
  keepRunFiles(target.workflows, join(out, "stepper-run"));
  const totals = stepperTotals(st.output);
  let passed = totals?.passed ?? 0;
  let failed = totals?.failed ?? 0;
  if (!totals || passed + failed !== target.workflows.length || (st.code !== 0 && failed === 0)) {
    // A run that refused, crashed or timed out: whatever it did not report as passed counts as failed.
    if (st.code !== 0 && failed === 0) passed = 0;
    failed = target.workflows.length - passed;
    console.log(`${name}: trial/stepper.mjs ended badly (${st.timedOut ? "timed out" : `exit ${st.code ?? st.signal}`}); see ${relative(repo, join(out, "stepper.log"))}`);
  }
  if (stopping) return { passed, failed, shots: 0, shotsMissing: true };

  // Screenshots: one more fresh app, sample rows, every page in light and dark.
  const shotsDir = join(shotsRoot(target.python), name);
  const expected = expectedShots(app);
  let shotsMissing = expected === null || expected.length === 0;
  if (shotsMissing) console.log(`${name}: ${relative(repo, join(app, "ui-pages.json"))} lists no page to capture`);
  try {
    const server = await startApp(app, join(out, "screenshots.app.log"));
    try {
      const py = await run(PYTHON, [screenshotsPy, app, server.base, shotsDir], {
        env: { ...process.env, BROWSER_EXECUTABLE_PATH: BROWSER, PYTHONDONTWRITEBYTECODE: "1", SCREENSHOT_ROLES: shotRoles(target.spec), ...(loginOf(app) ? { SCREENSHOT_SIGNIN: "1" } : {}) },
        timeoutMs: SHOTS_MS, logFile: join(out, "screenshots.log"), group: true,
      });
      if (py.code !== 0) {
        shotsMissing = true;
        console.log(`${name}: screenshots ${py.timedOut ? "timed out" : `exit ${py.code ?? py.signal}`}:`);
        console.log(py.output.trimEnd().split("\n").filter((l) => !l.endsWith(".png")).slice(-20).map((l) => `  ${l}`).join("\n"));
      }
    } finally {
      server.stop();
    }
  } catch (e) {
    shotsMissing = true;
    console.log(`${name}: screenshots not taken: ${e.message}`);
  }
  let shots = 0;
  for (const f of expected ?? []) {
    if (existsSync(join(shotsDir, f))) shots++;
    else shotsMissing = true;
  }
  return { passed, failed, shots, shotsMissing };
}

// ── All targets ───────────────────────────────────────────────────────────────

let passed = 0;
let failed = 0;
let shots = 0;
let missing = false;
for (const name of names) {
  if (stopping) break;
  const r = await acceptTarget(name);
  if (stopping) break;
  passed += r.passed;
  failed += r.failed;
  shots += r.shots;
  missing ||= r.shotsMissing;
  console.log(`${name}: ${r.passed} workflows passed, ${r.failed} failed, ${r.shots} screenshots`);
}
if (!stopping) {
  console.log(`accept:ui: ${passed} workflows passed, ${failed} failed, ${shots} screenshots`);
  process.exit(failed > 0 || missing ? 1 : 0);
}
