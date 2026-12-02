#!/usr/bin/env node
// Runs the grid and writes results.json and results.md.
//   requests helpdesk, big  x  modes A (one-shot), B (builder)  x  models haiku, opus  x  repeats
//   edit task (helpdesk spec + edit.md) x modes A-edit, B-edit, C-edit (apply_json_patch)  x  models  x  repeats
//
// usage: node run-all.mjs [--out DIR] [--budget USD] [--reps N] [--only SUBSTRING] [--models haiku,opus] [--concurrency N] [--force]
//   --only keeps the cells whose id contains the text (ids look like A-big-opus-r1, B-edit-haiku-r2).
// A cell already in <out>/results.json is skipped (use --force to run it again), so a stopped run resumes.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { RUNS } from "./lib.mjs";
import { runOneshot } from "./oneshot.mjs";
import { runBuilder } from "./builder.mjs";
import { ALLOWED, editDiff, score } from "./score.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const HELPDESK = join(HERE, "..", "..", "examples", "business", "helpdesk.spec.json");

const argv = process.argv.slice(2);
const opt = (name, dflt) => { const i = argv.indexOf(`--${name}`); return i < 0 ? dflt : argv[i + 1]; };
const OUT = opt("out", RUNS);
const BUDGET = Number(opt("budget", 30));
const REPS = Number(opt("reps", 2));
const ONLY = opt("only", "");
const MODELS = opt("models", "haiku,opus").split(",");
const CONCURRENCY = Number(opt("concurrency", 3));
const FORCE = argv.includes("--force");
// --variant nodoc: the prompt leaves out docs/business-rules.md (the types and their comments stay); ids end in -nodoc.
const VARIANT = opt("variant", "");
if (VARIANT === "nodoc") process.env.BUILDER_EXP_NODOC = "1";
mkdirSync(OUT, { recursive: true });

const rubric = (name) => JSON.parse(readFileSync(join(HERE, "requests", `${name}.rubric.json`), "utf8"));
const RUBRICS = { helpdesk: rubric("helpdesk"), big: rubric("big"), edit: rubric("edit"), editbig: rubric("editbig") };
const bigSpec = JSON.parse(readFileSync(join(HERE, "requests", "big.reference.spec.json"), "utf8"));
const BIG_REF = join(HERE, "requests", "big.reference.spec.json");
const helpdeskSpec = JSON.parse(readFileSync(HELPDESK, "utf8"));

// ---------- the cells ----------

const cells = [];
for (const rep of [1, 2, 3, 4, 5]) {
  for (const model of MODELS) {
    for (const request of ["helpdesk", "big"]) for (const mode of ["A", "B"]) cells.push({ mode, request, model, rep });
    for (const mode of ["A-edit", "B-edit", "C-edit"]) for (const request of ["edit", "editbig"]) cells.push({ mode, request, model, rep });
  }
}
const idOf = (c) => `${c.mode.replace("-edit", "")}${c.mode.endsWith("edit") ? "-edit" : ""}-${c.request === "edit" ? "" : c.request + "-"}${c.model}-r${c.rep}`.replace("--", "-") + (VARIANT ? `-${VARIANT}` : "");
const wanted = cells.filter((c) => c.rep <= REPS && idOf(c).includes(ONLY))
  // cheap models first, then opus; repeat 1 of everything before repeat 2
  .sort((a, b) => a.rep - b.rep || (a.model === b.model ? 0 : a.model === "haiku" ? -1 : 1));

// ---------- results ----------

const resultsFile = join(OUT, "results.json");
let results = existsSync(resultsFile) ? JSON.parse(readFileSync(resultsFile, "utf8")) : [];
const save = () => writeFileSync(resultsFile, JSON.stringify(results, null, 1));

async function runCell(c) {
  const runDir = join(OUT, idOf(c));
  const before = c.request === "editbig" ? bigSpec : helpdeskSpec;
  const initial = c.request === "editbig" ? BIG_REF : HELPDESK;
  const base = { id: idOf(c), ...c, variant: VARIANT || "main" };
  let rec;
  try {
    if (c.mode === "A") rec = await runOneshot({ request: c.request, model: c.model, runDir });
    else if (c.mode === "B") rec = await runBuilder({ request: c.request, model: c.model, runDir });
    else if (c.mode === "A-edit") rec = await runOneshot({ request: c.request, model: c.model, runDir, edit: true, current: before });
    else if (c.mode === "B-edit") rec = await runBuilder({ request: c.request, model: c.model, runDir, edit: true, initial, mode: "B-edit" });
    else rec = await runBuilder({ request: c.request, model: c.model, runDir, edit: true, initial, toolset: "patch", mode: "C-edit" });
  } catch (e) {
    rec = { valid: false, failure: `harness error: ${e instanceof Error ? e.stack : e}`, costUsd: 0, seconds: 0, tokens: {}, spec: null };
  }
  const { spec, validatorMessages, ...rest } = rec;
  const out = { ...base, ...rest };
  const sc = spec ? score(RUBRICS[c.request], spec) : null;
  out.rubricPct = sc ? sc.pct : 0;
  out.rubricPassed = sc ? sc.passed : 0;
  out.rubricTotal = RUBRICS[c.request].checks.length;
  out.rubricMissed = sc ? sc.results.filter((x) => !x.ok).map((x) => x.id) : [];
  if (c.request.startsWith("edit")) out.unrelatedChanges = spec ? editDiff(before, spec, ALLOWED[c.request]) : null;
  if (validatorMessages?.length) out.firstValidatorMessages = validatorMessages[0].slice(0, 4);
  out.runDir = runDir;
  return out;
}

// ---------- the scheduler: at most CONCURRENCY at once, never past the budget ----------

