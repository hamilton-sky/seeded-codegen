// CLI: node dist/http/build.js <spec.json> <outDir>
// Validates the spec (printing model-readable errors and exiting 2 if invalid), renders the API,
// then gates it: strict tsc over the generated code and the generated tests must pass.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { buildApiModel, renderApi } from "./generate";
import { type ApiSpec, validateApiSpec } from "./spec";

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
const errors = validateApiSpec(spec);
if (errors.length) {
  console.log(errors.map((e) => `- ${e}`).join("\n"));
  process.exit(2);
}
const model = buildApiModel(spec);
const files = renderApi(model);
if (JSON.stringify([...files]) !== JSON.stringify([...renderApi(buildApiModel(spec))])) throw new Error("rendering is not deterministic");
for (const [path, text] of files) {
  const file = join(outDir, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
}
const repo = join(__dirname, "..", "..");
try {
  execFileSync(join(repo, "node_modules", ".bin", "tsc"), ["-p", join(outDir, "tsconfig.json"), "--typeRoots", join(repo, "node_modules", "@types")], { stdio: "pipe" });
} catch (e) {
  console.error(`GATE FAILED (tsc):\n${(e as { stdout: Buffer }).stdout}`);
  process.exit(3);
}
try {
  execFileSync(process.execPath, ["--test", "app.test.ts"], { cwd: outDir, stdio: "pipe" });
} catch (e) {
  console.error(`GATE FAILED (generated tests):\n${(e as { stdout: Buffer }).stdout}`);
  process.exit(3);
}
console.log(`ok: ${model.resources.length} resources, strict tsc clean, generated tests passed -> ${outDir}`);
