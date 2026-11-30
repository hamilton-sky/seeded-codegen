// The validation gate. Cheap checks per spec (validity, determinism, affordances),
// then one strict tsc build over every generated project, then every generated test runs.
import { execSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { affordances, buildModel, render, specFromSeed } from "./generate";
import { type ProjectSpec, validateSpec } from "./spec";

const SEEDS = Number(process.argv[2] ?? 200);
const root = join(__dirname, "..");
const out = join(root, "out");
const outJs = join(root, "out-js");
rmSync(out, { recursive: true, force: true });
rmSync(outJs, { recursive: true, force: true });

function emit(name: string, spec: ProjectSpec): void {
  const errors = validateSpec(spec);
  if (errors.length) throw new Error(`${name}: invalid spec\n${errors.join("\n")}`);
  const model = buildModel(spec);
  if (JSON.stringify(render(model)) !== JSON.stringify(render(buildModel(spec))))
    throw new Error(`${name}: rendering is not deterministic`);
  const aff = affordances(model);
  if (!aff.allRegistered || aff.fields < aff.entities) throw new Error(`${name}: affordances ${JSON.stringify(aff)}`);
  for (const [path, text] of render(model)) {
    const file = join(out, name, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
}

// Path A: parameters from seeds.
for (let seed = 0; seed < SEEDS; seed++) {
  const a = specFromSeed(seed);
  if (JSON.stringify(a) !== JSON.stringify(specFromSeed(seed))) throw new Error(`seed ${seed}: not deterministic`);
  emit(`seed-${String(seed).padStart(4, "0")}`, a);
}

// Path B: parameters an AI model filled in (examples/*.spec.json). Invalid ones print their errors,
// which is the text you would send back to the model for a retry.
const examples = join(root, "examples");
let modelSpecs = 0;
for (const file of readdirSync(examples).filter((f) => f.endsWith(".spec.json"))) {
  const spec = JSON.parse(readFileSync(join(examples, file), "utf8")) as ProjectSpec;
  const errors = validateSpec(spec);
  if (errors.length) {
    console.log(`${file}: rejected, feedback for the model:\n  - ${errors.join("\n  - ")}`);
    continue;
  }
  emit(`model-${file.replace(".spec.json", "")}`, spec);
  modelSpecs++;
}

writeFileSync(
  join(out, "tsconfig.json"),
  JSON.stringify({
    compilerOptions: { strict: true, target: "ES2022", module: "commonjs", esModuleInterop: true, outDir: outJs, rootDir: out, types: ["node"] },
    include: ["**/*.ts"],
  }),
);
execSync(`npx tsc -p ${join(out, "tsconfig.json")}`, { stdio: "inherit", cwd: root });

const testFiles = readdirSync(outJs).map((d) => join(outJs, d, "app.test.js"));
for (const t of testFiles) require(t); // node:assert throws on the first failure
console.log(`${SEEDS} seed specs + ${modelSpecs} model-filled specs: valid, deterministic, strict tsc clean, ${testFiles.length} generated test files passed`);
