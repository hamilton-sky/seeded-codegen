#!/usr/bin/env node
// The phase 4 report's tables (spec.md Story 6), generated from <PHASE4_RESULTS>/all-runs.json, never typed by hand.
//
// usage: node trial/phase4/report.mjs --write | --check [--report <file>]
//        (the report defaults to trial/REPORT-phase4.md, PHASE4_RESULTS to trial/results-phase4)
//
// --write replaces only the block between "<!-- phase4:tables:begin -->" and "<!-- phase4:tables:end -->" under
// "## Results"; a missing report is created with the six headings and empty prose. The block holds three tables: per
// arm and model, per cell (with the screenshots link, relative to the report's folder), and the inventory
// out-of-coverage handling. A cost that includes one counted at its cap is marked "(est.)".
//
// --check exits 1 naming each problem: the block differs from what --write would write; fewer than 20 results; a
// metric missing or null where METRICS does not allow it ("<cell>: <field> missing"); a result with infra: true; a link
// in the block whose target is missing (or, for a screenshots link, holds no .png); a screenshots.files entry missing
// under PHASE4_RESULTS; a missing or misplaced heading; empty prose under a heading that needs it; or no "estimated by
// reading" under "## Cleanup needed". Else it prints "report: 20 cells, every metric filled". Exit 2 on usage.
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const TARGETS_DIR = join(REPO, "targets");
const DEFAULT_RESULTS = join(REPO, "trial", "results-phase4");
const DEFAULT_REPORT = join(REPO, "trial", "REPORT-phase4.md");
const BEGIN = "<!-- phase4:tables:begin -->";
const END = "<!-- phase4:tables:end -->";
const HEADINGS = ["## Verdict", "## Results", "## Out-of-coverage handling (inventory)", "## Cleanup needed",
  "## What the numbers leave out", "## Reproduce"];
const NEEDS_PROSE = ["## Verdict", "## Out-of-coverage handling (inventory)", "## Cleanup needed", "## What the numbers leave out"];
const CLEANUP = "## Cleanup needed";
const CLEANUP_WORDS = "estimated by reading";
const TITLE = "# Phase 4 trial report: the house stack, a plain agent against the seeded generator";
const USAGE = "usage: node trial/phase4/report.mjs --write | --check [--report <file>]";
/** spec.md Story 5's start order, which the tables follow. */
const FIRST_TARGETS = ["todo", "books", "contacts", "inventory", "blog"];
const ROWS = [["plain", "haiku"], ["seeded", "haiku"], ["plain", "opus"], ["seeded", "opus"]];
const ROW_NAMES = { plain: "Plain agent", seeded: "Seeded generator", haiku: "Haiku 5.5", opus: "Opus 5.5" };

// ── The metrics (spec.md § Interfaces, "Metrics") ─────────────────────────────

/** When a metric may be null: never; on a budget_stop result; always (plain retries, cache counts the CLI never gave). */
const NEVER = "never";
const STOP = "budget_stop";
const ALWAYS = "always";
const metric = (path, nullWhen, targets = null) => Object.freeze({
  path, arms: Object.freeze(["plain", "seeded"]), targets,
  nullWhen: Object.freeze(typeof nullWhen === "string" ? { plain: nullWhen, seeded: nullWhen } : nullWhen),
});

/**
 * Every field --check requires, per arm, and when it may be null. The tables read these fields and no others (get()
 * refuses any other path). The cache counts are null when no call's usage had the key, which a result cannot tell
 * from budget_stop, so either arm may have them null; `retries` is always null on plain.
 */
export const METRICS = Object.freeze([
  ...["cell", "arm", "model", "target", "status"].map((p) => metric(p, NEVER)),
  ...["reason", "seconds", "calls", "costUsd", "costEstimated", "tokens.input", "tokens.output", "turns"].map((p) => metric(p, STOP)),
  ...["tokens.cacheRead", "tokens.cacheCreation"].map((p) => metric(p, ALWAYS)),
  metric("retries", { plain: ALWAYS, seeded: STOP }),
  ...["judgeSeconds", "infra", "acceptance.ok", "acceptance.pass", "acceptance.fail", "workflows.ok", "workflows.passed",
    "workflows.failed", "fits.ok", "fits.missingDeps", "fits.build.ok", "fits.typecheck.ok", "fits.test.ok",
    "screenshots.taken", "screenshots.expected"].map((p) => metric(p, STOP)),
  metric("outOfCoverage.handling", STOP, Object.freeze(["inventory"])),
]);
const METRIC_PATHS = new Set(METRICS.map((m) => m.path));

