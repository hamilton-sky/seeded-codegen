#!/usr/bin/env node
// Reads <results>/run<k>/runs/<cell>.json (the driver's merged results) and <results>/run<k>/design/<cell>.json
// (design-score.mjs) and prints the tables of trial/REPORT-phase2.md as markdown, and writes <results>/summary.json.
// usage: node trial/phase4/aggregate-phase2.mjs [<results dir, default trial/results-phase2>]
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const RES = resolve(process.argv[2] ?? join(REPO, "trial", "results-phase2"));
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
const mean = (a) => (a.length ? a.reduce((n, x) => n + x, 0) / a.length : null);
const pct = (n) => (n === null ? "n/a" : `${Math.round(n * 100)}%`);
const usd = (n) => (n === null ? "n/a" : `$${n.toFixed(2)}`);
const f1 = (n) => (n === null ? "n/a" : n.toFixed(1));
const quant = (a, q) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)] : null; };

const rows = [];
for (const d of readdirSync(RES).filter((n) => /^run\d+$/.test(n)).sort()) {
  const run = Number(d.slice(3));
  const dir = join(RES, d, "runs");
  if (!existsSync(dir)) continue;
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".json"))) {
    const r = JSON.parse(readFileSync(join(dir, f), "utf8"));
    const dp = join(RES, d, "design", f);
    const design = existsSync(dp) ? JSON.parse(readFileSync(dp, "utf8")) : null;
    rows.push({ run, ...r, design });
  }
}
// Acceptance totals: the most tests any cell of the target ran (a cell that built nothing reports 0 of 0).
const totals = {};
for (const r of rows) totals[r.target] = Math.max(totals[r.target] ?? 0, (r.acceptance?.pass ?? 0) + (r.acceptance?.fail ?? 0));
const cells = rows.map((r) => {
  const total = totals[r.target] || 1;
  const pass = r.acceptance?.pass ?? 0;
  const built = r.status !== "budget_stop" && !/^no package/.test(r.fits?.reason ?? "");
  return {
    run: r.run, arm: r.arm, model: r.model, target: r.target, status: r.status,
    acc: pass / total, pass, total, wf: r.workflows?.passed === 1 && r.workflows?.failed === 0,
    fits: r.fits?.ok === true, cost: r.costUsd ?? 0, seconds: r.seconds ?? 0, retries: r.retries ?? null,
    design: r.design?.score ?? null, auto: r.design?.automated?.score ?? null, rubric: r.design?.rubric?.score ?? null,
    silent: r.status === "ok" && (pass / total < 0.5 || !built),
    budgetStop: r.status === "budget_stop", reason: String(r.reason ?? "").split("\n")[0].slice(0, 200),
    fitsReason: r.fits?.reason ?? "", accFirst: r.acceptance?.reason ?? "", wfReason: r.workflows?.results?.[0]?.reason ?? r.workflows?.reason ?? "",
  };
});
const ran = cells.filter((c) => !c.budgetStop);
const out = [];
const log = (s = "") => out.push(s);
const groups = [["plain", "haiku"], ["plain", "opus"], ["seeded", "haiku"], ["seeded", "opus"]];
const name = (a, m) => `${a === "plain" ? "Plain" : "Codegen"} ${m === "haiku" ? "Haiku" : "Opus"}`;
const targets = [...new Set(cells.map((c) => c.target))].sort();
const runsSeen = [...new Set(cells.map((c) => c.run))].sort();

