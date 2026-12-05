#!/usr/bin/env node
// The design score of WP2.8 (implementation-plan.md, product-owner.md §"The design score"), per judged cell, 0 to 100:
//   40% automated: the finish gate's layout probes (assets/layout-probes.js, via tools/screenshots.py) over the
//        long and ordinary sample profiles x desktop and phone, plus axe-core, on the app's own pages, as five
//        equally weighted parts: overflow, axe, title column, density fit, phone nav (see `automated`).
//   60% rubric: claude-opus-5-5 with screenshots, blind to the arm. For each (target, model) the plain and the codegen
//        app of the same run are shown together as "App A" and "App B" in a random order, screenshots only (file names
//        never leave this process), and scored 0 to 4 on seven criteria. Two independent calls, the order drawn again
//        for each, are averaged.
//
// usage: node trial/phase4/design-score.mjs --runs <PHASE4_RUNS of one run> --results <its results dir>
//          [--stage probes|judge|all] [--cells <cell>...] [--jobs N] [--judge-model opus|haiku] [--seed S]
//   probes  per cell with an app: starts it (once for each profile x viewport), runs trial/phase4/design-probes.py, keeps
//           <cellDir>/design/probes.<profile>.<viewport>.json and the PNGs, writes <results>/design/<cell>.json (automated)
//   judge   per (target, model) with at least one app that has PNGs: two calls; adds the rubric and the final score
// Spend of the judge calls goes to <results>/../design-ledger.jsonl, one line per call.
// env: STEPPER_PYTHON, BROWSER_EXECUTABLE_PATH, FONTCONFIG_FILE (the screenshot font), AXE_JS (default
//      /home/claude/trial-tools/node_modules/axe-core/axe.min.js; npm i axe-core there).
import { spawn } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { MODELS, runClaude, streamUserMessage } from "./claude.mjs";
import { shotRoles } from "../shot-roles.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..", "..");
const PYTHON = process.env.STEPPER_PYTHON || "/home/claude/.stepper-venv/bin/python";
const AXE = process.env.AXE_JS || "/home/claude/trial-tools/node_modules/axe-core/axe.min.js";
const PROFILES = ["default", "long"];
const VIEWPORTS = ["desktop", "phone"];
export const CRITERIA = ["identity", "hierarchy", "density", "copy", "destructive", "responsive", "theme"];
const CALL_CAP = 1.5;

// ── Pure scoring (unit-tested in design-score.test.mjs) ───────────────────────

const OVERFLOW = new Set(["page-hscroll", "offscreen", "box-overflow", "clipped-text", "table-cell", "heading-lines", "overlap", "dialog-fits"]);
const PHONE_NAV = new Set(["phone-nav", "nav-landmark", "nav-link-name", "no-permanent-drawer-on-phone"]);
const clamp = (n) => Math.max(0, Math.min(100, n));
const round1 = (n) => Math.round(n * 10) / 10;

/**
 * The automated half. `runs` is [{profile, viewport, violations}]; `compact` says whether the request asked for a compact
 * density (the dark-compact and terminal themes). Five parts, each 0 to 100, equally weighted:
 *   overflow    100 - 5 per distinct (rule, page, profile, viewport) overflow violation
 *   axe         100 - 5 per distinct (axe rule, page kind) serious or critical violation, over all four runs
 *   title       100 x the share of list pages (default, desktop) with a human title and detail pages with no UUID heading
 *   density     100 x the share of list pages (default, desktop) whose median row is 28-44 px (compact) or 36-80 px
 *   phoneNav    100, minus 50 for each distinct phone nav rule violated at phone width
 * A run that is missing (the app did not start) scores 0 on every part: `missing` lists it.
 */