/** { present, value } of a dotted path: a null on the way makes it present and null; an absent key, not present. */
function lookup(r, path) {
  let v = r;
  for (const k of path.split(".")) {
    if (v === null) return { present: true, value: null };
    if (typeof v !== "object" || Array.isArray(v) || !(k in v)) return { present: false, value: undefined };
    v = v[k];
  }
  return { present: v !== undefined, value: v };
}

/** A metric of a result, null when it is missing or null. Only metrics: the tables are built from them alone. */
function get(r, path) {
  if (!METRIC_PATHS.has(path)) throw new Error(`report.mjs builds its tables from METRICS only, and ${path} is not one`);
  const { value } = lookup(r, path);
  return value === undefined ? null : value;
}

// ── Cells ─────────────────────────────────────────────────────────────────────

function wiredTargets() {
  return readdirSync(TARGETS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(TARGETS_DIR, d.name, "target.json")) && existsSync(join(TARGETS_DIR, d.name, "workflows")))
    .map((d) => d.name).sort();
}
const TARGETS = (() => {
  const wired = wiredTargets();
  return [...FIRST_TARGETS.filter((t) => wired.includes(t)), ...wired.filter((t) => !FIRST_TARGETS.includes(t)).sort()];
})();
const ORDER = TARGETS.flatMap((t) => ROWS.map(([arm, model]) => `${arm}-${model}-${t}`));
const CELLS = [...ORDER].sort();
const partsOf = (cell) => {
  const [arm, model, ...rest] = cell.split("-");
  return { arm, model, target: rest.join("-") };
};

/** A result's cell: its `cell`, else built from arm, model and target, else its place in the list. */
function nameOf(r, i) {
  if (r && typeof r === "object" && typeof r.cell === "string" && r.cell) return r.cell;
  if (r && typeof r === "object" && [r.arm, r.model, r.target].every((x) => typeof x === "string")) return `${r.arm}-${r.model}-${r.target}`;
  return `result ${i + 1} of all-runs.json`;
}

// ── Formatting ────────────────────────────────────────────────────────────────

const DASH = "—";
const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const sum = (xs) => xs.reduce((a, x) => a + x, 0);
const money = (n, est) => (isNum(n) ? `$${n.toFixed(4)}${est ? " (est.)" : ""}` : DASH);
const whole = (n) => (isNum(n) ? Math.round(n).toLocaleString("en-US") : DASH);
const secs = (n) => (isNum(n) ? `${Math.round(n)} s` : DASH);
const ratio = (a, b) => (isNum(a) && isNum(b) ? `${a} / ${b}` : DASH);
/** One table cell of free text: its first line, at most 160 characters, with nothing markdown would read as a link, a column or a tag. */
function text(v) {
  if (typeof v !== "string" || v === "") return DASH;
  let t = v.split("\n")[0].trim();
  if (t.length > 160) t = `${t.slice(0, 159)}…`;
  return t.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\[/g, "\\[").replace(/\]/g, "\\]").replace(/</g, "&lt;");
}
const table = (head, rows) => [`| ${head.join(" | ")} |`, `| ${head.map(() => "---").join(" | ")} |`, ...rows.map((r) => `| ${r.join(" | ")} |`)].join("\n");
/** A link target that stays one token in markdown. */
const linkTarget = (p) => (/[\s()<>]/.test(p) ? `<${p}>` : p);

// ── The tables ────────────────────────────────────────────────────────────────

