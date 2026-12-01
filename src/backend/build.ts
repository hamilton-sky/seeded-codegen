// CLI: node dist/backend/build.js <spec.json> <outDir> [--ui <name>] [--force]
// Validates the spec (printing model-readable errors and exiting 2 if invalid), renders the house-stack app,
// then gates it in the app folder: npm install, drizzle-kit generate, strict tsc and the generated tests.
// With --ui it also checks the name and the vendored panel-frame-ui tarball, renders the UI over the backend,
// copies the tarball to <outDir>/vendor/, and the gate adds strict tsc for the web code and vite build.
// Before writing, regen.ts plans against the previous run's .codegen-manifest.json and .codegen-keep; a plan that
// would lose a hand edit, or that cannot be made safely, prints one "- " line per path and exits 4, writing nothing.
// If applying the plan stops halfway (a file changed after planning), it also exits 4, and the "- " line says how
// many files were already written or deleted and that running the same command again finishes the generation.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { buildApiModel } from "../http/generate";
import { type ApiSpec, validateHouseSpec } from "../http/spec";
import { renderWeb, uiNameErrors, uiSpecErrors } from "../web/render";
import { PFU_TARBALL_NAME, readPfuTarball, REPO_PFU_TARBALL } from "../web/vendor";
import { renderBackend } from "./render";
import { renderCustomStubs } from "./render-custom";
import { applyRegen, type Content, planRegen } from "./regen";

/** <spec.json> <outDir>, then --ui <name> and --force at most once each, in any order; null when not that. */
function parseArgs(argv: string[]): { specPath: string; outArg: string; ui?: string; force: boolean } | null {
  const [specPath, outArg, ...rest] = argv;
  if (!specPath || !outArg || specPath.startsWith("--") || outArg.startsWith("--")) return null;
  let ui: string | undefined;
  let force = false;
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === "--force" && !force) force = true;
    else if (rest[i] === "--ui" && ui === undefined && i + 1 < rest.length) ui = rest[++i]!;
    else return null;
  }
  return { specPath, outArg, ui, force };
}

const args = parseArgs(process.argv.slice(2));
if (!args) {
  console.error("usage: build <spec.json> <outDir> [--ui <name>] [--force]");
  process.exit(1);
}
const { specPath, outArg, ui, force } = args;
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
  const files = renderBackend(model);
  if (ui !== undefined) for (const [path, text] of renderWeb(model, ui)) files.set(path, text);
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
  stubs = renderCustomStubs(model);
} catch (e) {
  // A spec the schema allows but the generator cannot turn into code (e.g. two paths giving one table name).
  console.log(`- ${(e as Error).message}`);
  process.exit(2);
}
if (JSON.stringify([...files]) !== JSON.stringify([...render(spec)])) throw new Error("rendering is not deterministic");

/** The vendored panel-frame-ui tarball, checked against its pinned sha256 before anything is written. */
let tarball: Buffer | undefined;
if (ui !== undefined) {
  const read = readPfuTarball(process.env.PFU_TARBALL || REPO_PFU_TARBALL);
  if ("error" in read) {
    console.log(`- ${read.error}`);
    process.exit(2);
  }
  tarball = read.bytes;
}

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
