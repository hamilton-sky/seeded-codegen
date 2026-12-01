#!/usr/bin/env node
// The phase 4 driver (spec.md Story 5): runs every cell <arm>-<model>-<target> (arms plain and seeded, models haiku
// and opus, the wired targets), resumably, and merges each cell's run.json and judge.json into
// <PHASE4_RESULTS>/runs/<cell>.json and <PHASE4_RESULTS>/all-runs.json.
//
// usage: node trial/phase4/driver.mjs [--jobs N] [--only <cell>...] [--rejudge <cell>...]
//        node trial/phase4/driver.mjs --status
//
// Per cell, in the start order (targets todo, books, contacts, inventory, blog, then any other wired target by name;
// within a target plain-haiku, seeded-haiku, plain-opus, seeded-opus): a valid result file that is not budget_stop is
// skipped; a run.json under PHASE4_RUNS is judged with no model call; else the arm runs (run-plain.mjs or
// run-seeded.mjs) and is then judged (judge.mjs, one at a time). At most --jobs N (default 3) arm runs at once.
//
// Spend (spec.md § Interfaces): an append-only ledger, <PHASE4_RUNS>/spend.jsonl, one line per finished arm run
// {cell, startedAt, costUsd, costEstimated, time}; an arm run that left no run.json is counted at its cell cap,
// estimated. Before any decision every run.json without a line gets one. An arm run starts only when the ledger's sum
// + the cell caps of the running arm runs + its own cell cap <= PHASE4_MAX_TOTAL_USD (default 25); a cell that does
// not fit waits while others run, and once nothing runs it and every later cell needing an arm get budget_stop.
//
// --rejudge deletes only the named cells' results and judge output (never run.json) and judges them again, with no
// model call; it refuses (exit 2) a cell with no run.json. No flag reruns an arm, and the driver never deletes a
// run.json. --status is read-only. SIGINT/SIGTERM go to the children (the judge forwards to trial/stepper.mjs and
// waits; an arm runner's process tree is killed), the driver waits for them, and an interrupted cell gets no result.
// One driver at a time per PHASE4_RUNS (<PHASE4_RUNS>/driver.lock). Children's output is kept in <PHASE4_RUNS>/logs/.
//
// Prints "<cell>: <reason>" per cell and, last, "phase4: <N> of 20 cells have a result". Exit 0 only when every cell
// has a result; 2 for usage, an invalid ledger line or run.json, or an arm runner that refused (exit 2); 130/143 after
// a signal; else 1.
import { spawn } from "node:child_process";
import {
  appendFileSync, copyFileSync, createWriteStream, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync,
  renameSync, rmSync, statSync, writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CELL_CAP, MODELS } from "./claude.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..", "..");
const TARGETS_DIR = join(REPO, "targets");
const RUNNER = { plain: join(HERE, "run-plain.mjs"), seeded: join(HERE, "run-seeded.mjs") };
const JUDGE = join(HERE, "judge.mjs");
const DEFAULT_RUNS = "/home/claude/trial-phase4";
const DEFAULT_RESULTS = join(REPO, "trial", "results-phase4");
const DEFAULT_LIMIT = 25;
const DEFAULT_JOBS = 3;
/** spec.md Story 5: the targets first in the start order, and the arm-and-model rows within a target. */
const FIRST_TARGETS = ["todo", "books", "contacts", "inventory", "blog"];
const ROWS = [["plain", "haiku"], ["seeded", "haiku"], ["plain", "opus"], ["seeded", "opus"]];
const ARCHIVE_WORKFLOW = "inventory_archive";
const CHECKS = ["acceptance", "workflows", "fits", "screenshots"];
/** judge.mjs's DEPS (spec.md § Decisions, "Fits the stack"), for a cell with no app, which is not judged. */
const DEPS = ["express", "zod", "drizzle-orm", "@electric-sql/pglite", "react", "panel-frame-ui"];
/** A plain app's artifacts leave out these folders, wherever they are, and database files. */
const SKIP_DIRS = new Set(["node_modules", "dist", "vendor"]);
const DB_FILE = /\.(db|sqlite|sqlite3|db-journal|db-wal|db-shm)$/i;
/** After the signal, how long an arm runner's tree gets before SIGKILL, and the judge (it waits for trial/stepper.mjs). */
const ARM_GRACE_MS = 2000;
const JUDGE_GRACE_MS = 3 * 60_000;
/** The most of a child's output kept in memory (its log under <PHASE4_RUNS>/logs/ gets all of it). */
const KEEP = 64 * 1024;
const EPSILON = 1e-9;
const USAGE = "usage: node trial/phase4/driver.mjs [--jobs N] [--only <cell>...] [--rejudge <cell>...] | --status";

class Usage extends Error {}