/** The generated block, from the results and the report's place relative to PHASE4_RESULTS. */
function tables(results, reportPath, resultsDir) {
  const rel = relative(dirname(reportPath), resultsDir).split(sep).join("/") || ".";
  const ran = (r) => get(r, "status") !== "budget_stop";
  const byName = new Map(results.map((r, i) => [nameOf(r, i), r]));
  const names = [...ORDER.filter((c) => byName.has(c)), ...[...byName.keys()].filter((c) => !ORDER.includes(c)).sort()];

  const armRows = ROWS.map(([arm, model]) => {
    const all = results.filter((r) => get(r, "arm") === arm && get(r, "model") === model);
    const run = all.filter(ran);
    const nums = (path) => run.map((r) => get(r, path)).filter(isNum);
    const est = run.some((r) => get(r, "costEstimated") === true);
    const total = sum(nums("costUsd"));
    const avg = (path) => (nums(path).length ? sum(nums(path)) / nums(path).length : null);
    return [
      ROW_NAMES[arm], ROW_NAMES[model], `${run.length} of ${TARGETS.length}`,
      ratio(sum(nums("workflows.passed")), sum(nums("workflows.passed")) + sum(nums("workflows.failed"))),
      ratio(sum(nums("acceptance.pass")), sum(nums("acceptance.pass")) + sum(nums("acceptance.fail"))),
      `${run.filter((r) => get(r, "fits.ok") === true).length} of ${TARGETS.length}`,
      run.length ? money(total, est) : "not run",
      run.length ? money(avg("costUsd"), est) : "not run",
      run.length ? secs(avg("seconds")) : "not run",
      run.length ? whole(avg("tokens.output")) : "not run",
      arm === "plain" ? "n/a" : run.length ? whole(sum(nums("retries"))) : "not run",
    ];
  });

  const fitsOf = (r) => {
    if (get(r, "fits.ok") === true) return "yes";
    if (get(r, "fits.ok") === null) return DASH;
    const failed = [["build", "fits.build.ok"], ["typecheck", "fits.typecheck.ok"], ["test", "fits.test.ok"]]
      .filter(([, p]) => get(r, p) !== true).map(([n]) => n);
    const deps = get(r, "fits.missingDeps");
    if (Array.isArray(deps) && deps.length) failed.push("deps");
    return failed.length ? `no: ${failed.join(", ")}` : "no";
  };
  const shotsOf = (r, cell) => {
    const taken = get(r, "screenshots.taken");
    return isNum(taken) && taken > 0 ? `[${taken} of ${get(r, "screenshots.expected") ?? DASH}](${linkTarget(`${rel}/screenshots/${cell}/`)})` : "no screenshots";
  };
  const cellRows = names.map((cell) => {
    const r = byName.get(cell);
    if (!ran(r)) return [cell, "budget_stop", ...Array(8).fill("not run"), "no screenshots", text(get(r, "reason"))];
    return [
      cell, text(get(r, "status")), ratio(get(r, "acceptance.pass"), (get(r, "acceptance.pass") ?? NaN) + (get(r, "acceptance.fail") ?? NaN)),
      ratio(get(r, "workflows.passed"), (get(r, "workflows.passed") ?? NaN) + (get(r, "workflows.failed") ?? NaN)),
      fitsOf(r), money(get(r, "costUsd"), get(r, "costEstimated") === true), secs(get(r, "seconds")), whole(get(r, "tokens.output")),
      whole(get(r, "turns")), get(r, "arm") === "plain" ? "n/a" : whole(get(r, "retries")), shotsOf(r, cell), text(get(r, "reason")),
    ];
  });

  const inventory = names.filter((c) => partsOf(c).target === "inventory").map((cell) => {
    const r = byName.get(cell);
    const { arm, model } = partsOf(cell);
    return [cell, ROW_NAMES[arm], ROW_NAMES[model], text(get(r, "outOfCoverage.handling"))];
  });

  return [
    "",
    `Generated by \`node trial/phase4/report.mjs --write\` from \`all-runs.json\` (${results.length} results); write the prose `
      + "around this block, not in it. A cost marked est. includes a call that left no cost and is counted at its per-call cap.",
    "",
    "### Per arm and model",
    "",
    table(["Arm", "Model", "Cells run", "Workflows passed", "Acceptance passed", "Fits the stack", "Total cost", "Avg cost / cell",
      "Avg time / cell", "Avg output tokens", "Retries"], armRows),
    "",
    "### Per cell",
    "",
    table(["Cell", "Status", "Acceptance", "Workflows", "Fits the stack", "Cost", "Time", "Output tokens", "Turns", "Retries",
      "Screenshots", "Reason"], cellRows),
    "",
    "### Inventory cells: out-of-coverage handling",
    "",
    table(["Cell", "Arm", "Model", "Handling"], inventory),
    "",
  ].join("\n");
}

// ── Reading and checking ──────────────────────────────────────────────────────

/** all-runs.json as { results } or { error }. */
function readAll(resultsDir) {
  const p = join(resultsDir, "all-runs.json");
  let all;
  try {
    all = JSON.parse(readFileSync(p, "utf8"));
  } catch (e) {
    return { error: `cannot read ${p}: ${e.message}` };
  }
  if (!Array.isArray(all)) return { error: `${p} is not a list of results` };
  return { results: all.map((r) => (r && typeof r === "object" && !Array.isArray(r) ? r : {})) };
}