log(`Cells with a result: ${cells.length}; run (not budget-stopped): ${ran.length}; runs seen: ${runsSeen.join(", ")}`);
log();
log("### Per arm and model");
log();
log("| Arm | Model | Cells | Acceptance (all tests) | Acceptance (median app) | UI workflow | Fits the stack | Design (mean) | Cost (total) | Cost p50 / p90 per app | Avg build time | Silent success |");
log("|---|---|---|---|---|---|---|---|---|---|---|---|");
const summary = {};
for (const [a, m] of groups) {
  const c = ran.filter((x) => x.arm === a && x.model === m);
  if (!c.length) continue;
  const ds = c.map((x) => x.design).filter((x) => x !== null);
  const s = {
    cells: c.length, accAll: c.reduce((n, x) => n + x.pass, 0) / c.reduce((n, x) => n + x.total, 0), accMedian: median(c.map((x) => x.acc)),
    wf: c.filter((x) => x.wf).length, fits: c.filter((x) => x.fits).length, design: mean(ds), designN: ds.length,
    cost: c.reduce((n, x) => n + x.cost, 0), p50: median(c.map((x) => x.cost)), p90: quant(c.map((x) => x.cost), 0.9), secs: mean(c.map((x) => x.seconds)), silent: c.filter((x) => x.silent).length,
  };
  summary[`${a}-${m}`] = s;
  log(`| ${a === "plain" ? "Plain" : "Codegen"} | ${m === "haiku" ? "Haiku 5.5" : "Opus 5.5"} | ${s.cells} | ${pct(s.accAll)} | ${pct(s.accMedian)} | ${s.wf} / ${s.cells} | ${s.fits} / ${s.cells} | ${f1(s.design)} (${s.designN}) | ${usd(s.cost)} | ${usd(s.p50)} / ${usd(s.p90)} | ${f1(s.secs / 60)} min | ${s.silent} |`);
}
log();
log("### Per run");
log();
log("| Run | Arm | Model | Acceptance | UI workflow | Fits | Design | Cost |");
log("|---|---|---|---|---|---|---|---|");
for (const r of runsSeen) for (const [a, m] of groups) {
  const c = ran.filter((x) => x.run === r && x.arm === a && x.model === m);
  if (!c.length) continue;
  const ds = c.map((x) => x.design).filter((x) => x !== null);
  log(`| ${r} | ${a === "plain" ? "Plain" : "Codegen"} | ${m} | ${c.reduce((n, x) => n + x.pass, 0)} / ${c.reduce((n, x) => n + x.total, 0)} (${c.length} apps) | ${c.filter((x) => x.wf).length} / ${c.length} | ${c.filter((x) => x.fits).length} / ${c.length} | ${f1(mean(ds))} | ${usd(c.reduce((n, x) => n + x.cost, 0))} |`);
}
log();
log("### Per app: acceptance % by run (r1 / r2 / r3), UI workflow passes, design");
log();
log("| App | " + groups.map(([a, m]) => name(a, m)).join(" | ") + " |");
log("|---|" + groups.map(() => "---").join("|") + "|");
const spread = {};
for (const t of targets) {
  const cols = groups.map(([a, m]) => {
    const c = ran.filter((x) => x.target === t && x.arm === a && x.model === m).sort((x, y) => x.run - y.run);
    if (!c.length) return "-";
    const accs = c.map((x) => Math.round(x.acc * 100));
    (spread[`${a}-${m}`] ??= []).push(Math.max(...accs) - Math.min(...accs));
    const ds = c.map((x) => x.design).filter((x) => x !== null);
    return `${accs.join(" / ")}; wf ${c.filter((x) => x.wf).length}/${c.length}; d ${f1(mean(ds))}`;
  });
  log(`| ${t} (${totals[t]} tests) | ${cols.join(" | ")} |`);
}
log();
log("### Spread across runs (max minus min of acceptance %, mean over apps with 2+ runs)");
log();
for (const [a, m] of groups) {
  const s = spread[`${a}-${m}`];
  if (s) log(`- ${name(a, m)}: ${f1(mean(s))} points; worst app ${Math.max(...s)} points`);
}
log();
log("### Codegen minus plain, same model, same run (acceptance points, design points)");
log();
for (const m of ["haiku", "opus"]) {
  const d = [], g = [];
  for (const x of ran.filter((c) => c.arm === "seeded" && c.model === m)) {
    const p = ran.find((c) => c.arm === "plain" && c.model === m && c.target === x.target && c.run === x.run);
    if (!p) continue;
    d.push((x.acc - p.acc) * 100);
    if (x.design !== null && p.design !== null) g.push(x.design - p.design);
  }
  log(`- ${m}: ${d.length} pairs, acceptance ${f1(mean(d))} points (codegen better in ${d.filter((v) => v > 0).length}, worse in ${d.filter((v) => v < 0).length}); design ${f1(mean(g))} points over ${g.length} pairs`);
}
log();
log("### Statuses");
log();
const st = {};
for (const c of cells) { const k = `${c.arm}-${c.model}`; (st[k] ??= {})[c.status] = (st[k][c.status] ?? 0) + 1; }
for (const [k, v] of Object.entries(st)) log(`- ${k}: ${Object.entries(v).map(([a, b]) => `${a} ${b}`).join(", ")}`);
writeFileSync(join(RES, "summary.json"), JSON.stringify({ summary, cells: cells.map(({ fitsReason, accFirst, wfReason, ...c }) => c) }, null, 1) + "\n");
console.log(out.join("\n"));