const inside = (root, p) => {
  const rel = relative(root, p);
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
};
const isFolder = (p) => { try { return statSync(p).isDirectory(); } catch (e) { if (e.code === "ENOENT" || e.code === "ENOTDIR") return false; throw e; } };
const isFile = (p) => { try { return statSync(p).isFile(); } catch (e) { if (e.code === "ENOENT" || e.code === "ENOTDIR") return false; throw e; } };
/** Text on the terminal: every control character but newline shown as \xNN. */
const printable = (t) => String(t).replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, "0")}`);
const lastLine = (text) => String(text).split("\n").map((l) => l.trimEnd()).filter(Boolean).at(-1) ?? "";
const usd = (n) => `$${n.toFixed(2)}`;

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

/** Writes text to p through a temporary file, so a reader never sees half of it. */
function writeAtomic(p, text) {
  mkdirSync(dirname(p), { recursive: true });
  const tmp = `${p}.${process.pid}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, p);
}

// ── Cells ─────────────────────────────────────────────────────────────────────

/** Folders under targets/ holding a target.json and a workflows/ folder (spec.md § Interfaces). */
export function wiredTargets() {
  return readdirSync(TARGETS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(TARGETS_DIR, d.name, "target.json")) && existsSync(join(TARGETS_DIR, d.name, "workflows")))
    .map((d) => d.name).sort();
}

/** spec.md Story 5's start order over the given targets. */
export function startOrder(targets) {
  const first = FIRST_TARGETS.filter((t) => targets.includes(t));
  const rest = targets.filter((t) => !FIRST_TARGETS.includes(t)).sort();
  return [...first, ...rest].flatMap((t) => ROWS.map(([arm, model]) => `${arm}-${model}-${t}`));
}

const ORDER = startOrder(wiredTargets());
const CELLS = [...ORDER].sort();
const PARTS = new Map(startOrder(wiredTargets()).map((cell) => {
  const [arm, model, ...rest] = cell.split("-");
  return [cell, { arm, model, target: rest.join("-") }];
}));
const partsOf = (cell) => PARTS.get(cell);
const capOf = (cell) => { const p = partsOf(cell); return CELL_CAP[p.arm][p.model]; };

// ── outOfCoverage (spec.md § Interfaces) ──────────────────────────────────────

/**
 * The inventory cell's out-of-coverage handling, from observable fields only: `run` is the cell's run.json (null for
 * a budget_stop cell), `spec` the parsed spec its `spec` names (or null), `workflows` the judged workflows check (or
 * null). Null for every target but inventory. `handling` is the first of the ordered rule that holds.
 */
export function outOfCoverage({ target, arm, status, run, spec, workflows }) {
  if (target !== "inventory") return null;
  const seeded = arm === "seeded";
  const hooks = [];
  const actions = [];
  let archivedField = false;
  const resources = seeded && spec && Array.isArray(spec.resources) ? spec.resources : [];
  for (const r of resources) {
    if (!r || typeof r !== "object") continue;
    for (const h of Array.isArray(r.hooks) ? r.hooks : []) if (typeof h === "string" && !hooks.includes(h)) hooks.push(h);
    for (const a of Array.isArray(r.actions) ? r.actions : []) {
      const name = a && typeof a === "object" ? a.name : null;
      if (typeof name === "string" && !actions.includes(name)) actions.push(name);
    }
    for (const f of Array.isArray(r.fields) ? r.fields : []) {
      if (f && typeof f.name === "string" && f.name.toLowerCase().includes("archiv")) archivedField = true;
    }
  }
  const customWritten = seeded && Array.isArray(run?.custom) && run.custom.some((c) => c && c.written === true);
  const archiveWorkflowPassed = Array.isArray(workflows?.results)
    && workflows.results.some((w) => w && w.workflow === ARCHIVE_WORKFLOW && w.passed === true);
  const declared = hooks.length + actions.length > 0;
  let handling;
  if (status === "budget_stop") handling = "not run";
  else if (arm === "plain") handling = "plain";
  else if (archiveWorkflowPassed) handling = "implemented";
  else if (!run || run.app === null || run.app === undefined) handling = "no app";
  else if (declared && customWritten) handling = "declared, not working";
  else if (declared) handling = "stub only";
  else if (archivedField) handling = "approximated";
  else handling = "dropped";
  return { handling, declared: { hooks, actions }, archivedField, customWritten, archiveWorkflowPassed };
}

// ── Arguments and settings ────────────────────────────────────────────────────

