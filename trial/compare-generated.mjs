// Byte-identity check: builds the generator as it was at a base commit and runs it and this checkout's build over the
// same cases, comparing everything a caller can see (solid-refactor spec.md § Story 1).
// usage: node trial/compare-generated.mjs [--base <ref>]   (after npm run build: the branch side is this repo's dist/)
// The base defaults to `git merge-base HEAD main` (main at the branch point, recomputed on every run). It is taken with
// `git archive` into a temporary folder (the repo is only read), linked to this repo's node_modules and compiled with
// this repo's tsc.
// Cases: every targets/*/spec.json, examples/**/*.spec.json and src/fixtures/*.spec.json (read from the working tree
// for both sides) x --backend typescript|python x no --ui / --ui <target folder name, else app>, each run twice into
// the same output folder (a first generation, then a regeneration). Both sides run with the gate stopped at its first
// step: an `npm` that exits 1 first on PATH, CODEGEN_PYTHON naming an interpreter that does not exist, PFU_TARBALL
// unset; everything else is inherited. Per case it compares each run's exit code, stdout and stderr (the output
// folder's path replaced by <out>) and the written tree after each run (every path and its bytes), then adds tool
// output and stray files to each tree and compares each side's check-layout output and exit code on it. For every spec
// validateApiSpec accepts it also compares renderApi(buildApiModel(spec)) from each side's dist/http/generate.js.
// Prints one line per differing case, then `compare: <N> of <N> cases identical (<T> trees)` and exits 0, or
// `compare: <D> of <N> cases differ` and exits 1. Exits 1 too when there are no cases or the base does not compile.
import { spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { cpus, tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
const USAGE = "usage: node trial/compare-generated.mjs [--base <ref>]";
/** The top-level paths a build of the generator needs; only those present at the base are archived. */
const BUILD_PATHS = ["src", "backend-runtime", "python-runtime", "web-runtime", "web-ui", "vendor", "tsconfig.json", "package.json"];
/** Tool output and stray files added to each written tree before the layout check. */
const EXTRAS = [
  "node_modules/x",
  ".venv/x",
  "migrations/versions/x.py",
  "server/__pycache__/x.pyc",
  "x.tsbuildinfo",
  "src/server/extra.custom.ts",
  "server/extra_custom.py",
  "stray.txt",
];
const RUN_TIMEOUT = 10 * 60_000;

function fail(message) {
  console.log(message);
  process.exit(1);
}

// ---------- arguments ----------
const argv = process.argv.slice(2);
let baseRef;
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === "--base" && baseRef === undefined && i + 1 < argv.length && !argv[i + 1].startsWith("--")) baseRef = argv[++i];
  else {
    console.error(USAGE);
    process.exit(1);
  }
}

const git = (...args) => spawnSync("git", ["-C", repo, ...args], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

/**
 * The base commit's full sha: --base, else `git merge-base HEAD main`. When origin/main is also known and its branch
 * point with HEAD is later (a local main behind origin/main that this branch has already merged), that one: the base
 * is main as of this branch's last merge of it, so main's own changes are never charged to the branch.
 */
function resolveBase() {
  if (baseRef !== undefined) {
    const r = git("rev-parse", "--verify", "--quiet", `${baseRef}^{commit}`);
    if (r.status !== 0 || !r.stdout.trim()) fail(`compare: --base ${baseRef} is not a commit in ${repo}`);
    return r.stdout.trim();
  }
  const points = [];
  for (const main of ["main", "origin/main"]) {
    const r = git("merge-base", "HEAD", main);
    if (r.status === 0 && r.stdout.trim()) points.push(r.stdout.trim());
  }
  if (!points.length) fail("compare: git merge-base HEAD main found no branch point; fetch main or pass --base <ref>");
  const [local, remote] = points;
  if (remote === undefined || remote === local) return local;
  return git("merge-base", "--is-ancestor", local, remote).status === 0 ? remote : local;
}

const branchDist = join(repo, "dist");
for (const f of ["backend/build.js", "backend/check-layout.js", "http/generate.js", "http/spec.js"])
  if (!existsSync(join(branchDist, f))) fail(`compare: ${join(branchDist, f)} is missing: run npm run build first`);

const base = resolveBase();
const work = mkdtempSync(join(tmpdir(), "compare-generated-"));
let cleaned = false;
const cleanup = () => {
  if (cleaned) return;
  cleaned = true;
  rmSync(work, { recursive: true, force: true });
};
process.on("exit", cleanup);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    cleanup();
    process.exit(1);
  });