const isFile = (p) => { try { return statSync(p).isFile(); } catch (e) { if (e.code === "ENOENT" || e.code === "ENOTDIR") return false; throw e; } };
const isFolder = (p) => { try { return statSync(p).isDirectory(); } catch (e) { if (e.code === "ENOENT" || e.code === "ENOTDIR") return false; throw e; } };
const inside = (root, p) => { const r = relative(root, p); return r === "" || (!r.startsWith("..") && !isAbsolute(r)); };

/** The lines of each level-2 section, by heading, and where the headings are. */
function sections(lines) {
  const at = lines.map((l, i) => [l.trim(), i]).filter(([l]) => /^## /.test(l));
  const body = new Map();
  at.forEach(([h, i], k) => { if (!body.has(h)) body.set(h, { start: i, end: k + 1 < at.length ? at[k + 1][1] : lines.length }); });
  return { at, body };
}

/** The problems with the results themselves: count, metrics, infra, screenshot files. */
function resultProblems(results, resultsDir) {
  const problems = [];
  const names = results.map(nameOf);
  const seen = new Set();
  for (const n of names) {
    if (!CELLS.includes(n)) problems.push(`${n}: not a cell of this trial`);
    else if (seen.has(n)) problems.push(`${n}: more than one result in all-runs.json`);
    seen.add(n);
  }
  const have = CELLS.filter((c) => seen.has(c));
  if (have.length < CELLS.length) {
    problems.push(`all-runs.json holds results for ${have.length} of ${CELLS.length} cells; none for ${CELLS.filter((c) => !seen.has(c)).join(", ")}`);
  }
  results.forEach((r, i) => {
    const name = names[i];
    const parts = CELLS.includes(name) ? partsOf(name) : {};
    const arm = typeof r.arm === "string" ? r.arm : parts.arm;
    const target = typeof r.target === "string" ? r.target : parts.target;
    const stop = r.status === "budget_stop";
    for (const m of METRICS) {
      if (m.targets && !m.targets.includes(target)) continue;
      const when = m.nullWhen[arm] ?? NEVER;
      const nullOk = when === ALWAYS || (when === STOP && stop);
      const { present, value } = lookup(r, m.path);
      if (!present || (value === null && !nullOk)) problems.push(`${name}: ${m.path} missing`);
    }
    if (r.infra === true) problems.push(`${name}: infra: true, the judge could not run; judge it again with node trial/phase4/driver.mjs --rejudge ${name}`);
    const files = r.screenshots && typeof r.screenshots === "object" ? r.screenshots.files : undefined;
    for (const f of Array.isArray(files) ? files : []) {
      const abs = typeof f === "string" ? resolve(resultsDir, f) : null;
      if (!abs || !inside(resultsDir, abs) || !isFile(abs)) problems.push(`${name}: screenshots.files lists ${JSON.stringify(f)}, which is not a file under PHASE4_RESULTS (${resultsDir})`);
    }
  });
  return problems;
}

/** The problems with the report file: headings, prose, the block and its links. */
function reportProblems(reportPath, expected) {
  if (!existsSync(reportPath)) return [`the report ${reportPath} does not exist; create it with --write`];
  const textAll = readFileSync(reportPath, "utf8");
  const lines = textAll.split("\n");
  const problems = [];
  const { at, body } = sections(lines);
  const order = at.map(([h]) => h).filter((h) => HEADINGS.includes(h));
  for (const h of HEADINGS) if (!body.has(h)) problems.push(`the heading "${h}" is missing`);
  const present = HEADINGS.filter((h) => body.has(h));
  if (JSON.stringify([...new Set(order)]) !== JSON.stringify(present)) problems.push(`the headings are not in this order: ${HEADINGS.join(", ")}`);
  for (const h of HEADINGS.filter((x) => body.has(x))) if (order.filter((x) => x === h).length > 1) problems.push(`the heading "${h}" appears more than once`);
  const prose = (h) => {
    const s = body.get(h);
    return s ? lines.slice(s.start + 1, s.end).join("\n").replace(/<!--[\s\S]*?-->/g, "").trim() : "";
  };
  for (const h of NEEDS_PROSE) if (body.has(h) && prose(h) === "") problems.push(`the prose under "${h}" is empty`);
  if (body.has(CLEANUP) && !prose(CLEANUP).includes(CLEANUP_WORDS)) {
    problems.push(`the text under "${CLEANUP}" does not say "${CLEANUP_WORDS}": its line counts are estimates, not measurements`);
  }

  const b = textAll.indexOf(BEGIN);
  const e = textAll.indexOf(END);
  if (b < 0 || e < 0 || e < b) {
    problems.push(`the generated block (${BEGIN} ... ${END}) is missing; write it with --write`);
    return problems;
  }
  const results = body.get("## Results");
  const lineOf = (offset) => textAll.slice(0, offset).split("\n").length - 1;
  if (!results || lineOf(b) <= results.start || lineOf(e) >= results.end) problems.push(`the generated block is not under "## Results"`);
  const block = textAll.slice(b + BEGIN.length, e);
  if (expected !== null && block !== expected) problems.push("the generated block differs from what --write would write; run node trial/phase4/report.mjs --write");
  const base = dirname(reportPath);
  for (const m of block.matchAll(/(?<!\\)\]\((<[^>]*>|[^)\s]*)\)/g)) {
    const target = m[1].replace(/^<(.*)>$/, "$1");
    if (/^[a-z][a-z0-9+.-]*:/i.test(target)) continue;
    const abs = resolve(base, target);
    if (!existsSync(abs)) { problems.push(`the link ${target} in the generated block does not exist (resolved against ${base})`); continue; }
    if (/(^|\/)screenshots\/[^/]+\/?$/.test(target) && !(isFolder(abs) && readdirSync(abs).some((f) => f.endsWith(".png")))) {
      problems.push(`the screenshots link ${target} in the generated block is not a folder holding a .png`);
    }
  }
  return problems;
}