function parseArgs(argv) {
  const o = { jobs: DEFAULT_JOBS, jobsGiven: false, only: null, rejudge: null, status: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--status") {
      if (o.status) throw new Usage(`--status given twice\n${USAGE}`);
      o.status = true;
    } else if (a === "--jobs") {
      const v = argv[++i];
      if (o.jobsGiven) throw new Usage(`--jobs given twice\n${USAGE}`);
      if (v === undefined || !/^[1-9]\d{0,2}$/.test(v)) throw new Usage(`--jobs needs a whole number from 1 to 999, got ${JSON.stringify(v ?? "")}\n${USAGE}`);
      o.jobs = Number(v);
      o.jobsGiven = true;
    } else if (a === "--only" || a === "--rejudge") {
      const key = a.slice(2);
      if (o[key]) throw new Usage(`${a} given twice; list its cells after one ${a}\n${USAGE}`);
      const list = [];
      while (i + 1 < argv.length && !argv[i + 1].startsWith("--")) list.push(argv[++i]);
      if (!list.length) throw new Usage(`${a} needs at least one cell\n${USAGE}`);
      for (const cell of list) if (!PARTS.has(cell)) throw new Usage(`${a}: unknown cell ${JSON.stringify(cell)}; cells are <arm>-<model>-<target>, e.g. ${ORDER[0]}`);
      o[key] = [...new Set(list)];
    } else {
      throw new Usage(`unknown argument ${JSON.stringify(a)} (there is no flag that reruns an arm; --rejudge is the only re-run)\n${USAGE}`);
    }
  }
  if (o.only && o.rejudge) throw new Usage(`--only and --rejudge do not go together: --rejudge runs only its own cells\n${USAGE}`);
  if (o.status && (o.only || o.rejudge || o.jobsGiven)) throw new Usage(`--status takes no other flag\n${USAGE}`);
  return o;
}

function settings(env = process.env) {
  const runs = resolve(env.PHASE4_RUNS || DEFAULT_RUNS);
  const repoReal = realpathSync(REPO);
  if (inside(repoReal, realPathOf(runs))) throw new Usage(`refusing PHASE4_RUNS ${runs}: its real path ${realPathOf(runs)} is inside the repo ${repoReal}`);
  const results = resolve(env.PHASE4_RESULTS || DEFAULT_RESULTS);
  let limit = DEFAULT_LIMIT;
  const raw = env.PHASE4_MAX_TOTAL_USD;
  if (raw !== undefined) {
    limit = Number(raw);
    if (raw.trim() === "" || !Number.isFinite(limit) || limit < 0) throw new Usage(`PHASE4_MAX_TOTAL_USD must be a number of dollars, 0 or more; got ${JSON.stringify(raw)}`);
  }
  return { runs, results, limit };
}

// ── Files: run.json, results, the ledger ──────────────────────────────────────

const cellDir = (s, cell) => { const p = partsOf(cell); return join(s.runs, p.arm, p.target, p.model); };
const runPath = (s, cell) => join(cellDir(s, cell), "run.json");
const judgeDir = (s, cell) => join(cellDir(s, cell), "judge");
const resultPath = (s, cell) => join(s.results, "runs", `${cell}.json`);

/** A cell's run.json, or null when there is none; throws Usage when it cannot be counted (exit 2, never undercount). */
function readRun(s, cell) {
  const p = runPath(s, cell);
  if (!existsSync(p)) return null;
  let run;
  try {
    run = JSON.parse(readFileSync(p, "utf8"));
  } catch (e) {
    throw new Usage(`${p} is not valid JSON (${e.message}); the driver cannot count its spend. Fix it by hand; the driver never deletes a run.json`);
  }
  const bad = !run || typeof run !== "object" || Array.isArray(run) ? "it is not an object"
    : typeof run.startedAt !== "string" || Number.isNaN(Date.parse(run.startedAt)) ? "startedAt is not an ISO time"
      : typeof run.costUsd !== "number" || !Number.isFinite(run.costUsd) || run.costUsd < 0 ? "costUsd is not a number of dollars"
        : typeof run.costEstimated !== "boolean" ? "costEstimated is not true or false" : null;
  if (bad) throw new Usage(`${p}: ${bad}; the driver cannot count its spend. Fix it by hand; the driver never deletes a run.json`);
  return run;
}

/** A cell's result, or null when there is none or it is not valid (not JSON, not an object, another cell's, no status). */
function readResult(s, cell) {
  let r;
  try {
    r = JSON.parse(readFileSync(resultPath(s, cell), "utf8"));
  } catch (e) {
    if (e.code === "ENOENT" || e instanceof SyntaxError) return null;
    throw e;
  }
  if (!r || typeof r !== "object" || Array.isArray(r) || r.cell !== cell || typeof r.status !== "string" || r.status === "") return null;
  return r;
}

function writeResult(s, result) {
  writeAtomic(resultPath(s, result.cell), JSON.stringify(result, null, 2) + "\n");
}

/** Rewrites all-runs.json from the valid results, sorted by cell, when that changes it. */
function writeAllRuns(s) {
  const all = CELLS.map((c) => readResult(s, c)).filter(Boolean);
  const text = JSON.stringify(all, null, 2) + "\n";
  const p = join(s.results, "all-runs.json");
  if (existsSync(p) && readFileSync(p, "utf8") === text) return;
  writeAtomic(p, text);
}

