// The long-text screenshot matrix: every UI kit x theme x light/dark x desktop/phone, with deliberately long sample
// data, screenshotted and checked by the DOM layout probes (assets/layout-probes.js).
// usage: node trial/matrix.mjs [--subset ci|full] [--dry-run] [--kit <id,...>] [--theme <id,...>] [--layout <id,...>] [--out <dir>]
//                              [--feedback] [--reuse]
//   (after npm run build)
//
//   --subset ci    (default) every kit x {default, its extreme theme} x light/dark x desktop/phone = 24 cells. The layout
//                  rotates: a kit's default theme is drawn in one layout and its extreme theme in the other, and the
//                  next kit starts with the other one, so each kit sees sidebar and topbar and each layout both a
//                  default and an extreme theme.
//   --subset full  every kit x all 5 themes x both layouts x light/dark x desktop/phone = 120 cells (the nightly)
//   --dry-run      print the plan (builds, theme swaps, runs, cells) and stop; nothing is built or started
//   --kit, --theme keep only those kits / themes (comma separated); a development filter, the cell counts follow
//   --out          where everything goes (default out/matrix; removed first unless --reuse)
//   --feedback     also write feedback.json and feedback.md: the violations grouped "spec can fix" / "kit bug"
//   --reuse        keep out/ and the apps already built there (skips the generator build of a kit that has one)
//
// env: STEPPER_PYTHON            Python with playwright (default /home/claude/.stepper-venv/bin/python, else python3)
//      BROWSER_EXECUTABLE_PATH   the browser (default /opt/pw-browsers/chromium)
//
// Cheap on purpose. The theme is baked into a generated app at build time (src/web/ui/theme.css and theme.ts), so the
// matrix builds ONE app per kit with the generator (npm install, tsc, vite: minutes), then for each further theme or
// layout rewrites only those two files with the generator's own themeCss/themeTs (the layout is a constant in
// theme.ts too) and runs `npm run build` (vite only, about 10 s). The app is built from the longtext spec with a
// dashboard home, a board on Project, a sheet for its detail and its tasks as tabs, so every layout and page kind
// is drawn: home, board, sheet and tab pages are shot beside the ordinary six. Light and dark are not builds: trial/screenshots.py sets localStorage "panel-frame-theme" before the page
// loads, and takes both in one run. The viewport is a Playwright context option (phone: 390x844, touch, scale 1).
// Each (kit, theme, viewport) run starts a fresh copy of the app, because the sample rows are created over HTTP
// and a second run against the same in-memory database would collide on the unique fields.
//
// Output in <out>/: shots/<kit>/<theme>/<viewport>/*.png (every page, light and dark, plus the open phone menu),
// probes.json (the plan, one entry per cell, every violation), summary.md, and with --feedback feedback.json|md.
// Exit 0 when no probe reported anything and every page was captured, 1 otherwise, 2 on bad usage. The probes are
// the verdict: nothing here loosens them to turn the run green.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);

const MODES = ["light", "dark"];
const VIEWPORTS = ["desktop", "phone"];
/** The one extreme theme per kit the CI subset adds to "default". */
const EXTREME = { "panel-frame-ui": "terminal", shadcn: "dark-compact", mui: "paper" };
const LAYOUTS = ["sidebar", "topbar"];
const HOME = "dashboard";
const SPEC = join(repo, "src", "fixtures", "longtext.spec.json");
const APP_NAME = "longtext";
const GENERATE_MS = 20 * 60_000;
const VITE_MS = 5 * 60_000;
const SHOTS_MS = 15 * 60_000;
const APP_START_MS = 60_000;

const fail = (message, code = 1) => {
  console.error(message);
  process.exit(code);
};

// ── Arguments ─────────────────────────────────────────────────────────────────

const args = { subset: "ci", dryRun: false, kits: null, themes: null, layouts: null, out: join(repo, "out", "matrix"), feedback: false, reuse: false };
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  const value = () => (i + 1 < argv.length ? argv[++i] : fail(`${a} needs a value`, 2));
  if (a === "--subset") args.subset = value();
  else if (a === "--dry-run") args.dryRun = true;
  else if (a === "--kit") args.kits = value().split(",");
  else if (a === "--theme") args.themes = value().split(",");
  else if (a === "--layout") args.layouts = value().split(",");
  else if (a === "--out") args.out = resolve(value());
  else if (a === "--feedback") args.feedback = true;
  else if (a === "--reuse") args.reuse = true;
  else fail(`unknown argument ${a}. usage: node trial/matrix.mjs [--subset ci|full] [--dry-run] [--kit ids] [--theme ids] [--layout ids] [--out dir] [--feedback] [--reuse]`, 2);
}
if (!["ci", "full"].includes(args.subset)) fail(`--subset must be ci or full, not ${args.subset}`, 2);