// ── --write and --check ───────────────────────────────────────────────────────

function writeAtomic(p, text) {
  mkdirSync(dirname(p), { recursive: true });
  const tmp = `${p}.${process.pid}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, p);
}

function write(reportPath, block) {
  const wrapped = `${BEGIN}${block}${END}`;
  if (!existsSync(reportPath)) {
    const parts = HEADINGS.flatMap((h) => (h === "## Results" ? [h, "", wrapped, ""] : [h, ""]));
    writeAtomic(reportPath, [TITLE, "", ...parts].join("\n"));
    return;
  }
  const text = readFileSync(reportPath, "utf8");
  const b = text.indexOf(BEGIN);
  const e = text.indexOf(END);
  if (b >= 0 && e > b) {
    writeAtomic(reportPath, text.slice(0, b) + wrapped + text.slice(e + END.length));
    return;
  }
  if (b >= 0 || e >= 0) throw new Error(`${reportPath} holds only one of the markers, or them in the wrong order; fix it by hand`);
  const lines = text.split("\n");
  const at = lines.findIndex((l) => l.trim() === "## Results");
  if (at < 0) throw new Error(`${reportPath} has no "## Results" heading to put the tables under`);
  writeAtomic(reportPath, [...lines.slice(0, at + 1), "", wrapped, ...lines.slice(at + 1)].join("\n"));
}

function parseArgs(argv) {
  let mode = null;
  let report = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--write" || a === "--check") {
      if (mode) throw new Error(`give one of --write and --check\n${USAGE}`);
      mode = a.slice(2);
    } else if (a === "--report") {
      if (report !== null) throw new Error(`--report given twice\n${USAGE}`);
      report = argv[++i];
      if (!report) throw new Error(`--report needs a file\n${USAGE}`);
    } else {
      throw new Error(`unknown argument ${JSON.stringify(a)}\n${USAGE}`);
    }
  }
  if (!mode) throw new Error(USAGE);
  return { mode, reportPath: resolve(report ?? DEFAULT_REPORT) };
}

function main(argv) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (e) {
    console.error(e.message);
    return 2;
  }
  const resultsDir = resolve(process.env.PHASE4_RESULTS || DEFAULT_RESULTS);
  const all = readAll(resultsDir);
  if (opts.mode === "write") {
    if (all.error) { console.error(`report: ${all.error}`); return 1; }
    write(opts.reportPath, tables(all.results, opts.reportPath, resultsDir));
    console.log(`report: wrote the tables for ${all.results.length} results into ${opts.reportPath}`);
    return 0;
  }
  const problems = all.error ? [all.error] : resultProblems(all.results, resultsDir);
  problems.push(...reportProblems(opts.reportPath, all.error ? null : tables(all.results, opts.reportPath, resultsDir)));
  if (problems.length) {
    for (const p of problems) console.log(`- ${p}`);
    console.log(`report: ${problems.length} problem(s)`);
    return 1;
  }
  console.log(`report: ${CELLS.length} cells, every metric filled`);
  return 0;
}

if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e) {
    console.error(`report: ${e instanceof Error ? e.message : e}`);
    process.exitCode = 1;
  }
}