const spent = () => results.reduce((s, r) => s + (r.costUsd || 0), 0);
let inflight = [];
const stats = (c) => results.filter((r) => r.model === c.model && r.mode.replace("-edit", "") === c.mode.replace("-edit", "") && r.request === c.request && r.variant === (VARIANT || "main"));
/** What a cell is expected to cost: twice the dearest run of the same kind so far, else a guess. */
const expected = (c) => {
  const seen = stats(c).map((r) => r.costUsd);
  if (seen.length) return 2 * Math.max(...seen);
  return c.model === "opus" ? (c.mode.startsWith("A") ? 0.8 : 1.5) : 0.2;
};
let skippedForBudget = [];
const queue = wanted.filter((c) => FORCE || !results.some((r) => r.id === idOf(c)));
console.log(`${queue.length} runs queued (${wanted.length - queue.length} already done), budget $${BUDGET}, spent so far $${spent().toFixed(3)}`);

async function worker() {
  for (;;) {
    const c = queue.shift();
    if (!c) return;
    // Opus builder repeats are cut to one when a first run cost more than $2.
    if (c.rep > 1 && c.model === "opus" && stats(c).some((r) => r.costUsd > 2) && /^[BC]/.test(c.mode)) { skippedForBudget.push(`${idOf(c)} (first run > $2)`); continue; }
    const reserve = inflight.reduce((s, x) => s + x.reserve, 0);
    const need = expected(c);
    if (spent() + reserve + need > BUDGET) { skippedForBudget.push(`${idOf(c)} (would pass the $${BUDGET} cap)`); continue; }
    const slot = { reserve: need };
    inflight.push(slot);
    const t = Date.now();
    console.log(`start ${idOf(c)}  (spent $${spent().toFixed(3)}, in flight ${inflight.length})`);
    const out = await runCell(c);
    inflight = inflight.filter((x) => x !== slot);
    results = results.filter((r) => r.id !== out.id);
    results.push(out);
    save();
    console.log(`done  ${out.id}: valid=${out.valid} rubric=${out.rubricPct}% retries=${out.retries} tools=${out.toolCalls}/${out.toolErrors}err $${out.costUsd.toFixed(3)} ${Math.round((Date.now() - t) / 1000)}s ${out.failure ? "FAIL: " + out.failure.slice(0, 120) : ""}`);
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker));
console.log(`\nspent $${spent().toFixed(3)} of $${BUDGET}; skipped ${skippedForBudget.length}${skippedForBudget.length ? ": " + skippedForBudget.join(", ") : ""}`);

// ---------- results.md ----------

const median = (xs) => { const s = xs.filter((x) => typeof x === "number").sort((a, b) => a - b); if (!s.length) return null; const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const f = (x, d = 1) => (x === null || x === undefined ? "-" : Number(x).toFixed(d).replace(/\.0+$/, ""));
const order = ["A", "B", "A-edit", "B-edit", "C-edit"];
const rows = [...results].sort((a, b) => a.request.localeCompare(b.request) || order.indexOf(a.mode) - order.indexOf(b.mode) || a.model.localeCompare(b.model) || a.rep - b.rep);

let md = `# Builder experiment: results\n\nBudget spent: $${spent().toFixed(2)} of $${BUDGET}. Runs: ${results.length}.\n\n## Every run\n\n`;
md += "| run | valid | rubric | retries | tool calls (err) | unrelated changes | in/out tokens | cache read | cost $ | seconds | failure |\n|---|---|---|---|---|---|---|---|---|---|---|\n";
for (const r of rows) {
  md += `| ${r.id} | ${r.valid ? "yes" : "no"} | ${r.rubricPassed}/${r.rubricTotal} (${f(r.rubricPct)}%) | ${r.retries ?? "-"} | ${r.toolCalls === null ? "-" : `${r.toolCalls} (${r.toolErrors})`} | ${r.unrelatedChanges ? r.unrelatedChanges.length : r.request.startsWith("edit") ? (r.unrelatedChanges ? 0 : "-") : "-"} | ${r.tokens?.input ?? 0}/${r.tokens?.output ?? 0} | ${r.tokens?.cacheRead ?? 0} | ${f(r.costUsd, 3)} | ${f(r.seconds, 0)} | ${(r.failure || "").replace(/\|/g, "/").slice(0, 100)} |\n`;
}
md += "\n## Medians per cell (request, mode, model)\n\n| request | mode | model | n | valid | rubric % (median) | retries | tool calls | tool errors | unrelated changes | cost $ | seconds |\n|---|---|---|---|---|---|---|---|---|---|---|---|\n";
const groups = new Map();
for (const r of rows) { const k = `${r.request}${r.variant && r.variant !== "main" ? "/" + r.variant : ""}|${r.mode}|${r.model}`; (groups.get(k) ?? groups.set(k, []).get(k)).push(r); }
for (const [k, rs] of groups) {
  const [request, mode, model] = k.split("|");
  md += `| ${request} | ${mode} | ${model} | ${rs.length} | ${rs.filter((r) => r.valid).length}/${rs.length} | ${f(median(rs.map((r) => r.rubricPct)))} | ${f(median(rs.map((r) => r.retries)))} | ${f(median(rs.map((r) => r.toolCalls)))} | ${f(median(rs.map((r) => r.toolErrors)))} | ${f(median(rs.map((r) => r.unrelatedChanges?.length)))} | ${f(median(rs.map((r) => r.costUsd)), 3)} | ${f(median(rs.map((r) => r.seconds)), 0)} |\n`;
}
if (skippedForBudget.length) md += `\nNot run: ${skippedForBudget.join(", ")}.\n`;
writeFileSync(join(OUT, "results.md"), md);
console.log(`wrote ${join(OUT, "results.md")}`);
