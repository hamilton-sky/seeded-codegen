// CLI: node dist/backend/build.js <spec.json> <outDir> [--ui <name>] [--backend typescript|python] [--force]
// Validates the spec (printing model-readable errors and exiting 2 if invalid), renders the house-stack app,
// then gates it in the app folder: npm install, drizzle-kit generate, strict tsc and the generated tests.
// With --ui it also checks the name and the vendored panel-frame-ui tarball, renders the UI over the backend,
// copies the tarball to <outDir>/vendor/, and the gate adds strict tsc for the web code and vite build.
// A spec's `checks` need --ui: they are validated with the stepper (src/web/stepper-tools.ts) before anything is
// written, one "- checks[<i>] ..." line per problem and exit 2, or exit 3 when the stepper cannot be run.
// Before writing, regen.ts plans against the previous run's .codegen-manifest.json and .codegen-keep; a plan that
// would lose a hand edit, or that cannot be made safely, prints one "- " line per path and exits 4, writing nothing.
// If applying the plan stops halfway (a file changed after planning), it also exits 4, and the "- " line says how
// many files were already written or deleted and that running the same command again finishes the generation.
// With --backend python it renders the Python app (src/backend/python/render.ts) instead, writes it and the
// server/<module>_custom.py stubs through the same plan, and gates it with Python: a venv made with CODEGEN_PYTHON (default python3.13), the pinned requirements,
// Alembic, ruff, mypy (strict) and the generated pytest tests. With --ui the Python app carries the same UI files (and kit
// tarball) as the TypeScript --ui app, and its gate adds npm install, tsc (web), vite build and the web tests before
// pytest. --backend typescript, or none, is today's code path.
// A spec using a business rule the Python backend does not render (src/backend/python/render.ts PYTHON_FEATURES) is
// refused with --backend python: one "- " line naming those rules and --backend typescript, exit 2, nothing written.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { buildApiModel } from "../http/generate";
import { type ApiSpec, type Check, validateHouseSpec } from "../http/spec";
import { renderWeb, uiNameErrors, uiSpecErrors } from "../web/render";
import { KITS, uiOptions } from "../web/kits";
import { type Issue, validateWorkflows } from "../web/stepper-tools";
import { PFU_TARBALL_NAME, readPfuTarball, REPO_PFU_TARBALL } from "../web/vendor";
import { renderPythonBackend } from "./python/render";
import { renderPythonCustomStubs } from "./python/render-custom";
import { renderBackend } from "./render";
import { renderCustomStubs } from "./render-custom";
import { applyRegen, type Content, planRegen } from "./regen";

type Backend = "typescript" | "python";

/**
 * <spec.json> <outDir>, then --ui <name>, --backend typescript|python and --force at most once each, in any order;
 * null when not that.
 */
function parseArgs(argv: string[]): { specPath: string; outArg: string; ui?: string; backend?: Backend; force: boolean } | null {
  const [specPath, outArg, ...rest] = argv;
  if (!specPath || !outArg || specPath.startsWith("--") || outArg.startsWith("--")) return null;
  let ui: string | undefined;
  let backend: Backend | undefined;
  let force = false;
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === "--force" && !force) force = true;
    else if (rest[i] === "--ui" && ui === undefined && i + 1 < rest.length) ui = rest[++i]!;
    else if (rest[i] === "--backend" && backend === undefined && (rest[i + 1] === "typescript" || rest[i + 1] === "python")) backend = rest[++i] as Backend;
    else return null;
  }
  return { specPath, outArg, ui, backend, force };
}

const args = parseArgs(process.argv.slice(2));
if (!args) {
  console.error("usage: build <spec.json> <outDir> [--ui <name>] [--backend typescript|python] [--force]");
  process.exit(1);
}
const { specPath, outArg, ui, force } = args;
const python = args.backend === "python";
if (ui !== undefined) {
  const errors = uiNameErrors(ui);
  if (errors.length) {
    console.log(errors.map((e) => `- ${e}`).join("\n"));
    process.exit(2);
  }
}
const outDir = resolve(outArg);
let spec: ApiSpec;
try {
  spec = JSON.parse(readFileSync(specPath, "utf8")) as ApiSpec;
} catch (e) {
  console.log(`- The spec is not valid JSON: ${(e as Error).message}`);
  process.exit(2);
}

