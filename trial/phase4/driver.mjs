#!/usr/bin/env node
// The phase 4 driver (spec.md Story 5): runs every cell <arm>-<model>-<target> (arms plain and seeded, models haiku
// and opus, the wired targets), resumably, and merges each cell's run.json and judge.json into
// <PHASE4_RESULTS>/runs/<cell>.json and <PHASE4_RESULTS>/all-runs.json.
//
// usage: node trial/phase4/driver.mjs [--jobs N] [--runs N] [--only <cell>...] [--rejudge <cell>...]
//        node trial/phase4/driver.mjs --status
//        node trial/phase4/driver.mjs --validate
//
// --runs N (WP2.8, bigger trial): runs the whole matrix N times, one after the other, each as its own driver process with
// PHASE4_RUNS=<PHASE4_RUNS>/run<k> and PHASE4_RESULTS=<PHASE4_RESULTS>/run<k> (k = 1..N), so a cell's three results never
// overwrite each other. The spend cap is global: run k gets PHASE4_MAX_TOTAL_USD minus what runs 1..k-1 spent (their
// spend.jsonl) minus PHASE4_SPENT_EXTRA (spend that is not the driver's: reference specs, design judging). Every run's
// ledger lines are also appended to <PHASE4_RESULTS>/ledger.jsonl with the run's number. A run that exits 2 stops the loop.
// --only and --rejudge are passed on to every run. Not allowed with --status or --validate.
//
// --validate (spec.md Story 5; alone, no lock, no spend): per wired target in the start order, `node <PHASE4_STEPPER_MJS
// or trial/stepper.mjs> validate --spec <its reference spec> --name <t> <its workflows>`, with judge.mjs's allowlisted
// child environment plus STEPPER_DIR and STEPPER_PYTHON. Prints "<t>: <V> valid, <I> invalid" with each invalid
// workflow and its lines indented under it, then "validate: <N> workflows valid, <I> invalid"; exit 0 when all are
// valid, 1 when any is not, 2 when the stepper could not validate. Every run that may start an arm (not --status, not
// --rejudge) does the same first, under the lock and before anything is counted, and exits 2 unless all are valid.
//
// Per cell, in the start order (targets todo, books, contacts, inventory, blog, then any other wired target by name;
// within a target plain-haiku, seeded-haiku, plain-opus, seeded-opus): a valid result file that is not budget_stop is
// skipped; a run.json under PHASE4_RUNS is judged with no model call; else the arm runs (run-plain.mjs or
// run-seeded.mjs) and is then judged (judge.mjs, one at a time). At most --jobs N (default 3) arm runs at once. Before
// each arm run the driver re-reads driver.lock: when another pid holds it, it starts no further arm run, waits for the
// running ones, prints "driver.lock now holds pid <p>; stopped starting cells" on stderr and exits 1. A child whose log
// cannot be written is stopped, and its run fails with "could not write its log <file>: <message>".
//
// Spend (spec.md § Interfaces): an append-only ledger, <PHASE4_RUNS>/spend.jsonl, one line per finished arm run
// {cell, startedAt, costUsd, costEstimated, time}; an arm run that left no run.json is counted at its cell cap,
// estimated. Before any decision every run.json without a line gets one. An arm run starts only when the ledger's sum
// + the cell caps of the running arm runs + its own cell cap <= PHASE4_MAX_TOTAL_USD (default 25); a cell that does
// not fit waits while others run, and once nothing runs it and every later cell needing an arm get budget_stop.
//
// --rejudge deletes only the named cells' results and judge output (never run.json) and judges them again, with no
// model call; it refuses (exit 2) a cell with no run.json. No flag reruns an arm, and the driver never deletes a
// run.json. --status is read-only. SIGINT/SIGTERM/SIGHUP go to the children (the judge gets SIGINT or SIGTERM, forwards
// it to trial/stepper.mjs and waits; an arm runner's process tree is killed), the driver waits for them, and an
// interrupted cell gets no result. One driver at a time per PHASE4_RUNS (<PHASE4_RUNS>/driver.lock). Children's output
// is kept in <PHASE4_RUNS>/logs/.
//
// A driver can also die with no chance to stop its children (SIGKILL, the OOM killer); its arm runners run detached and
// go on. So before each arm run the driver writes <PHASE4_RUNS>/running/<cell>.json (the cell, startedAt, the runner's
// pid and the live pids of its tree with their start times, kept current while it runs) and removes it only once the
// run is in the ledger. A driver that finds such a marker refuses to start (exit 2) while any of those processes lives,
// since that run's spend is not known yet; once they are gone, a run.json gets its ledger line as any other does, and no
// run.json means the run is counted at its cell cap, estimated, and the cell gets an arm_failed result (never re-run).
// A marker whose pid is null says its runner may never have started, and that deleting the cell's result file lets the
// cell run again.
//
// Prints "<cell>: <reason>" per cell and, last, "phase4: <N> of <4 x the wired targets> cells have a result". Exit 0
// only when every cell
// has a result; 2 for usage, an invalid ledger line or run.json, an arm run of a dead driver still running, or an arm
// runner that refused (exit 2); 130/143/129 after SIGINT/SIGTERM/SIGHUP; else 1.
import { spawn } from "node:child_process";
import {
  appendFileSync, copyFileSync, createWriteStream, existsSync, linkSync, lstatSync, mkdirSync, readdirSync, readFileSync,
  realpathSync, renameSync, rmSync, statSync, writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CELL_CAP, MODELS } from "./claude.mjs";
