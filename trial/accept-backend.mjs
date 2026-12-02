// Phase 1's done-when in one command: generate every wired target with the backend generator and run its
// acceptance file against the app. No model call.
// usage: node trial/accept-backend.mjs [--backend typescript|python] [<target> ...]
//   (after npm run build; npm run accept:backend does both)
// Reads targets/<name>/target.json ({"spec": "<repo path>", "acceptance": "<repo path>", "backend"?: "typescript" |
// "python"}), in name order. The backend is --backend when given (for every target), else the target's "backend",
// else TypeScript. A Python target is built with --backend python into out/accept-backend-python/<name>/app. When the
// spec declares hooks or custom actions, targets/<name>/custom/ (custom-python/ for a Python build; hand-written files
// laid out as in the app) is copied into the app folder before generating, so the generator keeps them.
// Prints "<target>: <N> passed, <M> failed" per target and "<P> passed, <F> failed" last; exits 1 if any
// generation or test failed, else 0.
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repo = join(dirname(fileURLToPath(import.meta.url)), "..");
const targetsDir = join(repo, "targets");
const BACKENDS = ["typescript", "python"];
const cli = join(repo, "dist", "backend", "build.js");
const layoutCli = join(repo, "dist", "backend", "check-layout.js");
const TIMEOUT = 15 * 60_000;

if (!existsSync(cli)) {
  console.error(`${cli} is missing: run npm run build first (npm run accept:backend does).`);
  process.exit(1);
}

const known = readdirSync(targetsDir, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(join(targetsDir, d.name, "target.json")))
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
    console.error(`--backend takes "typescript" or "python", once. usage: node trial/accept-backend.mjs [--backend typescript|python] [<target> ...]`);
    process.exit(1);
  }
  cliBackend = argv[++i];
}
const unknown = asked.filter((n) => !known.includes(n));
if (unknown.length) {
  console.error(`unknown target${unknown.length > 1 ? "s" : ""}: ${unknown.join(", ")}. Known: ${known.join(", ")}`);
  process.exit(1);
}
const names = asked.length ? known.filter((n) => asked.includes(n)) : known;
if (!names.length) {
  console.error(`no target has a target.json under ${targetsDir}`);
  process.exit(1);
}

/** target.json's spec and acceptance as absolute paths and its backend (undefined: none), or a message saying what is wrong with it. */
function readTarget(name) {
  const file = join(targetsDir, name, "target.json");
  let t;
  try {
    t = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    return { error: `${file} is not valid JSON: ${e.message}` };
  }
  const paths = {};
  for (const key of ["spec", "acceptance"]) {
    const value = t?.[key];
    if (typeof value !== "string" || value === "") return { error: `${file}: "${key}" must be a repo-relative path` };
    paths[key] = join(repo, value);
    if (!existsSync(paths[key])) return { error: `${file}: "${key}" names ${value}, which does not exist` };
  }
  if (t.backend !== undefined && !BACKENDS.includes(t.backend)) return { error: `${file}: "backend" must be "typescript" or "python"` };
  return { ...paths, backend: t.backend };
}

/**
 * Whether a spec file declares anything with a custom file: hooks, custom actions or transition effects on any resource,
 * custom auth or a custom job (unreadable: false; the generator says why).
 */
function declaresCustom(specFile) {
  let spec;
  try {
    spec = JSON.parse(readFileSync(specFile, "utf8"));
  } catch {
    return false;
  }
  const resources = Array.isArray(spec?.resources) ? spec.resources : [];
  const effects = (r) => Array.isArray(r?.stateMachine?.transitions) && r.stateMachine.transitions.some((t) => t?.effect === true);
  return (
    resources.some((r) => (Array.isArray(r?.hooks) && r.hooks.length > 0) || (Array.isArray(r?.actions) && r.actions.length > 0) || effects(r)) ||
    spec?.auth?.custom === true ||
    (Array.isArray(spec?.jobs) && spec.jobs.some((j) => j?.custom === true))
  );
}

/** How many tests an acceptance file declares: a failed generation counts them all as not passed. */
const testCount = (file) => Math.max(1, (readFileSync(file, "utf8").match(/^\s*test\(/gm) ?? []).length);

// Under an outer `node --test`, NODE_TEST_CONTEXT makes the child report to that runner instead of printing TAP.
const { NODE_TEST_CONTEXT: _outer, ...testEnv } = process.env;

let passed = 0;
let failed = 0;
const report = (name, pass, fail) => {
  passed += pass;
  failed += fail;
  console.log(`${name}: ${pass} passed, ${fail} failed`);
};

for (const name of names) {
  const target = readTarget(name);
  if (target.error) {
    console.log(target.error);
    report(name, 0, 1);
    continue;
  }
  const python = (cliBackend ?? target.backend ?? "typescript") === "python";
  const out = join(repo, "out", python ? "accept-backend-python" : "accept-backend", name);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const app = join(out, "app");
  const custom = join(targetsDir, name, python ? "custom-python" : "custom");
  if (existsSync(custom) && declaresCustom(target.spec)) cpSync(custom, app, { recursive: true });

  const genArgs = [cli, target.spec, app, ...(python ? ["--backend", "python"] : [])];
  const gen = spawnSync(process.execPath, genArgs, { cwd: repo, encoding: "utf8", timeout: TIMEOUT, maxBuffer: 256 << 20 });
  if (gen.status !== 0) {
    console.log(`${name}: generation failed (${gen.error ? gen.error.message : `exit ${gen.status ?? gen.signal}`}):`);
    console.log(`${gen.stdout ?? ""}${gen.stderr ?? ""}`.trimEnd());
    report(name, 0, testCount(target.acceptance));
    continue;
  }
  // The generator owns the layout: every file must be generated and unedited, custom or kept.
  const lay = spawnSync(process.execPath, [layoutCli, app], { cwd: repo, encoding: "utf8" });
  if (lay.status !== 0) {
    console.log(`${name}: layout check failed (exit ${lay.status ?? lay.signal}):`);
    console.log(`${lay.stdout ?? ""}${lay.stderr ?? ""}`.trimEnd());
    report(name, 0, testCount(target.acceptance));
    continue;
  }

  const acc = spawnSync(process.execPath, ["--test", "--test-reporter=tap", target.acceptance], {
    cwd: repo,
    env: { ...testEnv, APP_DIR: app },
    encoding: "utf8",
    timeout: TIMEOUT,
    maxBuffer: 256 << 20,
  });
  const tap = `${acc.stdout ?? ""}${acc.stderr ?? ""}`;
  const tapFile = join(out, "acceptance.tap");
  writeFileSync(tapFile, tap);
  const pass = Number(/^# pass (\d+)/m.exec(acc.stdout ?? "")?.[1] ?? 0);
  let fail = Number(/^# fail (\d+)/m.exec(acc.stdout ?? "")?.[1] ?? 0);
  // A run that ended badly without reporting a failure (a crash, a timeout), or that reported no test at all,
  // still counts as one failure.
  if ((acc.status !== 0 || pass === 0) && fail === 0) fail = 1;
  if (fail > 0) console.log(`${name}: acceptance output in ${tapFile}${acc.error ? ` (${acc.error.message})` : ""}`);
  report(name, pass, fail);
}

console.log(`${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