const distOf = (p) => join(repo, "dist", p);
if (!existsSync(distOf("web/kits.js"))) fail(`${distOf("web/kits.js")} is missing: run npm run build first.`, 2);
const { KIT_IDS, THEME_IDS } = require(distOf("http/ui-options.js"));
const { themeTs, themeCss } = require(distOf("web/kits.js"));
const { themeById } = require(distOf("web/themes.js"));

for (const k of args.kits ?? []) if (!KIT_IDS.includes(k)) fail(`--kit ${k}: one of ${KIT_IDS.join(", ")}`, 2);
for (const t of args.themes ?? []) if (!THEME_IDS.includes(t)) fail(`--theme ${t}: one of ${THEME_IDS.join(", ")}`, 2);
for (const l of args.layouts ?? []) if (!LAYOUTS.includes(l)) fail(`--layout ${l}: one of ${LAYOUTS.join(", ")}`, 2);

// ── The plan ──────────────────────────────────────────────────────────────────

/**
 * Per kit, the (theme, layout) pairs it covers. The first pair of a kit is the one the generator builds (the default
 * theme in the kit's first layout); every other pair costs a theme/layout swap and a vite build.
 */
function buildPlan(subset, kits, themes, layouts) {
  const keep = (c) => (!themes || themes.includes(c.theme)) && (!layouts || layouts.includes(c.layout));
  const perKit = KIT_IDS.filter((k) => !kits || kits.includes(k)).map((kit) => {
    const first = LAYOUTS[KIT_IDS.indexOf(kit) % LAYOUTS.length];
    const other = LAYOUTS.find((l) => l !== first);
    const all = subset === "full"
      ? THEME_IDS.flatMap((theme) => [first, other].map((layout) => ({ theme, layout })))
      : [{ theme: "default", layout: first }, { theme: EXTREME[kit], layout: other }];
    const generated = all.find((c) => c.theme === "default" && c.layout === first);
    return { kit, generated, combos: all.filter(keep) };
  }).filter((k) => k.combos.length);
  const runs = perKit.flatMap(({ kit, combos }) => combos.flatMap(({ theme, layout }) => VIEWPORTS.map((viewport) => ({ kit, theme, layout, viewport }))));
  return {
    subset,
    kits: perKit,
    generatorBuilds: perKit.length,
    themeSwaps: perKit.reduce((n, k) => n + k.combos.filter((c) => c !== k.generated).length, 0),
    runs,
    cells: runs.length * MODES.length,
  };
}

const plan = buildPlan(args.subset, args.kits, args.themes, args.layouts);

function printPlan() {
  console.log(`matrix (${plan.subset}): ${plan.cells} cells = ${plan.kits.length} kit(s) x themes x layouts x ${MODES.join("/")} x ${VIEWPORTS.join("/")}`);
  console.log(`  ${plan.generatorBuilds} generator build(s), ${plan.themeSwaps} theme swap(s) + vite build, ${plan.runs.length} screenshot run(s) (each takes light and dark)`);
  for (const { kit, combos, generated } of plan.kits) {
    console.log(`  ${kit}: ${combos.map((c) => `${c.theme}+${c.layout} (${c === generated ? "generator" : "swap"})`).join(", ")}`);
    for (const c of combos) for (const v of VIEWPORTS) console.log(`    ${kit}/${c.theme}/${c.layout}/${v}: ${MODES.join(" + ")}`);
  }
}

printPlan();
if (args.dryRun) process.exit(0);

// ── Children ──────────────────────────────────────────────────────────────────

const PYTHON = process.env.STEPPER_PYTHON || (existsSync("/home/claude/.stepper-venv/bin/python") ? "/home/claude/.stepper-venv/bin/python" : "python3");
const BROWSER = process.env.BROWSER_EXECUTABLE_PATH || "/opt/pw-browsers/chromium";
const children = new Set();
let stopping = false;

function killChild(c) {
  try { process.kill(-c.proc.pid, "SIGKILL"); } catch (e) { if (e.code !== "ESRCH") throw e; }
}
for (const [sig, code] of [["SIGINT", 130], ["SIGTERM", 143]]) {
  process.on(sig, () => {
    if (stopping) return;
    stopping = true;
    console.error(`\n${sig}: stopping`);
    for (const c of children) killChild(c);
    process.exit(code);
  });
}

