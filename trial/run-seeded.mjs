// Arm A: the seeded-codegen workflow.
// usage: node trial/run-seeded.mjs <task-file-stem> <model> <rep>
// 1. The model reads the request and fills in an ApiSpec (structured output, no tools, never writes code).
// 2. build.js validates the spec; any errors go back to the model in the same conversation (a "retry").
// 3. The generator renders server + tests; the gate runs strict tsc and the generated tests.
// 4. Independent acceptance tests (written from the request, not the spec) decide whether it met the request.
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const [task, model, rep] = process.argv.slice(2);
const trial = dirname(fileURLToPath(import.meta.url));
const repo = join(trial, "..");
const out = join(process.env.RUNS_DIR ?? "/home/claude/trial/runs", "seeded", task, model, `r${rep}`);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
const MAX_RETRIES = 3;

const schema = JSON.stringify(
  (await import(join(repo, "dist/http/spec.js"))).default.API_SPEC_JSON_SCHEMA,
);
const prompt = `You configure a code generator. You never write code: you fill in one ApiSpec object and the generator builds a Node HTTP API from it.

The ApiSpec format (TypeScript, with comments):
\`\`\`ts
${readFileSync(join(trial, "spec-doc.ts"), "utf8")}
\`\`\`

What the generated server always does: JSON in and out; npm start listens on PORT; ids are server-made strings;
unknown ids are 404; invalid input is 400 with {"error": "..."}; a unique conflict, a restricted delete,
or a counter that would pass its floor/ceiling is 409; create returns 201; delete returns 204;
required string fields must not be blank.

Fill in the ApiSpec for this request:

${readFileSync(join(trial, "tasks/COMMON.md"), "utf8")}
${readFileSync(join(trial, `tasks/${task}.md`), "utf8")}`;

const calls = [];
let session;
let message = prompt;
let retries = 0;
let status = "spec_invalid";
let gate = "";
const t0 = Date.now();
for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
  const args = ["-p", message, "--model", model, "--output-format", "json", "--tools", "", "--json-schema", schema];
  if (session) args.push("--resume", session);
  const r = spawnSync("claude", args, { cwd: out, encoding: "utf8", maxBuffer: 64 << 20, timeout: 600_000 });
  let j;
  try { j = JSON.parse(r.stdout); } catch { calls.push({ error: r.stderr || r.stdout }); break; }
  session = j.session_id;
  calls.push({ cost: j.total_cost_usd, usage: j.usage, turns: j.num_turns });
  const spec = j.structured_output ?? (() => { try { return JSON.parse(j.result); } catch { return null; } })();
  writeFileSync(join(out, `spec.${attempt}.json`), JSON.stringify(spec, null, 2));
  const b = spawnSync(process.execPath, [join(repo, "dist/http/build.js"), join(out, `spec.${attempt}.json`), join(out, "app")], { encoding: "utf8" });
  gate = (b.stdout + b.stderr).trim();
  if (b.status === 0) { status = "ok"; break; }
  if (b.status === 3) { status = "gate_failed"; break; } // generator bug, not the model's fault: no retry
  retries++;
  message = `The generator rejected that spec:\n${gate}\nReturn the corrected ApiSpec.`;
}
const seconds = Math.round((Date.now() - t0) / 1000);

let acceptance = { pass: 0, fail: 0 };
if (status === "ok") {
  const a = spawnSync(process.execPath, ["--test", "--test-reporter=tap", join(trial, `acceptance/${task}.test.mjs`)], { env: { ...process.env, APP_DIR: join(out, "app") }, encoding: "utf8", timeout: 300_000 });
  writeFileSync(join(out, "acceptance.tap"), a.stdout + a.stderr);
  acceptance = { pass: Number(/# pass (\d+)/.exec(a.stdout)?.[1] ?? 0), fail: Number(/# fail (\d+)/.exec(a.stdout)?.[1] ?? 0) };
}
const cost = calls.reduce((n, c) => n + (c.cost ?? 0), 0);
const summary = { arm: "seeded", task, model, rep: Number(rep), status, retries, seconds, cost, calls, gate, acceptance };
writeFileSync(join(out, "summary.json"), JSON.stringify(summary, null, 2));
console.log(`${task} ${model} r${rep}: ${status} retries=${retries} pass=${acceptance.pass} fail=${acceptance.fail} cost=${cost.toFixed(4)}`);
void execFileSync;