/** The append-only spend ledger (spec.md § Interfaces). Throws Usage, naming the line, when a line is not valid. */
class Ledger {
  constructor(path) {
    this.path = path;
    this.lines = [];
    if (!existsSync(path)) return;
    readFileSync(path, "utf8").split("\n").forEach((text, i) => {
      if (text.trim() === "") return;
      const why = Ledger.problem(text);
      if (why) throw new Usage(`${path} line ${i + 1} is not valid (${why}): ${printable(text.slice(0, 300))}\nThe driver will not start: it could undercount the spend. Fix the line by hand.`);
      this.lines.push(JSON.parse(text));
    });
  }

  static problem(text) {
    let l;
    try { l = JSON.parse(text); } catch { return "not JSON"; }
    if (!l || typeof l !== "object" || Array.isArray(l)) return "not an object";
    if (typeof l.cell !== "string" || l.cell === "") return "no cell";
    if (typeof l.startedAt !== "string" || Number.isNaN(Date.parse(l.startedAt))) return "no startedAt time";
    if (typeof l.costUsd !== "number" || !Number.isFinite(l.costUsd) || l.costUsd < 0) return "costUsd is not a number of dollars";
    if (typeof l.costEstimated !== "boolean") return "costEstimated is not true or false";
    if (typeof l.time !== "string" || Number.isNaN(Date.parse(l.time))) return "no time";
    return null;
  }

  has(cell, startedAt) { return this.lines.some((l) => l.cell === cell && l.startedAt === startedAt); }

  sum() { return this.lines.reduce((a, l) => a + l.costUsd, 0); }

  append({ cell, startedAt, costUsd, costEstimated }) {
    const line = { cell, startedAt, costUsd, costEstimated, time: new Date().toISOString() };
    mkdirSync(dirname(this.path), { recursive: true });
    appendFileSync(this.path, JSON.stringify(line) + "\n");
    this.lines.push(line);
  }
}

// ── Children and signals ──────────────────────────────────────────────────────

/** Running children: { proc, kind: "arm" | "judge", closed }. Each runs in its own process group. */
const children = new Set();
let stopping = null; // the signal that stops the run