/** Runs a command in its own process group; resolves { code, timedOut, output }. */
function run(cmd, cmdArgs, { cwd = repo, env = process.env, timeoutMs }) {
  return new Promise((done, failed) => {
    const childEnv = { ...env };
    delete childEnv.NODE_TEST_CONTEXT;
    const proc = spawn(cmd, cmdArgs, { cwd, env: childEnv, stdio: ["ignore", "pipe", "pipe"], detached: true });
    const c = { proc };
    children.add(c);
    let output = "";
    proc.stdout.on("data", (d) => { output += d; });
    proc.stderr.on("data", (d) => { output += d; });
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; killChild(c); }, timeoutMs);
    proc.on("error", (e) => { clearTimeout(timer); children.delete(c); failed(new Error(`${cmd}: ${e.message}`)); });
    proc.on("close", (code) => { clearTimeout(timer); children.delete(c); done({ code, timedOut, output }); });
  });
}

const freePort = () => new Promise((res, rej) => {
  const s = net.createServer();
  s.on("error", rej);
  s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); });
});

/** `npm start` in appDir on a free port; resolves { base, stop } once it answers HTTP. */
async function startApp(appDir) {
  const port = await freePort();
  let output = "";
  const env = { ...process.env, PORT: String(port) };
  delete env.NODE_TEST_CONTEXT;
  delete env.PGLITE_DATA_DIR;      // in memory: every run starts empty
  const proc = spawn("npm", ["start", "--silent"], { cwd: appDir, env, stdio: ["ignore", "pipe", "pipe"], detached: true });
  const c = { proc };
  children.add(c);
  proc.stdout.on("data", (d) => { output += d; });
  proc.stderr.on("data", (d) => { output += d; });
  const stop = () => { killChild(c); children.delete(c); };
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + APP_START_MS;
  for (;;) {
    if (proc.exitCode !== null) { stop(); throw new Error(`the app exited before answering:\n${output.slice(-1500)}`); }
    try { await fetch(`${base}/`, { redirect: "manual" }); break; } catch {
      if (Date.now() > deadline) { stop(); throw new Error(`the app did not answer within ${APP_START_MS / 1000}s:\n${output.slice(-1500)}`); }
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  return { base, stop };
}

// ── Build, swap, run ──────────────────────────────────────────────────────────

if (!args.reuse) rmSync(args.out, { recursive: true, force: true });
mkdirSync(args.out, { recursive: true });

const failures = [];        // things that stopped a cell from being judged: the run fails on these too
const violations = [];
const cells = [];

/** One app per kit, built with the generator at its default theme. */
async function buildKit(kit, layout) {
  const dir = join(args.out, "apps", kit);
  const app = join(dir, "app");
  if (args.reuse && existsSync(join(app, "ui-pages.json"))) return app;
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const spec = JSON.parse(readFileSync(SPEC, "utf8"));
  spec.ui = { ...(spec.ui ?? {}), kit, theme: "default", motion: "none", layout, home: HOME };
  // Every page kind of the layouts: the first resource is a board with a sheet for its detail and its nested tasks as tabs.
  spec.resources[0].ui = { view: "board", detail: "sheet", childTabs: true };
  const specPath = join(dir, "spec.json");
  writeFileSync(specPath, JSON.stringify(spec, null, 2));
  console.log(`[${kit}] generating the app (npm install, tsc, vite)...`);
  const r = await run(process.execPath, [distOf("backend/build.js"), specPath, app, "--ui", APP_NAME], { timeoutMs: GENERATE_MS });
  writeFileSync(join(dir, "generate.log"), r.output);
  if (r.code !== 0) throw new Error(`generation failed (${r.timedOut ? "timed out" : `exit ${r.code}`}):\n${r.output.trimEnd().split("\n").slice(-15).join("\n")}`);
  return app;
}

/** Rewrites the app's theme files with the generator's own renderers and rebuilds the web bundle with vite. */
async function swapTheme(kit, app, theme, layout) {
  const t = themeById(theme);
  writeFileSync(join(app, "src/web/ui/theme.css"), themeCss(t));
  writeFileSync(join(app, "src/web/ui/theme.ts"), themeTs({ kit, theme, motion: "none", layout, home: HOME }, { layout, home: HOME }));
  const r = await run("npm", ["run", "build", "--silent"], { cwd: app, timeoutMs: VITE_MS });
  if (r.code !== 0) throw new Error(`vite build for theme ${theme} and layout ${layout} failed (${r.timedOut ? "timed out" : `exit ${r.code}`}):\n${r.output.trimEnd().split("\n").slice(-15).join("\n")}`);
}

async function shoot(kit, theme, layout, viewport, app) {
  const label = `${kit}/${theme}/${layout}/${viewport}`;
  const shots = join(args.out, "shots", kit, theme, layout, viewport);
  const probesFile = join(args.out, "runs", `${kit}.${theme}.${layout}.${viewport}.json`);
  mkdirSync(dirname(probesFile), { recursive: true });
  let server;
  try {
    server = await startApp(app);
    const r = await run(PYTHON, [join(repo, "trial", "screenshots.py"), app, server.base, shots, "--profile", "long", "--viewport", viewport,
      "--probes", probesFile, "--cell", `${kit}/${theme}/${layout}`], {
      env: { ...process.env, BROWSER_EXECUTABLE_PATH: BROWSER, PYTHONDONTWRITEBYTECODE: "1" },
      timeoutMs: SHOTS_MS,
    });
    writeFileSync(join(args.out, "runs", `${kit}.${theme}.${layout}.${viewport}.log`), r.output);
    // 0: clean. 3: violations, every page captured. 1: some page was not captured, but the ones that were are judged
    // (the probes file is written whenever the browser got that far). Anything else means nothing was judged.
    if (r.code !== 0 && r.code !== 3) {
      failures.push(`${label}: screenshots ${r.timedOut ? "timed out" : `exit ${r.code}`}: ${r.output.trimEnd().split("\n").slice(-6).join(" | ")}`);
      if (r.code !== 1 || !existsSync(probesFile)) return;
    }
    const data = JSON.parse(readFileSync(probesFile, "utf8"));
    for (const mode of MODES) {
      const mine = data.violations.filter((v) => v.mode === mode);
      cells.push({ kit, theme, layout, viewport, mode, violations: mine.length, pages: data.pages.filter((p) => p.mode === mode).length });
    }
    violations.push(...data.violations.map((v) => ({ ...v, kit, theme, layout })));
    console.log(`  ${label}: ${data.violations.length} violation(s) over ${data.pages.length} pages`);
  } catch (e) {
    failures.push(`${label}: ${e.message}`);
  } finally {
    server?.stop();
  }
}

for (const { kit, combos, generated } of plan.kits) {
  if (stopping) break;
  let app;
  try {
    app = await buildKit(kit, generated.layout);
  } catch (e) {
    failures.push(`${kit}: ${e.message}`);
    continue;
  }
  for (const combo of combos) {
    const { theme, layout } = combo;
    try {
      if (combo !== generated) {
        console.log(`[${kit}] theme ${theme}, layout ${layout}: swap + vite build`);
        await swapTheme(kit, app, theme, layout);
      } else if (args.reuse) {
        // A reused app may have been left on another theme or layout by an earlier run: put the generator's own files back.
        await swapTheme(kit, app, "default", generated.layout);
      }
    } catch (e) {
      failures.push(`${kit}/${theme}/${layout}: ${e.message}`);
      continue;
    }
    for (const viewport of VIEWPORTS) await shoot(kit, theme, layout, viewport, app);
  }
}

// ── Report ────────────────────────────────────────────────────────────────────

const byRule = (list) => {
  const m = new Map();
  for (const v of list) m.set(v.rule, (m.get(v.rule) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
};
const lines = [];
lines.push(`# Long-text matrix (${plan.subset}): ${cells.length}/${plan.cells} cells judged, ${violations.length} violation(s), ${failures.length} failure(s)`, "");
lines.push("| kit | cells | violations | by rule |", "|---|---|---|---|");
for (const { kit } of plan.kits) {
  const vs = violations.filter((v) => v.kit === kit);
  const n = cells.filter((c) => c.kit === kit).length;
  lines.push(`| ${kit} | ${n} | ${vs.length} | ${byRule(vs).map(([r, c]) => `${r} ${c}`).join(", ") || "none"} |`);
}
if (failures.length) lines.push("", "## Not judged", ...failures.map((f) => `- ${f}`));
const summary = lines.join("\n") + "\n";
writeFileSync(join(args.out, "summary.md"), summary);
writeFileSync(join(args.out, "probes.json"), JSON.stringify({ subset: plan.subset, planned: plan.cells, cells, failures, violations }, null, 2) + "\n");
if (args.feedback) {
  const fb = await run(PYTHON, [join(repo, "trial", "probe_feedback.py"), join(args.out, "probes.json"), "--format", "json", "--out", join(args.out, "feedback.json")], { timeoutMs: 60_000 });
  const md = await run(PYTHON, [join(repo, "trial", "probe_feedback.py"), join(args.out, "probes.json"), "--format", "md", "--out", join(args.out, "feedback.md")], { timeoutMs: 60_000 });
  if (fb.code !== 0 || md.code !== 0) failures.push(`feedback: ${fb.output}${md.output}`.trim());
}
console.log("\n" + summary);
if (cells.length !== plan.cells && !failures.length) failures.push(`only ${cells.length} of ${plan.cells} cells were judged`);
process.exit(violations.length || failures.length ? 1 : 0);