import { notJudged, readTarget } from "./judge.mjs";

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
/** spec.md § Interfaces: the targets whose rules live in the backend, and the workflow that tests each one's rule. */
export const RULE_WORKFLOWS = Object.freeze({
  inventory: "inventory_archive", booking: "booking_overlaps", orders: "orders_stock", projects: "projects_workflow",
});
const CHECKS = ["acceptance", "workflows", "fits", "screenshots"];
/** A plain app's artifacts leave out these folders, wherever they are, and database files. */
const SKIP_DIRS = new Set(["node_modules", "dist", "vendor", ".venv", ".mypy_cache", ".pytest_cache", ".ruff_cache", "__pycache__"]);
const DB_FILE = /\.(db|sqlite|sqlite3|db-journal|db-wal|db-shm)$/i;
/** After the signal, how long an arm runner's tree gets before SIGKILL, and the judge (it waits for trial/stepper.mjs). */
const ARM_GRACE_MS = 2000;
const JUDGE_GRACE_MS = 3 * 60_000;
/** How often a running arm run's marker is brought up to date with the live processes of its tree. */
const MARKER_REFRESH_MS = 1000;
/** The exit code after each signal the driver stops on, and the signal its children get for it. */
const SIGNAL_EXIT = { SIGINT: 130, SIGTERM: 143, SIGHUP: 129 };
const CHILD_SIGNAL = { SIGINT: "SIGINT", SIGTERM: "SIGTERM", SIGHUP: "SIGTERM" };
/** The most of a child's output kept in memory (its log under <PHASE4_RUNS>/logs/ gets all of it). */
const KEEP = 64 * 1024;
const EPSILON = 1e-9;
const USAGE = "usage: node trial/phase4/driver.mjs [--jobs N] [--runs N] [--only <cell>...] [--rejudge <cell>...] | --status | --validate";
/**
 * judge.mjs's CHILD_ENV (spec.md § Interfaces, "Child environment"), plus the stepper's own two: the only variables of
 * ours `trial/stepper.mjs validate` gets.
 */
const VALIDATE_ENV = [
  "PATH", "HOME", "USER", "LANG", "LC_ALL", "TZ", "TERM", "TMPDIR", "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "http_proxy",
  "https_proxy", "no_proxy", "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "CURL_CA_BUNDLE", "REQUESTS_CA_BUNDLE", "npm_config_cache",
  "npm_config_https_proxy", "npm_config_noproxy", "NODE_OPTIONS", "STEPPER_DIR", "STEPPER_PYTHON",
];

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

/**
 * Folders under targets/ holding a target.json and a workflows/ folder (spec.md § Interfaces). PHASE4_TARGETS (names,
 * comma separated) keeps only those, so the bigger trial (WP2.8) can run its twelve held-out apps and not the fifteen
 * wired targets before them; a name that is not a wired target is a usage error.
 */
export function wiredTargets(env = process.env) {
  const only = (env.PHASE4_TARGETS ?? "").split(",").map((t) => t.trim()).filter(Boolean);
  const all = readdirSync(TARGETS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && only.length === 0 || only.includes(d.name))
    .filter((d) => d.isDirectory() && existsSync(join(TARGETS_DIR, d.name, "target.json")) && existsSync(join(TARGETS_DIR, d.name, "workflows")))
    .map((d) => d.name).sort();
  const unknown = only.filter((t) => !all.includes(t));
  if (unknown.length) throw new Error(`PHASE4_TARGETS names ${unknown.join(", ")}, which ${unknown.length === 1 ? "is" : "are"} not wired (no target.json and workflows/)`);
  return all;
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

/** trial/stepper.mjs's verdict on a failed workflow names its first step that did not pass (ticket 02's wording). */
const FIRST_STEP = /first: step (\d+) of (\d+) "(.*?)" \S+ \S+(?: \(|;|$)/;

/** { step, of, description } of the step a failed workflow's verdict names, or null when it names none. */
function stoppedAtOf(reason) {
  const m = typeof reason === "string" ? FIRST_STEP.exec(reason) : null;
  return m ? { step: Number(m[1]), of: Number(m[2]), description: m[3] } : null;
}

/**
 * A rule target's out-of-coverage handling, from observable fields only: `run` is the cell's run.json (null for a
 * budget_stop cell), `spec` the parsed spec its `spec` names (or null), `workflows` the judged workflows check (or
 * null). Null for a target not in RULE_WORKFLOWS. `stoppedAt` is the step the rule workflow failed at, read from its
 * verdict. `handling` is the first of the ordered rule that holds; "approximated" is inventory's alone, since it reads
 * an archived field.
 */
export function outOfCoverage({ target, arm, status, run, spec, workflows }) {
  if (!Object.hasOwn(RULE_WORKFLOWS, target)) return null;
  const ruleWorkflow = RULE_WORKFLOWS[target];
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
      if (target === "inventory" && f && typeof f.name === "string" && f.name.toLowerCase().includes("archiv")) archivedField = true;
    }
  }
  const customWritten = seeded && Array.isArray(run?.custom) && run.custom.some((c) => c && c.written === true);
  const rule = Array.isArray(workflows?.results) ? workflows.results.find((w) => w && w.workflow === ruleWorkflow) : undefined;
  const ruleWorkflowPassed = rule?.passed === true;
  const stoppedAt = rule && !ruleWorkflowPassed ? stoppedAtOf(rule.reason) : null;
  const declared = hooks.length + actions.length > 0;
  let handling;
  if (status === "budget_stop") handling = "not run";
  else if (arm === "plain") handling = "plain";
  else if (ruleWorkflowPassed) handling = "implemented";
  else if (!run || run.app === null || run.app === undefined) handling = "no app";
  else if (declared && customWritten) handling = stoppedAt ? `declared, failed at step ${stoppedAt.step} of ${stoppedAt.of}` : "declared, not working";
  else if (declared) handling = "stub only";
  else if (archivedField) handling = "approximated";
  else handling = "dropped";
  return { handling, declared: { hooks, actions }, archivedField, customWritten, ruleWorkflowPassed, stoppedAt };
}