// ---------- the base side: git archive, link node_modules, compile ----------
const baseRoot = join(work, "base");
mkdirSync(baseRoot);
{
  const ls = git("ls-tree", "--name-only", base);
  if (ls.status !== 0) fail(`compare: git ls-tree ${base} failed: ${ls.stderr.trim()}`);
  const present = new Set(ls.stdout.split("\n").filter(Boolean));
  const paths = BUILD_PATHS.filter((p) => present.has(p));
  const archive = spawnSync("git", ["-C", repo, "archive", base, ...paths], { maxBuffer: 1024 * 1024 * 1024 });
  if (archive.status !== 0) fail(`compare: git archive ${base} failed: ${String(archive.stderr).trim()}`);
  const tar = spawnSync("tar", ["-x", "-C", baseRoot], { input: archive.stdout });
  if (tar.status !== 0) fail(`compare: could not extract ${base}: ${String(tar.stderr).trim()}`);
  symlinkSync(join(repo, "node_modules"), join(baseRoot, "node_modules"));
  const tsc = spawnSync(join(repo, "node_modules", ".bin", "tsc"), ["-p", join(baseRoot, "tsconfig.json")], { cwd: baseRoot, encoding: "utf8" });
  if (tsc.status !== 0) fail(`compare: the base ${base.slice(0, 7)} did not compile:\n${tsc.stdout}${tsc.stderr}`);
}
const baseDist = join(baseRoot, "dist");
const SIDES = [
  { name: "base", dist: baseDist },
  { name: "branch", dist: branchDist },
];

// ---------- the environment both sides run in ----------
const bin = join(work, "bin");
mkdirSync(bin);
writeFileSync(join(bin, "npm"), "#!/bin/sh\nexit 1\n");
chmodSync(join(bin, "npm"), 0o755);
const { PFU_TARBALL: _pfu, ...inherited } = process.env;
const ENV = { ...inherited, PATH: `${bin}${process.env.PATH ? `:${process.env.PATH}` : ""}`, CODEGEN_PYTHON: join(work, "no-such-python") };

// ---------- the cases ----------
const rel = (p) => relative(repo, p).split(sep).join("/");
function specFiles() {
  const found = [];
  const targets = join(repo, "targets");
  if (existsSync(targets))
    for (const d of readdirSync(targets, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1)))
      if (d.isDirectory() && existsSync(join(targets, d.name, "spec.json"))) found.push({ path: join(targets, d.name, "spec.json"), ui: d.name });
  const walk = (dir) => {
    if (!existsSync(dir)) return;
    for (const d of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const full = join(dir, d.name);
      if (d.isDirectory()) walk(full);
      else if (d.name.endsWith(".spec.json")) found.push({ path: full, ui: "app" });
    }
  };
  walk(join(repo, "examples"));
  const fixtures = join(repo, "src", "fixtures");
  if (existsSync(fixtures))
    for (const name of readdirSync(fixtures).sort()) if (name.endsWith(".spec.json")) found.push({ path: join(fixtures, name), ui: "app" });
  return found;
}
const specs = specFiles();
const cases = [];
for (const spec of specs)
  for (const backend of ["typescript", "python"])
    for (const ui of [undefined, spec.ui]) cases.push({ spec, backend, ui, label: `${rel(spec.path)} --backend ${backend}${ui === undefined ? "" : ` --ui ${ui}`}` });