export function automated(runs, { compact = false } = {}) {
  const have = (p, v) => runs.find((r) => r.profile === p && r.viewport === v);
  const missing = PROFILES.flatMap((p) => VIEWPORTS.filter((v) => !have(p, v)).map((v) => `${p}.${v}`));
  if (missing.length === PROFILES.length * VIEWPORTS.length) {
    return { score: 0, parts: { overflow: 0, axe: 0, title: 0, density: 0, phoneNav: 0 }, missing, counts: {} };
  }
  const overflow = new Set();
  const axe = new Set();
  const phoneRules = new Set();
  const titleBad = new Set();
  const titlePages = new Set();
  const densityPages = new Map();
  for (const r of runs) {
    for (const v of r.violations) {
      const page = v.page ?? "";
      const kind = page.replace(/^.*-(?=[a-z-]+$)/, "");
      if (OVERFLOW.has(v.rule)) overflow.add(`${v.rule}|${page}|${r.profile}|${r.viewport}`);
      else if (v.rule.startsWith("axe:")) axe.add(`${v.rule}|${kind}`);
      else if (v.rule === "axe-error") axe.add(`axe-error|${page}`);
      else if (r.viewport === "phone" && PHONE_NAV.has(v.rule)) phoneRules.add(v.rule === "nav-link-name" ? "nav-landmark" : v.rule);
    }
    if (r.profile === "default" && r.viewport === "desktop") {
      for (const v of r.violations) {
        const page = v.page ?? "";
        if (v.rule === "heading-uuid") titleBad.add(page);
        if (v.rule === "metric:title-uuid" || v.rule === "metric:no-title") titleBad.add(page);
        if (v.rule === "metric:row-height" && page.endsWith("-list")) {
          const h = Number(v.detail);
          const m = densityPages.get(page) ?? [];
          m.push(h);
          densityPages.set(page, m);
          titlePages.add(page);
        }
      }
    }
  }
  const lists = [...densityPages.keys()];
  const fits = lists.filter((p) => {
    const h = Math.min(...densityPages.get(p));
    return compact ? h >= 28 && h <= 44 : h >= 36 && h <= 80;
  }).length;
  const details = new Set();
  for (const r of runs.filter((x) => x.profile === "default" && x.viewport === "desktop")) for (const v of r.violations) if (v.page?.endsWith("-detail")) details.add(v.page);
  const nTitle = lists.length + [...titleBad].filter((p) => p.endsWith("-detail")).length;
  const bad = [...titleBad].length;
  const parts = {
    overflow: clamp(100 - 5 * overflow.size),
    axe: clamp(100 - 5 * axe.size),
    title: lists.length ? clamp(100 * (1 - bad / Math.max(nTitle, 1))) : 0,
    density: lists.length ? 100 * (fits / lists.length) : 0,
    phoneNav: clamp(100 - 50 * phoneRules.size),
  };
  const part = (name) => (missing.length ? parts[name] * (1 - missing.length / (PROFILES.length * VIEWPORTS.length)) : parts[name]);
  const score = round1(Object.keys(parts).reduce((n, k) => n + part(k), 0) / 5);
  return { score, parts: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, round1(v)])), missing, counts: { overflow: overflow.size, axe: axe.size, titleBad: bad, lists: lists.length, listsFitting: fits, phoneNav: [...phoneRules] } };
}

/** Mean of the criteria of each call, each criterion 0 to 4, as 0 to 100; `calls` is [{[criterion]: n}]. */
export function rubricScore(calls) {
  const per = Object.fromEntries(CRITERIA.map((c) => [c, calls.reduce((n, x) => n + x[c], 0) / calls.length]));
  return { criteria: per, score: round1((CRITERIA.reduce((n, c) => n + per[c], 0) / CRITERIA.length / 4) * 100) };
}

/** 0.4 x automated + 0.6 x rubric. */
export const finalScore = (auto, rubric) => round1(0.4 * auto + 0.6 * rubric);

/** A reproducible coin for (key): true or false. */
export function coin(key) {
  return createHash("sha256").update(key).digest()[0] % 2 === 0;
}

// ── Probes stage ──────────────────────────────────────────────────────────────

const arg = (name) => { const i = process.argv.indexOf(name); return i < 0 ? null : process.argv[i + 1]; };
function list(name) {
  const i = process.argv.indexOf(name);
  if (i < 0) return null;
  const out = [];
  for (let j = i + 1; j < process.argv.length && !process.argv[j].startsWith("--"); j++) out.push(process.argv[j]);
  return out;
}