/** The pids of every live descendant of pid, read from /proc; a pid whose stat cannot be read is skipped. */
function descendants(pid) {
  let names;
  try { names = readdirSync("/proc"); } catch (e) { if (e.code === "ENOENT") return []; throw e; }
  const kids = new Map();
  for (const n of names) {
    if (!/^\d+$/.test(n)) continue;
    let stat;
    // It ended between readdir and read (ENOENT, ESRCH), or /proc hides it (EACCES under hidepid): not ours to kill.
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

/** Sends sig to each pid and to the process group it leads; one that is gone already is fine. */
function signalAll(pids, sig) {
  for (const pid of pids) {
    for (const target of [-pid, pid]) {
      try { process.kill(target, sig); } catch (e) { if (e.code !== "ESRCH") console.error(`driver: kill ${sig} ${target}: ${e.message}`); }
    }
  }
}

/**
 * Stops a child. The judge gets the signal (it forwards it to trial/stepper.mjs, which removes what it installed, and
 * exits) and its tree SIGKILL only after JUDGE_GRACE_MS. An arm runner does not clean up after itself (its CLI runs
 * detached), so its whole tree, found while it is still alive, gets the signal and SIGKILL ARM_GRACE_MS later.
 */
function stopChild(c, sig) {
  const tree = [c.proc.pid, ...descendants(c.proc.pid)];
  if (c.kind === "judge") {
    try { c.proc.kill(sig); } catch (e) { if (e.code !== "ESRCH") console.error(`driver: kill ${sig} the judge: ${e.message}`); }
    const timer = setTimeout(() => signalAll([c.proc.pid, ...descendants(c.proc.pid)], "SIGKILL"), JUDGE_GRACE_MS);
    c.closed.then(() => clearTimeout(timer));
    return;
  }
  signalAll(tree, sig);
  // Not unref'd: the driver stays until this has run, so a process that ignores sig (a namespace's init) still dies.
  setTimeout(() => signalAll(tree, "SIGKILL"), ARM_GRACE_MS);
}

function onSignal(sig) {
  if (stopping) return;
  stopping = sig;
  console.error(`\n${sig}: stopping; waiting for ${children.size} running child process(es)`);
  for (const c of [...children]) stopChild(c, sig);
}

/** The environment a child gets: ours (the arms' CLI signs in through it; the judge allowlists for its own children). */
function childEnv(s) {
  const env = { ...process.env, PHASE4_RUNS: s.runs };
  delete env.NODE_TEST_CONTEXT;
  return env;
}

/**
 * Starts `node <args>` in its own process group, its output in logFile; resolves with { code, signal, output (the last
 * KEEP characters), error }. Nothing starts once the run is stopping.
 */
function startChild(args, { env, logFile, kind }) {
  return new Promise((done) => {
    if (stopping) { done({ code: null, signal: null, output: "", error: "stopped by a signal", notStarted: true }); return; }
    mkdirSync(dirname(logFile), { recursive: true });
    const log = createWriteStream(logFile);
    let output = "";
    const take = (d) => {
      log.write(d);
      output += d;
      if (output.length > 2 * KEEP) output = output.slice(-KEEP);
    };
    const proc = spawn(process.execPath, args, { cwd: REPO, env, stdio: ["ignore", "pipe", "pipe"], detached: true });
    let close;
    const c = { proc, kind, closed: new Promise((r) => { close = r; }) };
    children.add(c);
    proc.stdout.on("data", take);
    proc.stderr.on("data", take);
    let finished = false;
    const finish = (r) => {
      if (finished) return;
      finished = true;
      children.delete(c);
      close();
      log.end();
      done({ ...r, output: output.slice(-KEEP) });
    };
    proc.on("error", (e) => finish({ code: null, signal: null, error: e.message }));
    proc.on("close", (code, signal) => finish({ code, signal, error: null }));
  });
}

const how = (r) => r.error ?? (r.code === null ? `was killed by ${r.signal}` : `exited ${r.code}`);

// ── Results ───────────────────────────────────────────────────────────────────

/** The fields every result shares, for one the driver writes without a run.json (budget_stop, a crashed arm). */
function bareResult(cell, over) {
  const { arm, model, target } = partsOf(cell);
  return {
    cell, arm, model, modelId: MODELS[model], target, status: null, reason: null, infra: false, seconds: null, judgeSeconds: null,
    calls: 0, costUsd: 0, costEstimated: false, tokens: { input: null, output: null, cacheRead: null, cacheCreation: null },
    turns: null, retries: null, subtype: null, isError: null, startedAt: null,
    acceptance: null, workflows: null, fits: null, screenshots: null, outOfCoverage: null, ...over,
  };
}

function budgetStopResult(cell, reason) {
  const { arm, target } = partsOf(cell);
  return bareResult(cell, {
    status: "budget_stop", reason,
    outOfCoverage: outOfCoverage({ target, arm, status: "budget_stop", run: null, spec: null, workflows: null }),
  });
}

/** The pages of the target's reference ui-pages.json, rendered as judge.mjs renders it (for a cell with no app). */
function referencePages(target) {
  const tj = JSON.parse(readFileSync(join(TARGETS_DIR, target, "target.json"), "utf8"));
  const own = join(TARGETS_DIR, target, "spec.json");
  const specFile = existsSync(own) ? own : join(REPO, tj.spec);
  const require = createRequire(import.meta.url);
  const { buildApiModel } = require(join(REPO, "dist", "http", "generate.js"));
  const { renderWeb } = require(join(REPO, "dist", "web", "render.js"));
  const files = renderWeb(buildApiModel(JSON.parse(readFileSync(specFile, "utf8"))), target);
  return JSON.parse(files.get("ui-pages.json")).pages;
}

/** spec.md § Interfaces: a run.json whose app is null is not judged; every check fails "no app". */
function noAppChecks(target) {
  const why = "no app";
  const wfs = readdirSync(join(TARGETS_DIR, target, "workflows")).filter((f) => f.endsWith(".json")).sort().map((f) => f.replace(/\.json$/, ""));
  const step = () => ({ ok: false, reason: why });
  return {
    infra: false, judgeSeconds: 0, reason: why,
    acceptance: { ok: false, ran: false, pass: 0, fail: 0, reason: why },
    workflows: { ok: false, ran: false, passed: 0, failed: wfs.length, results: wfs.map((w) => ({ workflow: w, passed: false, reason: why })), reason: why },
    fits: { ok: false, ran: false, missingDeps: [...DEPS], typecheck: step(), test: step(), build: step(), reason: why },
    screenshots: { ok: false, ran: false, taken: 0, expected: 2 * referencePages(target).length, files: [], reason: why },
  };
}

/** A parsed judge.json with the four checks, or null. */
function readJudge(p) {
  let j;
  try { j = JSON.parse(readFileSync(p, "utf8")); } catch (e) { if (e.code === "ENOENT" || e instanceof SyntaxError) return null; throw e; }
  if (!j || typeof j !== "object" || typeof j.infra !== "boolean") return null;
  for (const k of CHECKS) if (!j[k] || typeof j[k] !== "object") return null;
  return j;
}

/** The parsed spec a seeded run.json names, or null when it names none or it cannot be read. */
function readSpec(p) {
  if (typeof p !== "string" || !isFile(p)) return null;
  try { return JSON.parse(readFileSync(p, "utf8")); } catch (e) { if (e instanceof SyntaxError) return null; throw e; }
}

/**
 * The driver's reason: a judge that crashed or could not run (infra) first, since only --rejudge fixes it, naming the
 * check that did not run; else the arm's reason when it did not end ok; else the judge's first failing check.
 */
function reasonOf(run, judged, arm) {
  if (judged.crash) return judged.crash;
  if (judged.infra) {
    const notRun = CHECKS.map((k) => judged[k]).find((c) => c && c.ran === false && c.reason);
    return notRun ? notRun.reason : judged.reason || "the judge could not run";
  }
  if (run.status !== "ok") return run.reason || `the ${arm} run ended ${run.status}`;
  if (judged.reason) return judged.reason;
  const failing = CHECKS.map((k) => judged[k]).find((c) => c && !c.ok);
  return failing ? failing.reason || "a check failed" : "all checks passed";
}

/** Copies the judged PNGs to <PHASE4_RESULTS>/screenshots/<cell>/ (made only for one or more) and lists them relative. */
function copyScreenshots(s, cell, shots, out) {
  const dest = join(s.results, "screenshots", cell);
  rmSync(dest, { recursive: true, force: true });
  if (!shots) return shots;
  const from = join(out, "screenshots");
  const files = [];
  for (const f of Array.isArray(shots.files) ? shots.files : []) {
    if (typeof f !== "string" || !f.endsWith(".png")) continue;
    const src = resolve(f);
    if (!inside(from, src) || !isFile(src)) continue;
    mkdirSync(dest, { recursive: true });
    copyFileSync(src, join(dest, basename(src)));
    files.push(`screenshots/${cell}/${basename(src)}`);
  }
  return { ...shots, files };
}

/** Every regular file under src, without SKIP_DIRS, PGlite/Postgres data folders (PG_VERSION) and database files. */
function copyApp(src, dest) {
  for (const e of readdirSync(src, { withFileTypes: true })) {
    const from = join(src, e.name);
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name) || existsSync(join(from, "PG_VERSION"))) continue;
      copyApp(from, join(dest, e.name));
    } else if (e.isFile() && !DB_FILE.test(e.name)) {
      mkdirSync(dest, { recursive: true });
      copyFileSync(from, join(dest, e.name));
    }
  }
}