/** validateHouseSpec assumes the schema's shape; check the parts it walks so a wrong shape is a message, not a crash. */
function shapeErrors(value: unknown): string[] {
  const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
  if (!isObject(value) || !Array.isArray(value.resources)) return [`The spec must be a JSON object with a "resources" array.`];
  const errors: string[] = [];
  value.resources.forEach((r: unknown, i: number) => {
    if (!isObject(r)) return errors.push(`resources[${i}] must be an object.`);
    for (const key of ["name", "path"]) if (typeof r[key] !== "string") errors.push(`resources[${i}].${key} must be a string.`);
    for (const key of ["fields", "refs", "operations", "filters", "counters"]) if (!Array.isArray(r[key])) errors.push(`resources[${i}].${key} must be an array.`);
    for (const key of ["hooks", "actions"]) if (r[key] !== undefined && !Array.isArray(r[key])) errors.push(`resources[${i}].${key} must be an array when present.`);
    return undefined;
  });
  return errors;
}

/** The backend's files, with the UI's merged over them when --ui is given. */
function render(spec: ApiSpec): Map<string, string> {
  const model = buildApiModel(spec);
  if (python) return renderPythonBackend(model, { ui, checks: spec.checks, uiOptions: spec.ui });
  const files = renderBackend(model);
  if (ui !== undefined) for (const [path, text] of renderWeb(model, ui, spec.checks, spec.ui)) files.set(path, text);
  return files;
}

let files: Map<string, string>;
let stubs: Map<string, string>;
let resourceCount: number;
try {
  const errors = shapeErrors(spec);
  if (!errors.length) errors.push(...validateHouseSpec(spec));
  if (errors.length) {
    console.log(errors.map((e) => `- ${e}`).join("\n"));
    process.exit(2);
  }
  const model = buildApiModel(spec);
  if (ui !== undefined) {
    const uiErrors = uiSpecErrors(model);
    if (uiErrors.length) {
      console.log(uiErrors.map((e) => `- ${e}`).join("\n"));
      process.exit(2);
    }
  }
  resourceCount = model.resources.length;
  files = render(spec);
  stubs = python ? renderPythonCustomStubs(model) : renderCustomStubs(model);
} catch (e) {
  // A spec the schema allows but the generator cannot turn into code (e.g. two paths giving one table name).
  console.log(`- ${(e as Error).message}`);
  process.exit(2);
}
if (JSON.stringify([...files]) !== JSON.stringify([...render(spec)])) throw new Error("rendering is not deterministic");

/** The vendored panel-frame-ui tarball, checked against its pinned sha256 before anything is written. */
let tarball: Buffer | undefined;
// A spec's `ui` only says how the UI looks: a build without --ui ignores it (the backend is the same either way).
if (ui !== undefined && KITS[uiOptions(spec.ui).kit].tarball) {
  const read = readPfuTarball(process.env.PFU_TARBALL || REPO_PFU_TARBALL);
  if ("error" in read) {
    console.log(`- ${read.error}`);
    process.exit(2);
  }
  tarball = read.bytes;
}

// A spec's checks are workflows in the app's stepper site, so they need --ui; before anything is written, the stepper
// validates them with the app's own site installed (spec.md § Decisions, "When checks are validated"). A bad block or
// param is a spec problem (exit 2, back to the model); a stepper that cannot be run is a gate failure (exit 3).
const checks: Check[] = spec.checks ?? [];
if (checks.length && ui === undefined) {
  console.log("- checks: the spec has checks, which are written into the app's stepper site as workflows; build with --ui <name>, or leave checks out.");
  process.exit(2);
}

/** A stepper issue as one line: `<path> <code>: <message>[; fix: <fix>][; see book <see>]`. */
const issueLine = (e: Issue): string =>
  `${e.path ? `${e.path} ` : ""}${e.code}: ${e.message}${e.fix ? `; fix: ${e.fix}` : ""}${e.see ? `; see book ${e.see}` : ""}`;

/**
 * One issue per problem: a misspelled param comes back as its unknown_param and, when the param it meant is required,
 * as that param's missing_param too. The second follows from the first and is dropped.
 */
function oneLinePerProblem(errors: Issue[]): Issue[] {
  const meant = new Set<string>();
  for (const e of errors) {
    if (e.code !== "unknown_param" || !Array.isArray(e.did_you_mean)) continue;
    const prefix = e.path.slice(0, e.path.lastIndexOf(".") + 1);
    for (const p of e.did_you_mean) if (typeof p === "string") meant.add(`${prefix}${p}`);
  }
  return errors.filter((e) => !(e.code === "missing_param" && meant.has(e.path)));
}