// ---------- running one side of a case ----------
/** Resolves with { status, stdout, stderr } of `node <script> ...args`; never rejects. */
function runNode(script, args) {
  return new Promise((resolveRun) => {
    const p = spawn(process.execPath, [script, ...args], { cwd: repo, env: ENV, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => p.kill("SIGKILL"), RUN_TIMEOUT);
    p.stdout.on("data", (d) => (stdout += d));
    p.stderr.on("data", (d) => (stderr += d));
    p.on("error", (e) => {
      clearTimeout(timer);
      resolveRun({ status: `error ${e.message}`, stdout, stderr });
    });
    p.on("close", (code, signal) => {
      clearTimeout(timer);
      resolveRun({ status: code ?? `signal ${signal}`, stdout, stderr });
    });
  });
}

/** Every file under dir: app-relative path -> bytes (a symlink as its target). */
function readTree(dir) {
  const tree = new Map();
  if (!existsSync(dir)) return tree;
  const walk = (d) => {
    for (const name of readdirSync(d).sort()) {
      const full = join(d, name);
      const st = lstatSync(full);
      const key = relative(dir, full).split(sep).join("/");
      if (st.isDirectory()) walk(full);
      else if (st.isSymbolicLink()) tree.set(key, Buffer.from(`symlink -> ${readlinkSync(full)}`));
      else tree.set(key, readFileSync(full));
    }
  };
  walk(dir);
  return tree;
}

const masked = (text, out) => text.split(out).join("<out>");

/** One side of a case: both runs (output and tree after each), then the layout check with the extras added. */
async function runSide(side, c, index) {
  const out = join(work, "out", side.name, String(index));
  mkdirSync(dirname(out), { recursive: true });
  const args = [c.spec.path, out, "--backend", c.backend, ...(c.ui === undefined ? [] : ["--ui", c.ui])];
  const runs = [];
  for (let n = 0; n < 2; n++) {
    const r = await runNode(join(side.dist, "backend", "build.js"), args);
    runs.push({ status: r.status, stdout: masked(r.stdout, out), stderr: masked(r.stderr, out), tree: readTree(out) });
  }
  for (const extra of EXTRAS) {
    mkdirSync(dirname(join(out, extra)), { recursive: true });
    writeFileSync(join(out, extra), "x\n");
  }
  const layout = await runNode(join(side.dist, "backend", "check-layout.js"), [out]);
  rmSync(out, { recursive: true, force: true });
  return { runs, layout: { status: layout.status, text: masked(`${layout.stdout}${layout.stderr}`, out) } };
}

/** What differs between two trees, as short phrases. */
function treeDiffs(a, b, what) {
  const diffs = [];
  for (const [path, bytes] of a) {
    const other = b.get(path);
    if (other === undefined) diffs.push(`${what}: ${path} only on base`);
    else if (!bytes.equals(other)) diffs.push(`${what}: ${path} bytes`);
  }
  for (const path of b.keys()) if (!a.has(path)) diffs.push(`${what}: ${path} only on branch`);
  return diffs;
}

let trees = 0;
async function compareCase(c, index) {
  const [a, b] = await Promise.all(SIDES.map((side) => runSide(side, c, index)));
  const diffs = [];
  for (let n = 0; n < 2; n++) {
    const which = n === 0 ? "first run" : "regeneration";
    const x = a.runs[n];
    const y = b.runs[n];
    if (x.status !== y.status) diffs.push(`${which}: exit ${x.status} vs ${y.status}`);
    if (x.stdout !== y.stdout) diffs.push(`${which}: stdout`);
    if (x.stderr !== y.stderr) diffs.push(`${which}: stderr`);
    diffs.push(...treeDiffs(x.tree, y.tree, which));
    trees++;
  }
  if (a.layout.status !== b.layout.status) diffs.push(`layout: exit ${a.layout.status} vs ${b.layout.status}`);
  if (a.layout.text !== b.layout.text) diffs.push("layout: output");
  return diffs;
}

// ---------- the v2 renderer ----------
const require = createRequire(import.meta.url);
const v2 = SIDES.map((side) => ({ generate: require(join(side.dist, "http", "generate.js")), spec: require(join(side.dist, "http", "spec.js")) }));

/**
 * null when this side's validateApiSpec refuses the spec, { threw } when parsing or validating it throws, else the
 * rendered files or renderApi's error.
 */
function renderV2(side, json) {
  let spec;
  try {
    spec = JSON.parse(json);
    if (side.spec.validateApiSpec(spec).length) return null;
  } catch (e) {
    return { threw: e instanceof Error ? e.message : String(e) };
  }
  try {
    return { files: side.generate.renderApi(side.generate.buildApiModel(spec)) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

function compareV2(json) {
  const [a, b] = v2.map((side) => renderV2(side, json));
  if (a === null && b === null) return null; // not a v2 spec on either side: no case
  if (a === null || b === null) return [`validateApiSpec ${a === null ? "refuses on base" : "refuses on branch"} only`];
  if ("threw" in a || "threw" in b) return a.threw === b.threw ? [] : ["validateApiSpec throws differently"];
  if ("error" in a || "error" in b) return a.error === b.error ? [] : ["renderApi throws differently"];
  trees++;
  const toTree = (files) => new Map([...files].map(([p, t]) => [p, Buffer.from(t)]));
  return treeDiffs(toTree(a.files), toTree(b.files), "files");
}

// ---------- run ----------
const results = new Array(cases.length);
let next = 0;
const workers = Array.from({ length: Math.max(1, Math.min(cases.length, cpus().length)) }, async () => {
  while (next < cases.length) {
    const i = next++;
    results[i] = await compareCase(cases[i], i);
  }
});
await Promise.all(workers);

const lines = [];
let total = 0;
let differing = 0;
cases.forEach((c, i) => {
  total++;
  if (results[i].length) {
    differing++;
    lines.push(`${c.label}: ${results[i].join("; ")}`);
  }
});
for (const spec of specs) {
  const diffs = compareV2(readFileSync(spec.path, "utf8"));
  if (diffs === null) continue;
  total++;
  if (diffs.length) {
    differing++;
    lines.push(`${rel(spec.path)} v2 renderApi: ${diffs.join("; ")}`);
  }
}

for (const line of lines) console.log(line);
if (total === 0) fail("compare: found no cases");
if (differing) {
  console.log(`compare: ${differing} of ${total} cases differ`);
  process.exitCode = 1;
} else console.log(`compare: ${total} of ${total} cases identical (${trees} trees)`);