/** <PHASE4_RESULTS>/artifacts/<cell>/: seeded, the spec (spec.json) and the custom files; plain, the app's source. */
function copyArtifacts(s, cell, run) {
  const dest = join(s.results, "artifacts", cell);
  rmSync(dest, { recursive: true, force: true });
  if (!run) return;
  const { arm } = partsOf(cell);
  if (arm === "seeded") {
    if (typeof run.spec === "string" && isFile(run.spec)) {
      mkdirSync(dest, { recursive: true });
      copyFileSync(run.spec, join(dest, "spec.json"));
    }
    if (typeof run.app !== "string") return;
    for (const c of Array.isArray(run.custom) ? run.custom : []) {
      if (!c || typeof c.path !== "string" || isAbsolute(c.path)) continue;
      const src = resolve(run.app, c.path);
      if (!inside(resolve(run.app), src) || !isFile(src)) continue;
      mkdirSync(dirname(join(dest, c.path)), { recursive: true });
      copyFileSync(src, join(dest, c.path));
    }
  } else if (typeof run.app === "string" && isFolder(run.app) && !lstatSync(run.app).isSymbolicLink()) {
    copyApp(run.app, dest);
  }
}

/** The result for a judged cell (spec.md § Interfaces): run.json without app, the judged fields, cell, reason, outOfCoverage. */
function merge(cell, run, judged) {
  const { arm, model, target } = partsOf(cell);
  const result = {
    cell, arm, model, modelId: run.modelId ?? MODELS[model], target, status: run.status, reason: "", infra: judged.infra,
    seconds: run.seconds, judgeSeconds: judged.judgeSeconds, calls: run.calls, costUsd: run.costUsd, costEstimated: run.costEstimated,
    tokens: run.tokens, turns: run.turns, retries: run.retries, subtype: run.subtype, isError: run.isError, startedAt: run.startedAt,
  };
  for (const [k, v] of Object.entries(run)) if (k !== "app" && !(k in result)) result[k] = v;
  for (const k of CHECKS) result[k] = judged[k];
  result.outOfCoverage = outOfCoverage({ target, arm, status: run.status, run, spec: readSpec(run.spec), workflows: judged.workflows });
  result.reason = reasonOf(run, judged, arm);
  return result;
}

function publish(s, result) {
  writeResult(s, result);
  writeAllRuns(s);
  console.log(`${result.cell}: ${printable(result.reason)}`);
}

// ── The run ───────────────────────────────────────────────────────────────────