/** The rendered stepper site, written to a mkdtemp folder (removed after), validated with every check's workflow. */
async function checkProblems(rendered: Map<string, string>, name: string): Promise<string[]> {
  const dir = mkdtempSync(join(tmpdir(), "build-checks-"));
  try {
    for (const [path, text] of rendered) {
      if (!path.startsWith("stepper-site/")) continue;
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), text);
    }
    const workflows = checks.map((c) => join(dir, "stepper-site", "stepper", "sites", name, "workflows", `${name}_check_${c.name}.json`));
    const { reports } = await validateWorkflows({ siteDir: join(dir, "stepper-site"), workflows });
    return reports.flatMap((r, i) => oneLinePerProblem(r.errors).map((e) => `- checks[${i}] "${checks[i]!.name}": ${issueLine(e)}`));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function writeAndGate(): void {
  // Every generated path, the vendored tarball included, goes through the plan; drizzle/ (migrations), node_modules/
  // and anything else the plan does not name are left as they are. A custom file is the person's: its stub is
  // written only when the file does not exist yet, never over it.
  const generated = new Map<string, Content>(files);
  if (tarball !== undefined) generated.set(`vendor/${PFU_TARBALL_NAME}`, tarball);
  const plan = planRegen(outDir, generated, stubs, force);
  if (plan.refused.length) {
    console.log(plan.refusals.map((r) => `- ${r.message}`).join("\n"));
    process.exit(4);
  }
  try {
    applyRegen(outDir, plan, generated, stubs);
  } catch (e) {
    console.log(`- ${(e as Error).message}`);
    process.exit(4);
  }
  for (const path of plan.stubs) console.log(`wrote stub: ${path}`);
  for (const path of plan.notes) console.log(`note: ${path} is left as it is: no resource declares hooks or actions for it any more, so nothing imports it`);

  /** Runs one gate step in the app folder; on failure prints GATE FAILED with the step's output and exits 3. */
  function gate(step: string, command: string, args: string[], env: NodeJS.ProcessEnv = process.env): void {
    const r = spawnSync(command, args, { cwd: outDir, env, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
    if (r.error || r.status !== 0) {
      const why = r.error ? `${r.error.message}\n` : r.status === null ? `killed by ${r.signal}\n` : "";
      console.error(`GATE FAILED (${step}):\n${why}${r.stdout ?? ""}${r.stderr ?? ""}`);
      process.exit(3);
    }
  }

  if (python) {
    // A noted custom file is no longer imported by anything, and may import generated modules that are gone (the
    // hooks runtime with the last hook): it is the person's to delete or reuse, not part of the app the gate checks.
    pythonGate(gate, plan.notes.filter((p) => p.endsWith("_custom.py")));
    if (ui !== undefined) console.log(`ok: ${resourceCount} resources, UI "${ui}" built, Python backend, ruff and strict mypy clean, web and generated tests passed -> ${outDir}`);
    else console.log(`ok: ${resourceCount} resources, Python backend, ruff and strict mypy clean, generated tests passed -> ${outDir}`);
    return;
  }
  gate("npm install", "npm", ["install", "--no-audit", "--no-fund"]);
  gate("drizzle-kit", "npm", ["run", "db:generate"]);
  gate("tsc", join(outDir, "node_modules", ".bin", "tsc"), ["-p", "tsconfig.json"]);
  if (ui !== undefined) {
    gate("tsc (web)", join(outDir, "node_modules", ".bin", "tsc"), ["-p", "tsconfig.web.json"]);
    gate("vite build", "npm", ["run", "build"]);
  }
  const { PGLITE_DATA_DIR: _dataDir, ...testEnv } = process.env; // the generated tests always use an in-memory database
  gate("generated tests", process.execPath, ["--test", "test/**/*.test.ts"], testEnv);
  if (ui !== undefined) console.log(`ok: ${resourceCount} resources, UI "${ui}" built, strict tsc clean (server and web), generated tests passed -> ${outDir}`);
  else console.log(`ok: ${resourceCount} resources, strict tsc clean, generated tests passed -> ${outDir}`);
}

/**
 * The Python app's gate (spec.md § Story 3), each step named in GATE FAILED: the app's .venv (reused when it is a
 * Python 3.13 one, else made with CODEGEN_PYTHON, which must be 3.13), the pinned requirements, Alembic on a scratch
 * database (to head, then `alembic check`, and a new autogenerated revision only when the schema changed), ruff,
 * mypy (strict, as pyproject.toml says), with --ui the web build and its tests (npm install, tsc (web), vite build and
 * the node --test run of the app's test/*.test.ts, as the TypeScript gate runs them), and pytest last, since
 * tests/test_web.py serves dist/web. `orphans` (app-relative custom files nothing imports any more) are left out of
 * ruff and mypy.
 */
function pythonGate(gate: (step: string, command: string, args: string[], env?: NodeJS.ProcessEnv) => void, orphans: string[]): void {
  const fail = (step: string, message: string): never => {
    console.error(`GATE FAILED (${step}):\n${message}`);
    process.exit(3);
  };
  const { SQLITE_PATH: _db, ...base } = process.env; // the gate never touches the person's database
  const env: NodeJS.ProcessEnv = { ...base, PYTHONDONTWRITEBYTECODE: "1", PIP_DISABLE_PIP_VERSION_CHECK: "1" };
  /** "3.13" for an interpreter that runs, else why it does not. */
  const version = (interpreter: string): { version: string } | { error: string } => {
    const r = spawnSync(interpreter, ["-c", "import sys; print('%d.%d' % sys.version_info[:2])"], { cwd: outDir, env, encoding: "utf8" });
    if (r.error || r.status !== 0) return { error: r.error ? r.error.message : `${r.stdout ?? ""}${r.stderr ?? ""}`.trim() || `exit ${r.status ?? r.signal}` };
    return { version: r.stdout.trim() };
  };
  const venvPython = join(outDir, ".venv", "bin", "python");
  const existing = existsSync(venvPython) ? version(venvPython) : undefined;
  if (!(existing && "version" in existing && existing.version === "3.13")) {
    const interpreter = process.env.CODEGEN_PYTHON || "python3.13";
    const found = version(interpreter);
    if ("error" in found) fail("python venv", `could not run ${interpreter} (CODEGEN_PYTHON, default python3.13): ${found.error}\nThe gate needs Python 3.13: install it, or set CODEGEN_PYTHON to a Python 3.13 interpreter.`);
    else if (found.version !== "3.13") fail("python venv", `${interpreter} (CODEGEN_PYTHON, default python3.13) is Python ${found.version}; the gate needs Python 3.13: set CODEGEN_PYTHON to a Python 3.13 interpreter.`);
    gate("python venv", interpreter, ["-m", "venv", "--clear", ".venv"], env);
  }
  gate("pip install", venvPython, ["-m", "pip", "install", "--no-input", "-q", "-r", "requirements.txt"], env);

  // Alembic on a scratch database, never the app's: bring it to head, then a new revision only when the spec changed.
  const scratch = mkdtempSync(join(tmpdir(), "build-alembic-"));
  process.on("exit", () => rmSync(scratch, { recursive: true, force: true }));
  const alembicEnv = { ...env, SQLITE_PATH: join(scratch, "scratch.sqlite") };
  const alembic = (...a: string[]) => gate("alembic", venvPython, ["-m", "alembic", ...a], alembicEnv);
  alembic("upgrade", "head");
  const check = spawnSync(venvPython, ["-m", "alembic", "check"], { cwd: outDir, env: alembicEnv, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (check.error || check.status !== 0) {
    const output = `${check.error ? `${check.error.message}\n` : ""}${check.stdout ?? ""}${check.stderr ?? ""}`;
    if (!output.includes("New upgrade operations detected")) fail("alembic", output);
    alembic("revision", "--autogenerate", "-m", "schema");
    alembic("upgrade", "head");
    alembic("check");
  }
  const escape = (path: string): string => path.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  gate("ruff", venvPython, ["-m", "ruff", "check", ".", ...orphans.flatMap((p) => ["--extend-exclude", p])], env);
  gate("mypy", venvPython, ["-m", "mypy", ...orphans.flatMap((p) => ["--exclude", `^${escape(p)}$`])], env);
  if (ui !== undefined) {
    gate("npm install", "npm", ["install", "--no-audit", "--no-fund"]);
    gate("tsc (web)", join(outDir, "node_modules", ".bin", "tsc"), ["-p", "tsconfig.web.json"]);
    gate("vite build", "npm", ["run", "build"]);
    gate("web tests", process.execPath, ["--test", "test/**/*.test.ts"]);
  }
  gate("pytest", venvPython, ["-m", "pytest", "-q"], env);
}

if (checks.length) {
  checkProblems(files, ui!).then(
    (problems) => {
      if (problems.length) {
        console.log(problems.join("\n"));
        process.exit(2);
      }
      writeAndGate();
    },
    (e: unknown) => {
      console.error(`GATE FAILED (stepper validate): ${e instanceof Error ? e.message : String(e)}`);
      process.exit(3);
    },
  );
} else {
  writeAndGate();
}