// ── Arguments and settings ────────────────────────────────────────────────────

function parseArgs(argv) {
  const o = { jobs: DEFAULT_JOBS, jobsGiven: false, runs: 0, only: null, rejudge: null, status: false, validate: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--status") {
      if (o.status) throw new Usage(`--status given twice\n${USAGE}`);
      o.status = true;
    } else if (a === "--validate") {
      if (o.validate) throw new Usage(`--validate given twice\n${USAGE}`);
      o.validate = true;
    } else if (a === "--jobs") {
      const v = argv[++i];
      if (o.jobsGiven) throw new Usage(`--jobs given twice\n${USAGE}`);
      if (v === undefined || !/^[1-9]\d{0,2}$/.test(v)) throw new Usage(`--jobs needs a whole number from 1 to 999, got ${JSON.stringify(v ?? "")}\n${USAGE}`);
      o.jobs = Number(v);
      o.jobsGiven = true;
    } else if (a === "--runs") {
      const v = argv[++i];
      if (o.runs) throw new Usage(`--runs given twice\n${USAGE}`);
      if (v === undefined || !/^[1-9]$/.test(v)) throw new Usage(`--runs needs a whole number from 1 to 9, got ${JSON.stringify(v ?? "")}\n${USAGE}`);
      o.runs = Number(v);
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
  if (o.runs && (o.status || o.validate)) throw new Usage(`--runs takes neither --status nor --validate\n${USAGE}`);
  if (o.validate && (o.status || o.only || o.rejudge || o.jobsGiven)) throw new Usage(`--validate takes no other flag\n${USAGE}`);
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
  return readRunFile(runPath(s, cell));
}

/** The run.json at p, or null when there is none; throws Usage when it cannot be counted. */
function readRunFile(p) {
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

/**
 * Every run.json under PHASE4_RUNS, as the runners lay them out (<arm>/<target>/<model>/run.json), a cell the driver
 * does not run included: [cell, path] pairs, the wired cells in the start order, then the rest by name.
 */
function allRunFiles(s) {
  const found = [];
  for (const arm of Object.keys(RUNNER)) {
    const armDir = join(s.runs, arm);
    if (!isFolder(armDir)) continue;
    for (const t of readdirSync(armDir, { withFileTypes: true })) {
      if (!t.isDirectory()) continue;
      for (const m of readdirSync(join(armDir, t.name), { withFileTypes: true })) {
        const p = join(armDir, t.name, m.name, "run.json");
        if (m.isDirectory() && existsSync(p)) found.push([`${arm}-${m.name}-${t.name}`, p]);
      }
    }
  }
  const rank = (cell) => (ORDER.includes(cell) ? ORDER.indexOf(cell) : ORDER.length);
  return found.sort(([a], [b]) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0));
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
    // A last line with no newline after it (a hand edit) gets one before the next line, so the two never join.
    this.needsNewline = false;
    if (!existsSync(path)) return;
    const all = readFileSync(path, "utf8");
    this.needsNewline = all !== "" && !all.endsWith("\n");
    all.split("\n").forEach((text, i) => {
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
    appendFileSync(this.path, (this.needsNewline ? "\n" : "") + JSON.stringify(line) + "\n");
    this.needsNewline = false;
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

/**
 * A process's state, process group and start time from /proc/<pid>/stat (fields 3, 5 and 22; the start time, in clock
 * ticks since boot, with the pid names one process and never a later one given the same pid). Null when it cannot be
 * read, for any reason: the process is gone, or /proc hides it (EACCES under hidepid).
 */
function procStat(pid) {
  let stat;
  try { stat = readFileSync(`/proc/${pid}/stat`, "utf8"); } catch { return null; }
  const f = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
  return { state: f[0], pgrp: Number(f[2]), start: f[19] ?? null };
}

/** A zombie (Z) or a dead task (X) has stopped running, though kill(pid, 0) still finds it until it is reaped. */
const isRunning = (st) => st !== null && st.state !== "Z" && st.state !== "X";

/** The start time of a process that is still running, else null. */
function procStart(pid) {
  const st = procStat(pid);
  return isRunning(st) ? st.start : null;
}

/** The running processes of process group pgid, read from /proc (kill(-pgid, 0) would count its zombies too). */
function groupMembers(pgid) {
  let names;
  try { names = readdirSync("/proc"); } catch (e) { if (e.code === "ENOENT") return []; throw e; }
  return names.filter((n) => /^\d+$/.test(n)).map(Number).filter((pid) => {
    const st = procStat(pid);
    return isRunning(st) && st.pgrp === pgid;
  });
}

/** The pids of processes running `node <runner> <target> <model>`, read from /proc's command lines. */
function runnerPids(arm, target, model) {
  let names;
  try { names = readdirSync("/proc"); } catch (e) { if (e.code === "ENOENT") return []; throw e; }
  const found = [];
  for (const n of names) {
    if (!/^\d+$/.test(n)) continue;
    let argv;
    // Gone between readdir and read, or hidden: not a runner we can see, so not one we could wait for either.
    try { argv = readFileSync(`/proc/${n}/cmdline`, "utf8").split("\0"); } catch { continue; }
    if (argv[1] === RUNNER[arm] && argv[2] === target && argv[3] === model && isRunning(procStat(n))) found.push(Number(n));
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
function stopChild(c, stop) {
  const sig = CHILD_SIGNAL[stop];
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
 * KEEP characters), error }. onSpawn(proc) is called as soon as it is spawned. Nothing starts once the run is stopping.
 */
function startChild(args, { env, logFile, kind, onSpawn }) {
  return new Promise((done) => {
    if (stopping) { done({ code: null, signal: null, output: "", error: "stopped by a signal", notStarted: true }); return; }
    mkdirSync(dirname(logFile), { recursive: true });
    const log = createWriteStream(logFile);
    let output = "";
    let logError = null;
    const take = (d) => {
      if (logError === null) log.write(d);
      output += d;
      if (output.length > 2 * KEEP) output = output.slice(-KEEP);
    };
    const proc = spawn(process.execPath, args, { cwd: REPO, env, stdio: ["ignore", "pipe", "pipe"], detached: true });
    let close;
    const c = { proc, kind, closed: new Promise((r) => { close = r; }) };
    children.add(c);
    // A log that cannot be written (a folder in its place, EACCES, a full disk) stops the child, and its run fails
    // with why: the caller's own handling of a failed child records it.
    log.on("error", (e) => {
      if (logError !== null) return;
      logError = `could not write its log ${logFile}: ${e.message}`;
      console.error(`driver: ${logError}; stopping it`);
      if (!finished && proc.pid !== undefined) stopChild(c, "SIGTERM");
    });
    if (onSpawn && proc.pid !== undefined) onSpawn(proc);
    proc.stdout.on("data", take);
    proc.stderr.on("data", take);
    let finished = false;
    const finish = (r) => {
      if (finished) return;
      finished = true;
      children.delete(c);
      close();
      log.end();
      done({ ...r, ...(logError !== null ? { error: logError } : {}), output: output.slice(-KEEP) });
    };
    proc.on("error", (e) => finish({ code: null, signal: null, error: e.message }));
    proc.on("close", (code, signal) => finish({ code, signal, error: null }));
  });
}

const how = (r) => r.error ?? (r.code === null ? `was killed by ${r.signal}` : `exited ${r.code}`);

// ── Markers of running arm runs ───────────────────────────────────────────────

const markerDir = (s) => join(s.runs, "running");
const markerPath = (s, cell) => join(markerDir(s), `${cell}.json`);
const writeMarker = (s, m) => writeAtomic(markerPath(s, m.cell), JSON.stringify(m, null, 2) + "\n");

/** Brings a marker's pids up to date: the live processes of its runner's tree (the dead ones dropped), with start times. */
function trackTree(s, m) {
  const live = m.pids.filter((x) => procStart(x.pid) === x.start);
  for (const pid of descendants(m.pid)) {
    if (live.some((x) => x.pid === pid)) continue;
    const start = procStart(pid);
    if (start !== null) live.push({ pid, start });
  }
  const same = live.length === m.pids.length && live.every((x, i) => x.pid === m.pids[i].pid && x.start === m.pids[i].start);
  if (same) return;
  m.pids = live;
  try {
    writeMarker(s, m);
  } catch (e) {
    console.error(`driver: could not update ${markerPath(s, m.cell)} (${e.message}); it still names the runner's group ${m.pid}`);
  }
}

/** The markers in <PHASE4_RUNS>/running/; throws Usage for one that cannot be read, since it may stand for unrecorded spend. */
function readMarkers(s) {
  const dir = markerDir(s);
  if (!isFolder(dir)) return [];
  const out = [];
  for (const name of readdirSync(dir).filter((n) => n.endsWith(".json")).sort()) {
    const p = join(dir, name);
    let m;
    try { m = JSON.parse(readFileSync(p, "utf8")); } catch (e) {
      throw new Usage(`${p} is not valid JSON (${e.message}). It marks an arm run whose spend may not be in the ledger: check that cell's run and the ledger, then remove the file by hand`);
    }
    const bad = !m || typeof m !== "object" || Array.isArray(m) ? "it is not an object"
      : !PARTS.has(m.cell) || `${m.cell}.json` !== name ? "its cell is not a wired cell named like the file"
        : typeof m.startedAt !== "string" || Number.isNaN(Date.parse(m.startedAt)) ? "startedAt is not an ISO time"
          : !(m.pid === null || (Number.isInteger(m.pid) && m.pid > 0)) ? "pid is not a pid or null"
            : !Array.isArray(m.pids) ? "pids is not a list" : null;
    if (bad) throw new Usage(`${p}: ${bad}. It marks an arm run whose spend may not be in the ledger: check that cell's run and the ledger, then remove the file by hand`);
    out.push({ path: p, m: { ...m, ...partsOf(m.cell) } });
  }
  return out;
}

/**
 * What still runs of a marked arm run: its runner's process group, a recorded pid whose start time still matches, or,
 * when the marker never got the runner's pid, a process running that cell's runner. Empty when all of it is gone.
 */
function markerAlive(m) {
  const live = [];
  if (m.pid !== null && groupMembers(m.pid).length) live.push(`process group ${m.pid}`);
  for (const x of m.pids) {
    if (x && Number.isInteger(x.pid) && typeof x.start === "string" && procStart(x.pid) === x.start) live.push(`pid ${x.pid}`);
  }
  if (m.pid === null) for (const pid of runnerPids(m.arm, m.target, m.model)) live.push(`runner pid ${pid}`);
  return live;
}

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

/** A crashed arm run's result: no run.json, so it counts at its cell cap, estimated, and is not judged. */
function armFailedResult(cell, { startedAt, seconds, reason }) {
  const { arm, target } = partsOf(cell);
  const cap = capOf(cell);
  return bareResult(cell, {
    status: "arm_failed", infra: true, calls: null, costUsd: cap, costEstimated: true, startedAt, seconds, reason,
    outOfCoverage: outOfCoverage({ target, arm, status: "arm_failed", run: { app: null, custom: [] }, spec: null, workflows: null }),
  });
}

/** The pages of the reference ui-pages.json rendered from specFile, as judge.mjs renders it (for a cell with no app). */
function referencePages(specFile, name) {
  const require = createRequire(import.meta.url);
  const { buildApiModel } = require(join(REPO, "dist", "http", "generate.js"));
  const { renderWeb } = require(join(REPO, "dist", "web", "render.js"));
  const files = renderWeb(buildApiModel(JSON.parse(readFileSync(specFile, "utf8"))), name);
  return JSON.parse(files.get("ui-pages.json")).pages;
}

/** spec.md § Interfaces: a run.json whose app is null is not judged; every check fails "no app", as judge.mjs fails them. */
function noAppChecks(target) {
  const t = readTarget(target);
  return { infra: false, judgeSeconds: 0, reason: "no app", ...notJudged(t, 2 * referencePages(t.spec, target).length, "no app") };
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
 * The driver's reason (spec.md § Interfaces, and the ticket's order): the arm's reason when it did not end ok; else a
 * judge that crashed or could not run (infra), naming the check that did not run; else the judge's reason, or its first
 * failing check. When the arm did not end ok and the judge failed too, the judge's trouble follows the arm's reason,
 * since only --rejudge fixes it and the result's reason must say so.
 */
function reasonOf(run, judged, arm) {
  const notRun = CHECKS.map((k) => judged[k]).find((c) => c && c.ran === false && c.reason);
  const judgeTrouble = judged.crash ? judged.crash
    : judged.infra ? (notRun ? notRun.reason : judged.reason || "the judge could not run") : null;
  if (run.status !== "ok") {
    const own = run.reason || `the ${arm} run ended ${run.status}`;
    return judgeTrouble ? `${own}; ${judgeTrouble}` : own;
  }
  if (judgeTrouble) return judgeTrouble;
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
  if (judged.crash) result.crash = judged.crash;
  return result;
}

function publish(s, result) {
  writeResult(s, result);
  writeAllRuns(s);
  console.log(`${result.cell}: ${printable(result.reason)}`);
}

// ── Validation before spending (spec.md Story 5) ──────────────────────────────

/** `node <args>` with env; resolves { code, signal, stdout, output (stdout and stderr), error } once it ends. */
function runNode(args, env) {
  return new Promise((done) => {
    let stdout = "";
    let output = "";
    const proc = spawn(process.execPath, args, { cwd: REPO, env, stdio: ["ignore", "pipe", "pipe"] });
    proc.stdout.on("data", (d) => { stdout += d; output += d; });
    proc.stderr.on("data", (d) => { output += d; });
    proc.on("error", (e) => done({ code: null, signal: null, stdout, output, error: e.message }));
    proc.on("close", (code, signal) => done({ code, signal, stdout, output, error: null }));
  });
}

/**
 * trial/stepper.mjs validate's answer for the given workflows: { valid, invalid, problems } (each invalid workflow's
 * line and the lines under it), or null when it is not one line per workflow followed by matching totals.
 */
function parseValidate(output, workflows) {
  const stems = workflows.map((w) => basename(w).replace(/\.json$/, ""));
  const lines = output.split("\n").map((l) => l.trimEnd()).filter(Boolean);
  const totals = /^(\d+) valid, (\d+) invalid$/.exec(lines.at(-1) ?? "");
  if (!totals) return null;
  const seen = [];
  const problems = [];
  let current = null;
  for (const l of lines.slice(0, -1)) {
    const m = /^(\S.*): (valid|invalid)$/.exec(l);
    if (m) {
      seen.push(m[1]);
      current = m[2];
      if (current === "invalid") problems.push(l);
    } else if (/^\s/.test(l) && current !== null) {
      if (current === "invalid") problems.push(l);
    } else {
      return null;
    }
  }
  const invalid = problems.filter((l) => !/^\s/.test(l)).length;
  if (JSON.stringify(seen) !== JSON.stringify(stems) || Number(totals[1]) !== stems.length - invalid || Number(totals[2]) !== invalid) return null;
  return { valid: stems.length - invalid, invalid, problems };
}

/**
 * Validates every wired target's workflows, in the start order, against its reference spec through trial/stepper.mjs
 * (spec.md § Interfaces). Prints a line per target, the invalid workflows under it, then the totals. Resolves 0 when
 * all are valid, 1 when any is not; throws Usage (exit 2) when a target cannot be read or the stepper could not
 * validate, before printing any totals.
 */
async function validateAll() {
  const script = resolve(process.env.PHASE4_STEPPER_MJS || join(REPO, "trial", "stepper.mjs"));
  const env = {};
  for (const k of VALIDATE_ENV) if (process.env[k] !== undefined) env[k] = process.env[k];
  let valid = 0;
  let invalid = 0;
  for (const t of [...new Set(ORDER.map((cell) => partsOf(cell).target))]) {
    let target;
    try {
      target = readTarget(t);
    } catch (e) {
      throw new Usage(`could not validate ${t}'s workflows: ${e.message}`);
    }
    const args = [script, "validate", "--spec", target.spec, "--name", t, ...target.workflows];
    const r = await runNode(args, env);
    const v = r.code === 0 || r.code === 1 ? parseValidate(r.stdout, target.workflows) : null;
    if (!v || (r.code === 1) !== (v.invalid > 0)) {
      const said = r.output.split("\n").map((l) => l.trimEnd()).filter(Boolean).slice(-10).join("\n");
      const short = (p) => (inside(REPO, p) ? relative(REPO, p) : p);
      const command = `node ${short(script)} validate --spec ${short(target.spec)} --name ${t} <its ${target.workflows.length} workflow(s)>`;
      throw new Usage(`could not validate ${t}'s workflows: ${command} ${how(r)}${said ? `:\n${printable(said)}` : ", with no output"}`);
    }
    console.log(`${t}: ${v.valid} valid, ${v.invalid} invalid`);
    for (const l of v.problems) console.log(`  ${printable(l)}`);
    valid += v.valid;
    invalid += v.invalid;
  }
  console.log(`validate: ${valid} workflows valid, ${invalid} invalid`);
  return invalid ? 1 : 0;
}

// ── The run ───────────────────────────────────────────────────────────────────

async function drive(s, opts) {
  const ledger = new Ledger(join(s.runs, "spend.jsonl"));
  const runs = new Map(CELLS.map((c) => [c, readRun(s, c)]));
  // Every run.json under PHASE4_RUNS, read (and so checked) before anything is written.
  const runFiles = allRunFiles(s).map(([cell, p]) => [cell, readRunFile(p)]);
  // An arm run a dead driver left running: its spend is not known until it ends, so no decision can be made yet.
  const markers = readMarkers(s);
  const live = markers.map(({ m }) => [m, markerAlive(m)]).filter(([, l]) => l.length);
  if (live.length) {
    throw new Usage(`${live.map(([m, l]) => `${m.cell}: its arm run, started ${m.startedAt} by a driver that is gone, is still running (${l.join(", ")})`).join("\n")}
Its spend is not known until it ends. Wait for it and run the driver again (it then counts and judges that run), or stop it (kill -TERM -<process group>); its marker is in ${markerDir(s)}.`);
  }
  for (const cell of opts.rejudge ?? []) {
    if (!runs.get(cell)) throw new Usage(`--rejudge ${cell}: it has no run.json (${runPath(s, cell)}), so it cannot be judged again without a model call`);
  }
  // Before any decision: every run.json gets a ledger line (a run made by hand, or one whose driver died first).
  for (const [cell, run] of runFiles) {
    if (!ledger.has(cell, run.startedAt)) ledger.append({ cell, startedAt: run.startedAt, costUsd: run.costUsd, costEstimated: run.costEstimated });
  }
  // A marked run that is over: its run.json was counted just above; with none, it is counted at its cell cap and the
  // cell gets arm_failed, so it is not paid for again. The marker goes only once that is written.
  for (const { path, m } of markers) {
    if (!runs.get(m.cell)) {
      const cap = capOf(m.cell);
      if (!ledger.has(m.cell, m.startedAt)) ledger.append({ cell: m.cell, startedAt: m.startedAt, costUsd: cap, costEstimated: true });
      const res = readResult(s, m.cell);
      if (!res || res.status === "budget_stop") {
        publish(s, armFailedResult(m.cell, {
          startedAt: m.startedAt, seconds: null,
          // A null pid: the driver died between writing the marker and spawning the runner, or the spawn failed.
          reason: m.pid === null
            ? `the ${m.arm} runner may never have started: the driver that was starting it at ${m.startedAt} is gone, recorded no pid for it, and no run.json was written; counted at its cell cap ${usd(cap)}; if it never ran, delete ${resultPath(s, m.cell)} to let the cell run again`
            : `the ${m.arm} runner started at ${m.startedAt} by a driver that is gone ended without writing run.json; counted at its cell cap ${usd(cap)}; see ${join(s.runs, "logs", `${m.cell}.arm.log`)}`,
        }));
      }
    }
    rmSync(path, { force: true });
  }
  for (const cell of opts.rejudge ?? []) {
    rmSync(resultPath(s, cell), { force: true });
    rmSync(judgeDir(s, cell), { recursive: true, force: true });
  }
  for (const sig of Object.keys(SIGNAL_EXIT)) process.on(sig, () => onSignal(sig));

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
  const queueJudge = (cell) => { judging = judging.then(() => (stopping || failure ? null : judgeCell(cell))).catch(keep); };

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

  /**
   * One arm run; resolves once its spend is in the ledger and the cell is queued for the judge (or written). Its marker
   * is written before the runner starts and removed only after that, so a driver that dies in between leaves it behind.
   */
  async function runArm(cell) {
    const { arm, model, target } = partsOf(cell);
    const cap = capOf(cell);
    const startedAt = new Date().toISOString();
    const t0 = Date.now();
    const marker = { cell, startedAt, pid: null, pids: [] };
    const unmark = () => rmSync(markerPath(s, cell), { force: true });
    writeMarker(s, marker);
    let refresh = null;
    const onSpawn = (proc) => {
      marker.pid = proc.pid;
      marker.pids = [{ pid: proc.pid, start: procStart(proc.pid) }];
      try {
        writeMarker(s, marker);
      } catch (e) {
        console.error(`driver: could not record ${cell}'s runner pid in ${markerPath(s, cell)} (${e.message}); a later driver finds it by its command line`);
      }
      refresh = setInterval(() => trackTree(s, marker), MARKER_REFRESH_MS);
    };
    const r = await startChild([RUNNER[arm], target, model], { env, logFile: join(logs, `${cell}.arm.log`), kind: "arm", onSpawn });
    clearInterval(refresh);
    if (r.notStarted) { unmark(); return; }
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
      unmark();
      if (!stopping) queueJudge(cell);
      return;
    }
    if (r.code === 2 && !stopping && !unreadable) {
      // The runners exit 2 only for usage or a refused PHASE4_RUNS, before any model call: nothing to count, and every
      // later cell would be refused the same way.
      refusal = `${cell}: the ${arm} runner refused (exit 2): ${said || "no output"}; see ${join(logs, `${cell}.arm.log`)}`;
      unmark();
      return;
    }
    // No run.json: whatever it spent is unknown, so it counts at its cell cap.
    ledger.append({ cell, startedAt, costUsd: cap, costEstimated: true });
    if (stopping) { unmark(); return; } // interrupted: no result, so the next run redoes the cell
    publish(s, armFailedResult(cell, {
      startedAt, seconds: Math.round((Date.now() - t0) / 100) / 10,
      reason: unreadable
        ? `the ${arm} runner ${how(r)} and its run.json cannot be counted: ${unreadable.split("\n")[0]}; counted at its cell cap ${usd(cap)}`
        : `the ${arm} runner ${how(r)} without writing run.json: ${said || "no output"}; counted at its cell cap ${usd(cap)}; see ${join(logs, `${cell}.arm.log`)}`,
    }));
    unmark();
  }

  for (const cell of judgeFirst) queueJudge(cell);

  const running = new Map(); // cell -> { cap, done }
  let lockLost = null;
  // A failure (a ledger line or a result that could not be written) stops new arm runs: the recorded spend is no longer
  // known to be right, and the next driver accounts for this one's runs from their run.json files and markers.
  for (let i = 0; i < armCells.length && !stopping && !refusal && !failure;) {
    // Another driver took the lock over (drivers started together on a stale lock): it may start the same cells, so
    // this one starts nothing more and only finishes what runs.
    lockLost = lockMoved(s);
    if (lockLost) break;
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
  if (!stopping && !lockLost) writeAllRuns(s);
  if (refusal) console.error(refusal);
  if (lockLost) console.error(lockLost);
  return refusal ? 2 : lockLost ? 1 : null;
}

/** Whether pid is a running process: kill(pid, 0) finds it and /proc does not show it as a zombie (unreadable: running). */
const alive = (pid) => {
  try { process.kill(pid, 0); } catch (e) { return e.code === "EPERM"; }
  const st = procStat(pid);
  return st === null || isRunning(st);
};

/** The pid a lock file holds: undefined when there is no file, null when it holds no pid. */
function lockPid(p) {
  let text;
  try { text = readFileSync(p, "utf8"); } catch (e) { if (e.code === "ENOENT") return undefined; throw e; }
  const pid = Number(text.trim());
  return Number.isInteger(pid) && pid > 0 ? pid : null;
}

/**
 * One driver at a time per PHASE4_RUNS (<PHASE4_RUNS>/driver.lock holds its pid): two would start the same cells and
 * pay for them twice. The lock is published whole with link(), which fails when one exists, so no driver ever reads a
 * lock without its pid. A lock whose pid is gone is a driver that died; to take it over, a driver moves it aside under
 * a name of its own (of drivers racing for it, only one rename finds it) and checks that what it moved is the dead
 * driver's lock: if another driver took the lock meanwhile, it is put back and this driver refuses. Returns the release.
 */
function lock(s) {
  const p = join(s.runs, "driver.lock");
  mkdirSync(s.runs, { recursive: true });
  const mine = `${p}.${process.pid}.new`;
  const aside = `${p}.${process.pid}.stale`;
  const busy = (pid) => new Usage(`another driver (pid ${pid}) is running on ${s.runs}; wait for it to end, or remove ${p} if that pid is not a driver`);
  writeFileSync(mine, `${process.pid}\n`);
  try {
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        linkSync(mine, p);
        return () => { if (lockPid(p) === process.pid) rmSync(p, { force: true }); };
      } catch (e) {
        if (e.code !== "EEXIST") throw e;
      }
      const held = lockPid(p);
      if (held === undefined) continue; // released meanwhile
      if (held !== null && held !== process.pid && alive(held)) throw busy(held);
      try {
        renameSync(p, aside);
      } catch (e) {
        if (e.code === "ENOENT") continue; // another driver moved it first
        throw e;
      }
      const moved = lockPid(aside);
      if (moved !== held && moved !== null && moved !== undefined && moved !== process.pid && alive(moved)) {
        try { linkSync(aside, p); } catch (e) { if (e.code !== "EEXIST") throw e; }
        rmSync(aside, { force: true });
        throw busy(moved);
      }
      rmSync(aside, { force: true });
    }
    throw new Usage(`could not take ${p}`);
  } finally {
    rmSync(mine, { force: true });
  }
}

/** Why driver.lock is no longer this driver's (spec.md Story 5), or null while it is. */
function lockMoved(s) {
  let held;
  try {
    held = lockPid(join(s.runs, "driver.lock"));
  } catch (e) {
    return `driver.lock cannot be read (${e.message}); stopped starting cells`;
  }
  if (held === process.pid) return null;
  return held === undefined ? "driver.lock is gone; stopped starting cells"
    : held === null ? "driver.lock now holds no pid; stopped starting cells"
      : `driver.lock now holds pid ${held}; stopped starting cells`;
}

function count(s) {
  return CELLS.filter((c) => readResult(s, c)).length;
}

/** Sum of costUsd over the lines of a spend.jsonl (0 when there is none). */
function ledgerSum(file) {
  if (!existsSync(file)) return 0;
  return readFileSync(file, "utf8").split("\n").filter(Boolean).reduce((n, l) => n + (JSON.parse(l).costUsd ?? 0), 0);
}

/** --runs N: the matrix N times, each in its own driver process, with one spend cap across all of them (see the header). */
async function runMany(opts, argv) {
  const base = resolve(process.env.PHASE4_RUNS || DEFAULT_RUNS);
  const resBase = resolve(process.env.PHASE4_RESULTS || DEFAULT_RESULTS);
  const total = process.env.PHASE4_MAX_TOTAL_USD === undefined ? DEFAULT_LIMIT : Number(process.env.PHASE4_MAX_TOTAL_USD);
  const extra = Number(process.env.PHASE4_SPENT_EXTRA || 0);
  if (!Number.isFinite(total) || total < 0 || !Number.isFinite(extra) || extra < 0) throw new Usage("PHASE4_MAX_TOTAL_USD and PHASE4_SPENT_EXTRA must be dollars, 0 or more");
  const pass = [];
  for (let i = 0; i < argv.length; i++) { if (argv[i] === "--runs") { i++; continue; } pass.push(argv[i]); }
  mkdirSync(resBase, { recursive: true });
  let worst = 0;
  for (let k = 1; k <= opts.runs; k++) {
    const runs = join(base, `run${k}`);
    let spent = extra;
    for (let j = 1; j < k; j++) spent += ledgerSum(join(base, `run${j}`, "spend.jsonl"));
    const left = Math.max(0, total - spent);
    console.log(`run ${k} of ${opts.runs}: spent so far ${usd(spent)}, ${usd(left)} left of ${usd(total)}`);
    const code = await new Promise((res) => {
      const c = spawn(process.execPath, [fileURLToPath(import.meta.url), ...pass], {
        stdio: "inherit",
        env: { ...process.env, PHASE4_RUNS: runs, PHASE4_RESULTS: join(resBase, `run${k}`), PHASE4_MAX_TOTAL_USD: String(left) },
      });
      children.add(c);
      c.on("exit", (code, sig) => { children.delete(c); res(code ?? (sig ? 128 : 1)); });
    });
    const file = join(runs, "spend.jsonl");
    if (existsSync(file)) {
      for (const l of readFileSync(file, "utf8").split("\n").filter(Boolean)) appendFileSync(join(resBase, "ledger.jsonl"), JSON.stringify({ run: k, ...JSON.parse(l) }) + "\n");
    }
    worst = Math.max(worst, code);
    if (code === 2 || code >= 128 || stopping) return code;
  }
  return worst === 2 ? 2 : 0;
}

async function main(argv) {
  const opts = parseArgs(argv);
  if (opts.runs) return runMany(opts, argv);
  if (opts.validate) return validateAll();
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
      // A run that may start an arm validates every workflow first, before anything is counted (spec.md Story 5).
      if (!opts.rejudge && (await validateAll()) !== 0) {
        throw new Usage("refusing to start: the workflows above do not validate, so no cell was started and nothing was counted; fix them and run the driver again");
      }
      code = await drive(s, opts);
    } finally {
      release();
    }
  }
  const n = count(s);
  console.log(`phase4: ${n} of ${CELLS.length} cells have a result`);
  if (stopping) return SIGNAL_EXIT[stopping];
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