async function drive(s, opts) {
  const ledger = new Ledger(join(s.runs, "spend.jsonl"));
  const runs = new Map(CELLS.map((c) => [c, readRun(s, c)]));
  for (const cell of opts.rejudge ?? []) {
    if (!runs.get(cell)) throw new Usage(`--rejudge ${cell}: it has no run.json (${runPath(s, cell)}), so it cannot be judged again without a model call`);
  }
  // Before any decision: every run.json gets a ledger line (a run made by hand, or one whose driver died first).
  for (const cell of ORDER) {
    const run = runs.get(cell);
    if (run && !ledger.has(cell, run.startedAt)) ledger.append({ cell, startedAt: run.startedAt, costUsd: run.costUsd, costEstimated: run.costEstimated });
  }
  for (const cell of opts.rejudge ?? []) {
    rmSync(resultPath(s, cell), { force: true });
    rmSync(judgeDir(s, cell), { recursive: true, force: true });
  }
  for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => onSignal(sig));

  const selected = opts.rejudge ?? opts.only;
  const armCells = [];
  const judgeFirst = [];
  for (const cell of ORDER) {
    if (selected && !selected.includes(cell)) continue;
    const res = readResult(s, cell);
    if (res && res.status !== "budget_stop") { console.log(`${cell}: skipped (result exists)`); continue; }
    if (runs.get(cell)) judgeFirst.push(cell);
    else armCells.push(cell);
  }
  console.log(`phase4: recorded spend ${usd(ledger.sum())} of the $${s.limit} limit; ${judgeFirst.length} cell(s) to judge, ${armCells.length} to run`);

  const env = childEnv(s);
  const logs = join(s.runs, "logs");
  let refusal = null;

  // One judge at a time, in the order cells are queued. An error is kept and thrown at the end, once the running
  // children are done, rather than left as an unhandled rejection that would end the driver with them running.
  let judging = Promise.resolve();
  let failure = null;
  const keep = (e) => { failure ??= e; };
  const queueJudge = (cell) => { judging = judging.then(() => (stopping ? null : judgeCell(cell))).catch(keep); };

  async function judgeCell(cell) {
    const { arm, target } = partsOf(cell);
    let run;
    try {
      run = readRun(s, cell);
    } catch (e) {
      if (!(e instanceof Usage)) throw e;
      run = null;
      console.error(e.message);
    }
    if (!run) {
      publish(s, bareResult(cell, { status: "arm_failed", infra: true, reason: `the run.json the judge needs could not be read (${runPath(s, cell)})`, calls: null }));
      return;
    }
    let judged;
    const out = judgeDir(s, cell);
    if (run.app === null || run.app === undefined) {
      judged = noAppChecks(target);
    } else {
      rmSync(join(out, "judge.json"), { force: true });
      const t0 = Date.now();
      const r = await startChild([JUDGE, "--arm", arm, "--target", target, "--app", String(run.app), "--out", out],
        { env, logFile: join(logs, `${cell}.judge.log`), kind: "judge" });
      if (stopping) return; // an interrupted judgement is not a result; the next run judges the cell again
      const said = lastLine(r.output);
      if (said) console.log(said);
      const j = r.code === 0 || r.code === 1 ? readJudge(join(out, "judge.json")) : null;
      judged = j ?? {
        crash: `the judge ${how(r)} without writing judge.json: ${said || "no output"}; see ${join(logs, `${cell}.judge.log`)}`,
        infra: true, judgeSeconds: Math.round((Date.now() - t0) / 1000), acceptance: null, workflows: null, fits: null, screenshots: null,
      };
    }
    judged = { ...judged, screenshots: copyScreenshots(s, cell, judged.screenshots, out) };
    copyArtifacts(s, cell, run);
    publish(s, merge(cell, run, judged));
  }

  /** One arm run; resolves once its spend is in the ledger and the cell is queued for the judge (or written). */
  async function runArm(cell) {
    const { arm, model, target } = partsOf(cell);
    const cap = capOf(cell);
    const startedAt = new Date().toISOString();
    const t0 = Date.now();
    const r = await startChild([RUNNER[arm], target, model], { env, logFile: join(logs, `${cell}.arm.log`), kind: "arm" });
    if (r.notStarted) return;
    const said = lastLine(r.output);
    if (said) console.log(said);
    let run = null;
    let unreadable = null;
    try {
      run = readRun(s, cell);
    } catch (e) {
      if (!(e instanceof Usage)) throw e;
      unreadable = e.message;
      console.error(unreadable);
    }
    if (run) {
      if (!ledger.has(cell, run.startedAt)) ledger.append({ cell, startedAt: run.startedAt, costUsd: run.costUsd, costEstimated: run.costEstimated });
      if (!stopping) queueJudge(cell);
      return;
    }
    if (r.code === 2 && !stopping && !unreadable) {
      // The runners exit 2 only for usage or a refused PHASE4_RUNS, before any model call: nothing to count, and every
      // later cell would be refused the same way.
      refusal = `${cell}: the ${arm} runner refused (exit 2): ${said || "no output"}; see ${join(logs, `${cell}.arm.log`)}`;
      return;
    }
    // No run.json: whatever it spent is unknown, so it counts at its cell cap.
    ledger.append({ cell, startedAt, costUsd: cap, costEstimated: true });
    if (stopping) return; // interrupted: no result, so the next run redoes the cell
    publish(s, bareResult(cell, {
      status: "arm_failed", infra: true, calls: null, costUsd: cap, costEstimated: true, startedAt,
      seconds: Math.round((Date.now() - t0) / 100) / 10,
      reason: unreadable
        ? `the ${arm} runner ${how(r)} and its run.json cannot be counted: ${unreadable.split("\n")[0]}; counted at its cell cap ${usd(cap)}`
        : `the ${arm} runner ${how(r)} without writing run.json: ${said || "no output"}; counted at its cell cap ${usd(cap)}; see ${join(logs, `${cell}.arm.log`)}`,
      outOfCoverage: outOfCoverage({ target, arm, status: "arm_failed", run: { app: null, custom: [] }, spec: null, workflows: null }),
    }));
  }

  for (const cell of judgeFirst) queueJudge(cell);

  const running = new Map(); // cell -> { cap, done }
  for (let i = 0; i < armCells.length && !stopping && !refusal;) {
    const cell = armCells[i];
    const cap = capOf(cell);
    const recorded = ledger.sum();
    const reserved = [...running.values()].reduce((a, r) => a + r.cap, 0);
    if (running.size < opts.jobs && recorded + reserved + cap <= s.limit + EPSILON) {
      console.log(`start ${cell}: ${usd(recorded)} recorded + ${usd(reserved)} reserved + ${usd(cap)} cap <= $${s.limit} limit`);
      const done = runArm(cell).catch(keep).finally(() => running.delete(cell));
      running.set(cell, { cap, done });
      i++;
      continue;
    }
    if (running.size) {
      await Promise.race([...running.values()].map((r) => r.done));
      continue;
    }
    // Nothing runs and it still does not fit: it and every later cell that needs an arm stop here.
    const why = `${usd(recorded)} recorded + ${usd(0)} reserved + ${usd(cap)} cap > $${s.limit} limit`;
    publish(s, budgetStopResult(cell, `budget stop: ${why}`));
    for (const later of armCells.slice(i + 1)) {
      publish(s, budgetStopResult(later, `budget stop: an earlier cell in the start order, ${cell}, did not fit (${why})`));
    }
    break;
  }
  await Promise.all([...running.values()].map((r) => r.done));
  await judging;
  if (failure) throw failure;
  if (!stopping) writeAllRuns(s);
  if (refusal) console.error(refusal);
  return refusal ? 2 : null;
}