function exec(cmd, args, { cwd, env, timeoutMs }) {
  return new Promise((res) => {
    let out = "";
    const c = spawn(cmd, args, { cwd, env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    const t = setTimeout(() => { try { process.kill(-c.pid, "SIGKILL"); } catch { /* gone */ } }, timeoutMs);
    c.stdout.on("data", (d) => { out += d; });
    c.stderr.on("data", (d) => { out += d; });
    c.on("close", (code) => { clearTimeout(t); res({ code, out }); });
    c.on("error", (e) => { clearTimeout(t); res({ code: -1, out: String(e) }); });
  });
}

const cellParts = (cell) => { const [arm, model, ...t] = cell.split("-"); return { arm, model, target: t.join("-") }; }; // targets have no "-" except none today
const cellDir = (runs, c) => { const p = cellParts(c); return join(runs, p.arm, p.target, p.model); };

function compactRequested(target) {
  try {
    const t = JSON.parse(readFileSync(join(REPO, "targets", target, "target.json"), "utf8"));
    const spec = JSON.parse(readFileSync(join(REPO, t.spec ?? `targets/${target}/spec.json`), "utf8"));
    return ["dark-compact", "terminal"].includes(spec?.ui?.theme);
  } catch { return false; }
}

/** The app's dependencies, when a run pruned them (node_modules, .venv): what the judge installs, installed again. */
async function ensureInstalled(app) {
  const env = { ...process.env };
  if (!existsSync(join(app, "node_modules"))) {
    const r = await exec("npm", ["install", "--no-audit", "--no-fund"], { cwd: app, env, timeoutMs: 15 * 60_000 });
    if (r.code !== 0) throw new Error(`npm install failed: ${r.out.trim().split("\n").slice(-2).join(" | ")}`);
  }
  if (!existsSync(join(app, "dist")) && existsSync(join(app, "package.json"))) {
    // the UI is served from dist/: a pruned app builds it again, as the judge did (a failed build is the app's, and its pages are then not captured)
    await exec("npm", ["run", "build"], { cwd: app, env, timeoutMs: 10 * 60_000 });
  }
  if (existsSync(join(app, "requirements.txt")) && !existsSync(join(app, ".venv"))) {
    const py = process.env.CODEGEN_PYTHON || "python3.13";
    let r = await exec(py, ["-m", "venv", ".venv"], { cwd: app, env, timeoutMs: 5 * 60_000 });
    if (r.code === 0) r = await exec(join(app, ".venv", "bin", "pip"), ["install", "-q", "-r", "requirements.txt"], { cwd: app, env, timeoutMs: 15 * 60_000 });
    if (r.code !== 0) throw new Error(`python install failed: ${r.out.trim().split("\n").slice(-2).join(" | ")}`);
  }
}

async function probeCell(runs, results, cell) {
  const dir = cellDir(runs, cell);
  const app = join(dir, "app");
  const ref = join(dir, "judge", "reference");
  const out = join(dir, "design");
  const target = cellParts(cell).target;
  const resultFile = join(results, "design", `${cell}.json`);
  mkdirSync(dirname(resultFile), { recursive: true });
  const runsData = [];
  const notes = [];
  if (existsSync(join(app, "package.json")) && existsSync(join(ref, "ui-pages.json"))) {
    try { await ensureInstalled(app); } catch (e) { notes.push(String(e.message).slice(0, 300)); }
    const { startApp } = createRequire(import.meta.url)(join(REPO, "dist", "finish", "start-app.js"));
    const specPath = join(REPO, JSON.parse(readFileSync(join(REPO, "targets", target, "target.json"), "utf8")).spec);
    const env = { ...process.env, PYTHONDONTWRITEBYTECODE: "1", SCREENSHOT_ROLES: shotRoles(specPath) };
    for (const profile of PROFILES) {
      for (const viewport of VIEWPORTS) {
        let started = null;
        try {
          started = await startApp(app, { anyApp: true, timeoutMs: 90_000 });
        } catch (e) { notes.push(`${profile}.${viewport}: the app did not start: ${String(e.message).split("\n")[0]}`); continue; }
        try {
          const shots = join(out, "shots", profile, viewport);
          const probes = join(out, `probes.${profile}.${viewport}.json`);
          const r = await exec(PYTHON, [join(HERE, "design-probes.py"), ref, started.base, shots, "--axe", AXE, "--profile", profile, "--viewport", viewport, "--probes", probes, "--cell", cell], { cwd: REPO, env, timeoutMs: 15 * 60_000 });
          if (existsSync(probes)) runsData.push({ profile, viewport, violations: JSON.parse(readFileSync(probes, "utf8")).violations });
          else notes.push(`${profile}.${viewport}: no probes file (exit ${r.code}): ${r.out.trim().split("\n").slice(-2).join(" | ").slice(0, 300)}`);
          if (r.code === 1) notes.push(`${profile}.${viewport}: ${(r.out.match(/not captured \((\d+)\)/) ?? [])[0] ?? "some pages not captured"}`);
        } finally { await started.stop(); }
      }
    }
  } else notes.push("no app or no reference to probe");
  // An app that starts but refuses the reference's sample rows cannot be photographed: that is "not scored", not a 0
  // (a rule the request gave, such as a serial pattern, can be stricter than the sample). An app that does not start or
  // build scores 0.
  const refused = notes.find((n) => n.includes("could not create the sample rows"));
  const auto = !runsData.length && refused
    ? { score: null, unscored: refused.replace(/^[^:]*: no probes file \(exit \d+\): /, "").slice(0, 200), parts: {}, missing: [], counts: {} }
    : automated(runsData, { compact: compactRequested(target) });
  writeFileSync(resultFile, JSON.stringify({ cell, automated: auto, notes }, null, 2) + "\n");
  console.log(`${cell}: automated ${auto.score ?? "not scored"}${notes.length ? ` (${notes.length} note(s))` : ""}`);
}

// ── Judge stage ───────────────────────────────────────────────────────────────

/** The PNGs of one cell shown to the judge, in order, each with what it is (never a file name). */
export function imageSet(runs, cell) {
  const base = join(cellDir(runs, cell), "design", "shots");
  const refPages = join(cellDir(runs, cell), "judge", "reference", "ui-pages.json");
  if (!existsSync(refPages)) return [];
  const pages = JSON.parse(readFileSync(refPages, "utf8")).pages;
  const first = pages.find((p) => p.page === "list")?.resource;
  if (!first) return [];
  const want = [
    ["default", "desktop", `${first}-list-light.png`, "the list page, desktop, light theme"],
    ["default", "desktop", `${first}-detail-light.png`, "the detail page of one record, desktop, light theme"],
    ["default", "desktop", `${first}-new-invalid-light.png`, "the new form after submitting it empty, desktop, light theme"],
    ["default", "desktop", `${first}-delete-light.png`, "the delete confirmation, desktop, light theme"],
    ["default", "desktop", `${first}-list-dark.png`, "the list page, desktop, dark theme"],
    ["long", "desktop", `${first}-list-light.png`, "the list page with very long names and text in the rows, desktop, light theme"],
    ["default", "phone", `${first}-list-light.png`, "the list page on a phone (390 px wide), light theme"],
    ["default", "phone", `${first}-menu-open-light.png`, "a phone page with the menu open"],
  ];
  return want.map(([profile, viewport, file, what]) => {
    let f = join(base, profile, viewport, file);
    if (!existsSync(f) && file.includes("menu-open")) {
      const d = join(base, profile, viewport);
      const alt = existsSync(d) ? readdirSync(d).find((n) => n.includes("menu-open-light")) : null;
      if (alt) f = join(d, alt);
    }
    return existsSync(f) ? { path: f, what } : null;
  }).filter(Boolean);
}

/** The PNG shrunk to at most 800 px wide and 1600 px tall (PIL, from the screenshot venv), as base64. */
async function shrink(file) {
  const r = await exec(PYTHON, ["-c", "import sys,base64,io\nfrom PIL import Image\nim=Image.open(sys.argv[1]).convert('RGB')\nim.thumbnail((800,1600))\nb=io.BytesIO();im.save(b,'PNG',optimize=True);sys.stdout.write(base64.b64encode(b.getvalue()).decode())", file], { cwd: REPO, env: process.env, timeoutMs: 60_000 });
  if (r.code !== 0) throw new Error(`could not shrink ${file}: ${r.out.slice(-200)}`);
  return r.out.trim();
}

const SCHEMA = (apps) => ({
  type: "object", additionalProperties: false, required: [...apps, "notes"],
  properties: {
    ...Object.fromEntries(apps.map((a) => [a, { type: "object", additionalProperties: false, required: CRITERIA, properties: Object.fromEntries(CRITERIA.map((c) => [c, { type: "integer", minimum: 0, maximum: 4 }])) }])),
    notes: { type: "string" },
  },
});

const RUBRIC = `Score each app 0 to 4 on seven criteria (0 = broken or absent, 1 = poor, 2 = acceptable, 3 = good, 4 = what a careful designer would ship):
- identity: records are recognised by a human name or title (never a UUID or a bare id) in list rows, headings and links; the first column tells you what the row is.
- hierarchy: the eye knows where to go: one clear page title, primary action stands out from secondary, status reads at a glance, spacing and type sizes rank the content.
- density: the density fits what the request asked for (a compact request wants tight rows and small gaps; otherwise comfortable): no wasted space, no cramped text, no cut-off columns, no wrapped one-word cells.
- copy: labels, buttons, empty states and error messages are written for people (field labels, not field names; "Name is required", not "name must not be blank"); no machine text.
- destructive: delete and other irreversible moves carry weight: visually distinct, kept apart from edit, a confirmation that names the record and says what happens.
- responsive: on the phone nothing overflows sideways, the navigation is reachable (a menu), tap targets are usable, the content stays readable.
- theme: the app looks like the UI kit, theme and character the request asked for, in both light and dark: consistent tokens, readable contrast, nothing left unstyled.
Judge only what the screenshots show. Do not guess which tool or person built either app. Be strict and use the whole 0 to 4 range; give one short sentence per app in notes.`;

function lookOf(target) {
  const md = readFileSync(join(REPO, "targets", target, "requests.md"), "utf8");
  const look = /## The look\n([\s\S]*?)(\n## |$)/.exec(md)?.[1].trim() ?? "";
  const intro = md.split("\n## ")[0].replace(/^# .*\n/, "").trim().split("\n\n").slice(0, 2).join("\n\n");
  return { look, intro };
}

async function judgePair(runs, results, ledger, runNo, target, model, arms, judgeModel) {
  const cells = arms.map((arm) => ({ arm, cell: `${arm}-${model}-${target}` }));
  const have = [];
  for (const c of cells) {
    const files = imageSet(runs, c.cell);
    const auto = join(results, "design", `${c.cell}.json`);
    const ok = files.length >= 3 && existsSync(auto) && JSON.parse(readFileSync(auto, "utf8")).automated?.score !== null;
    if (ok) have.push({ ...c, files }); else c.none = true;
  }
  const out = {};
  const { look, intro } = lookOf(target);
  const calls = [];
  for (let n = 0; n < 2 && have.length; n++) {
    const order = have.length === 2 && coin(`${runNo}|${target}|${model}|${n}`) ? [have[1], have[0]] : [...have];
    const labels = order.map((_, i) => String.fromCharCode(65 + i));
    const content = [
      `You are a senior product designer comparing ${order.length === 2 ? "two builds" : "one build"} of the same small business app. The app was built from this request:\n\n${intro}\n\nThe look that was asked for: ${look}\n\n${RUBRIC}\n`,
    ];
    const images = [];
    for (let i = 0; i < order.length; i++) {
      content.push(`\n=== App ${labels[i]} ===`);
      for (let j = 0; j < order[i].files.length; j++) {
        content.push(`App ${labels[i]}, image ${j + 1}: ${order[i].files[j].what}`);
        images.push(await shrink(order[i].files[j].path));
      }
    }
    // The text and the images alternate by the stream-json message: one text block, then the images in the same order.
    const text = content.join("\n");
    const r = await runClaude({
      args: ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--model", MODELS[judgeModel], "--max-budget-usd", String(CALL_CAP), "--tools", "", "--strict-mcp-config", "--json-schema", JSON.stringify(SCHEMA(labels))],
      cwd: REPO, env: process.env, timeoutMs: 8 * 60_000, cap: CALL_CAP, input: streamUserMessage(text, images),
    });
    appendFileSync(ledger, JSON.stringify({ run: runNo, target, model, call: n, costUsd: r.costUsd, costEstimated: r.costEstimated, at: new Date().toISOString() }) + "\n");
    const so = r.structuredOutput;
    if (!so || typeof so !== "object") { calls.push({ error: `no structured output (${r.subtype}, ${r.exitCode})`, costUsd: r.costUsd }); continue; }
    calls.push({ order: order.map((o) => o.arm), scores: Object.fromEntries(order.map((o, i) => [o.arm, so[labels[i]]])), notes: so.notes, costUsd: r.costUsd });
  }
  for (const c of cells) {
    const f = join(results, "design", `${c.cell}.json`);
    if (!existsSync(f)) continue;
    const d = JSON.parse(readFileSync(f, "utf8"));
    const good = calls.filter((x) => x.scores?.[c.arm]);
    if (d.automated.score === null) { d.rubric = null; d.score = null; writeFileSync(f, JSON.stringify(d, null, 2) + "\n"); console.log(`${c.cell}: not scored (${d.automated.unscored})`); continue; }
    const rubric = c.none ? { criteria: Object.fromEntries(CRITERIA.map((k) => [k, 0])), score: 0 } : good.length ? rubricScore(good.map((x) => x.scores[c.arm])) : null;
    d.rubric = rubric ? { ...rubric, calls: good.length, judge: MODELS[judgeModel], blind: true } : { error: "no judge call returned scores", calls: 0 };
    d.judgeNotes = calls.map((x) => ({ order: x.order, notes: x.notes, error: x.error }));
    d.score = rubric ? finalScore(d.automated.score, rubric.score) : null;
    writeFileSync(f, JSON.stringify(d, null, 2) + "\n");
    console.log(`${c.cell}: automated ${d.automated.score}, rubric ${rubric?.score ?? "n/a"}, design ${d.score ?? "n/a"}`);
  }
}

async function main() {
  const runs = resolve(arg("--runs") ?? "");
  const results = resolve(arg("--results") ?? "");
  if (!arg("--runs") || !arg("--results")) { console.error("usage: node trial/phase4/design-score.mjs --runs <dir> --results <dir> [--stage probes|judge|all] [--cells <cell>...] [--jobs N] [--judge-model opus|haiku] [--run-no K]"); return 2; }
  const stage = arg("--stage") ?? "all";
  const jobs = Number(arg("--jobs") ?? 2);
  const judgeModel = arg("--judge-model") ?? "opus";
  const runNo = Number(arg("--run-no") ?? 1);
  const resultFiles = existsSync(join(results, "runs")) ? readdirSync(join(results, "runs")).filter((n) => n.endsWith(".json")).map((n) => n.slice(0, -5)).sort() : [];
  const cells = list("--cells") ?? resultFiles;
  if (stage !== "judge") {
    const queue = [...cells];
    const skip = process.argv.includes("--skip-existing");
    await Promise.all(Array.from({ length: jobs }, async () => {
      for (let c; (c = queue.shift());) {
        if (skip && existsSync(join(results, "design", `${c}.json`))) continue; // --skip-existing: keep what an earlier pass measured
        await probeCell(runs, results, c);
      }
    }));
  }
  if (stage !== "probes") {
    const ledger = join(results, "..", "design-ledger.jsonl");
    const groups = new Map();
    const done = (c) => { try { const d = JSON.parse(readFileSync(join(results, "design", `${c}.json`), "utf8")); return d.rubric !== undefined || d.automated?.score === null; } catch { return false; } };
    for (const c of cells) { const p = cellParts(c); const k = `${p.target}|${p.model}`; groups.set(k, [...(groups.get(k) ?? []), p.arm]); }
    const queue = [...groups.keys()].filter((k) => { const [t, m] = k.split("|"); return !(process.argv.includes("--skip-existing") && groups.get(k).every((a) => done(`${a}-${m}-${t}`))); });
    await Promise.all(Array.from({ length: jobs }, async () => {
      for (let k; (k = queue.shift());) {
        const [target, model] = k.split("|");
        await judgePair(runs, results, ledger, runNo, target, model, ["plain", "seeded"].filter((a) => groups.get(k).includes(a)), judgeModel);
      }
    }));
  }
  return 0;
}

if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) main().then((c) => { process.exitCode = c; }, (e) => { console.error(e); process.exitCode = 1; });
