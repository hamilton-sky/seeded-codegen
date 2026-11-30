// CLI: node dist/backend/build.js <spec.json> <outDir>
// Validates the spec (printing model-readable errors and exiting 2 if invalid), renders the house-stack app,
// then gates it in the app folder: npm install, drizzle-kit generate, strict tsc and the generated tests.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { buildApiModel } from "../http/generate";
import { type ApiSpec, validateApiSpec } from "../http/spec";
import { renderBackend } from "./render";

const [specPath, outArg] = process.argv.slice(2);
if (!specPath || !outArg) {
  console.error("usage: build <spec.json> <outDir>");
  process.exit(1);
}
const outDir = resolve(outArg);
let spec: ApiSpec;
try {
  spec = JSON.parse(readFileSync(specPath, "utf8")) as ApiSpec;
} catch (e) {
  console.log(`- The spec is not valid JSON: ${(e as Error).message}`);
  process.exit(2);
}

/** validateApiSpec assumes the schema's shape; check the parts it walks so a wrong shape is a message, not a crash. */
function shapeErrors(value: unknown): string[] {
  const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
  if (!isObject(value) || !Array.isArray(value.resources)) return [`The spec must be a JSON object with a "resources" array.`];
  const errors: string[] = [];
  value.resources.forEach((r: unknown, i: number) => {
    if (!isObject(r)) return errors.push(`resources[${i}] must be an object.`);
    for (const key of ["name", "path"]) if (typeof r[key] !== "string") errors.push(`resources[${i}].${key} must be a string.`);
    for (const key of ["fields", "refs", "operations", "filters", "counters"]) if (!Array.isArray(r[key])) errors.push(`resources[${i}].${key} must be an array.`);
    return undefined;
  });
  return errors;
}

let files: Map<string, string>;
let resourceCount: number;
try {
  const errors = shapeErrors(spec);
  if (!errors.length) errors.push(...validateApiSpec(spec));
  if (errors.length) {
    console.log(errors.map((e) => `- ${e}`).join("\n"));
    process.exit(2);
  }
  const model = buildApiModel(spec);
  resourceCount = model.resources.length;
  files = renderBackend(model);
} catch (e) {
  // A spec the schema allows but the generator cannot turn into code (e.g. two paths giving one table name).
  console.log(`- ${(e as Error).message}`);
  process.exit(2);
}
if (JSON.stringify([...files]) !== JSON.stringify([...renderBackend(buildApiModel(spec))])) throw new Error("rendering is not deterministic");

// Rendered files are overwritten; drizzle/ (migrations) and node_modules/ are left as they are.
for (const [path, text] of files) {
  const file = join(outDir, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}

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
const { PGLITE_DATA_DIR: _dataDir, ...testEnv } = process.env; // the generated tests always use an in-memory database
gate("generated tests", process.execPath, ["--test", "test/**/*.test.ts"], testEnv);
console.log(`ok: ${resourceCount} resources, strict tsc clean, generated tests passed -> ${outDir}`);