const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };

/**
 * One driver at a time per PHASE4_RUNS (<PHASE4_RUNS>/driver.lock holds its pid): two would start the same cells and
 * pay for them twice. A lock whose pid is gone is a driver that died, and is taken over. Returns the release.
 */
function lock(s) {
  const p = join(s.runs, "driver.lock");
  mkdirSync(s.runs, { recursive: true });
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      writeFileSync(p, `${process.pid}\n`, { flag: "wx" });
      return () => rmSync(p, { force: true });
    } catch (e) {
      if (e.code !== "EEXIST") throw e;
    }
    const pid = Number(readFileSync(p, "utf8").trim());
    if (Number.isInteger(pid) && pid > 0 && pid !== process.pid && alive(pid)) {
      throw new Usage(`another driver (pid ${pid}) is running on ${s.runs}; wait for it to end, or remove ${p} if that pid is not a driver`);
    }
    rmSync(p, { force: true });
  }
  throw new Usage(`could not take ${p}`);
}

function count(s) {
  return CELLS.filter((c) => readResult(s, c)).length;
}

async function main(argv) {
  const opts = parseArgs(argv);
  const s = settings();
  if (opts.status) {
    for (const cell of ORDER) {
      const r = readResult(s, cell);
      console.log(`${cell}: ${r ? printable(r.reason ?? r.status) : "no result"}`);
    }
  }
  let code = null;
  if (!opts.status) {
    const release = lock(s);
    try {
      code = await drive(s, opts);
    } finally {
      release();
    }
  }
  const n = count(s);
  console.log(`phase4: ${n} of ${CELLS.length} cells have a result`);
  if (stopping) return stopping === "SIGINT" ? 130 : 143;
  if (code !== null) return code;
  return n === CELLS.length ? 0 : 1;
}

if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(
    (code) => { process.exitCode = code; },
    (e) => {
      if (e instanceof Usage) { console.error(e.message); process.exitCode = 2; return; }
      console.error(`driver: ${e instanceof Error ? e.stack : e}`);
      for (const c of [...children]) stopChild(c, "SIGTERM");
      process.exitCode = 1;
    },
  );
}
