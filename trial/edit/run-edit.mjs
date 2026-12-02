#!/usr/bin/env node
// Edit mode, end to end: the model changes an existing app by returning a patch to its spec, never the whole spec and
// never the app's code. One claude call with no tools and structured output `{ops}` (src/http/patch.ts: RFC 6902 with
// array segments addressed by name), checked by editSpec (dist/backend/edit.js); a refusal goes back in the same
// session, under a budget of 3 retries. With --app, the generator then regenerates that app from the edited spec: it
// keeps every custom file and writes stubs only for new ones. The model is shown only the custom files the change
// touches (new stubs, and existing files whose resource gained or lost a hook, action or effect), and returns their full
// contents; a gate failure goes back to it under the same budget. It never sees the rest of the app.
//
// usage: node trial/edit/run-edit.mjs <spec.json> <request.md> <model> <outDir> [--app <appDir> [--ui <name>]]
//        model: haiku | opus. The edited spec, each patch and run.json go to <outDir>. With --app, <appDir> must hold
//        an app the generator built from <spec.json>; it is regenerated in place.
// exit:  0 when run.json was written (whatever its status), 2 usage, 1 otherwise.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { MODELS, lastLines, runClaude, spawnGroup } from "../phase4/claude.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, "..", "..");
const req = createRequire(import.meta.url);
const MAX_RETRIES = 3;
const CAP = { haiku: 0.25, opus: 1 };

function usage(msg) {
  console.error(`${msg}\nusage: node trial/edit/run-edit.mjs <spec.json> <request.md> <model> <outDir> [--app <appDir> [--ui <name>]]`);
  process.exit(2);
}

const argv = process.argv.slice(2);
const opt = (name) => {
  const i = argv.indexOf(`--${name}`);
  if (i < 0) return undefined;
  const v = argv[i + 1];
  if (!v || v.startsWith("--")) usage(`--${name} needs a value`);
  argv.splice(i, 2);
  return v;
};
const appArg = opt("app");
const ui = opt("ui");
if (argv.length !== 4) usage(`expected 4 arguments, got ${JSON.stringify(argv)}`);
const [specPath, requestPath, model, outArg] = argv;
if (!Object.hasOwn(MODELS, model)) usage(`unknown model ${JSON.stringify(model)}`);
if (ui && !appArg) usage("--ui needs --app");
const out = resolve(outArg);
mkdirSync(out, { recursive: true });
const app = appArg ? resolve(appArg) : null;

const { editSpec } = req(join(REPO, "dist", "backend", "edit.js"));
const { PATCH_JSON_SCHEMA } = req(join(REPO, "dist", "http", "patch.js"));
const { expectedExports } = req(join(REPO, "dist", "backend", "render-custom.js"));
const { buildApiModel } = req(join(REPO, "dist", "http", "generate.js"));

const FILES_SCHEMA = {
  type: "object", additionalProperties: false, required: ["files"],
  properties: { files: { type: "array", items: { type: "object", additionalProperties: false, required: ["path", "content"], properties: { path: { type: "string" }, content: { type: "string" } } } } },
};

function specTypes() {
  const src = readFileSync(join(REPO, "src", "http", "spec.ts"), "utf8");
  return src.slice(src.indexOf("export type FieldType"), src.indexOf("const fieldSchema")).trim();
}

const spec0 = JSON.parse(readFileSync(specPath, "utf8"));
const request = readFileSync(requestPath, "utf8").trim();

const firstPrompt = `You change an existing app by editing its spec. A code generator writes the whole app (server, database, UI, tests) from the spec, so you never write the app's code: you return a patch to the spec, and the generator regenerates the app. Custom files the app already has are kept as they are.

The patch is a list of JSON Patch operations (RFC 6902: add, remove, replace, move, copy, test) on the spec below, with one rule of ours: in a path, an array element may be named instead of numbered. \`/resources/Booking/fields/status\` is the field "status" of the resource "Booking"; a ref is named by its \`field\` (\`/resources/Comment/refs/ticketId\`). Use names, not indexes. \`/resources/-\` or \`/resources/Ticket/actions/-\` appends. Change only what the request asks for; leave everything else exactly as it is.

The spec format (TypeScript, from the generator's source):
\`\`\`ts
${specTypes()}
\`\`\`

The business rules, in more detail:

${readFileSync(join(REPO, "docs", "business-rules.md"), "utf8").trim()}

---

The current spec:
\`\`\`json
${JSON.stringify(spec0, null, 2)}
\`\`\`

The change requested:

${request}

Answer with the patch, \`{ops: [...]}\`, as your structured output.`;

const retryPrompt = (problems) => `The patch was refused; nothing was applied:
${problems}

Return the corrected patch, whole (every operation, against the original spec), as your structured output.`;

const run = { model, status: "ok", reason: "", calls: 0, retries: 0, costUsd: 0, seconds: 0, tokens: { input: 0, output: 0, cacheRead: 0, cacheCreation: 0 }, ops: 0, changes: [], customShown: [], gate: null };
const t0 = Date.now();
let session = null;

async function call(prompt, schema) {
  const args = ["-p", prompt, "--model", MODELS[model], "--output-format", "json", "--max-budget-usd", String(CAP[model]), "--tools", "", "--strict-mcp-config", "--json-schema", JSON.stringify(schema)];
  if (session) args.push("--resume", session);
  run.calls++;
  const r = await runClaude({ args, cwd: out, env: process.env, timeoutMs: 10 * 60_000, cap: CAP[model] });
  run.costUsd += r.costUsd;
  for (const k of ["input", "output", "cacheRead", "cacheCreation"]) run.tokens[k] += r.tokens[k] ?? 0;
  if (r.sessionId) session = r.sessionId;
  if (!r.json || r.isError || r.structuredOutput === null) throw new Error(`call ${run.calls}: no structured output (subtype ${r.subtype}, exit ${r.exitCode})\n${r.stderrTail}`);
  return r.structuredOutput;
}

function finish(status, reason = "") {
  run.status = status;
  run.reason = reason;
  run.seconds = Math.round((Date.now() - t0) / 100) / 10;
  run.costUsd = Math.round(run.costUsd * 1e6) / 1e6;
  writeFileSync(join(out, "run.json"), JSON.stringify(run, null, 2) + "\n");
  console.log(`edit ${model}: ${status} calls=${run.calls} retries=${run.retries} ops=${run.ops} cost=${run.costUsd} seconds=${run.seconds}${reason ? `\n${reason}` : ""}`);
  process.exit(0);
}

// 1. The patch.
let prompt = firstPrompt;
let edited;
for (let n = 0; ; n++) {
  const answer = await call(prompt, PATCH_JSON_SCHEMA);
  writeFileSync(join(out, `patch.${n}.json`), JSON.stringify(answer, null, 2) + "\n");
  const result = editSpec(spec0, answer);
  if (!("errors" in result)) {
    edited = result;
    run.ops = Array.isArray(answer?.ops) ? answer.ops.length : 0;
    run.changes = result.changes;
    break;
  }
  if (run.retries >= MAX_RETRIES) finish("patch_refused", result.errors.join("\n"));
  run.retries++;
  prompt = retryPrompt(result.errors.map((e) => `- ${e}`).join("\n"));
}
const newSpec = join(out, "spec.json");
writeFileSync(newSpec, JSON.stringify(edited.spec, null, 2) + "\n");
if (!app) finish("ok");

// 2. Regenerate the app. The custom files the model sees: new stubs, and existing files whose expected exports changed.
const before = expectedExports(buildApiModel(spec0));
const after = expectedExports(buildApiModel(edited.spec));
const touched = new Set();
for (const [path, { names }] of after) {
  const old = before.get(path);
  if (!old || [...names.keys()].sort().join() !== [...old.names.keys()].sort().join()) touched.add(path);
}
let gens = 0;
async function generate() {
  const args = [join(REPO, "dist", "backend", "build.js"), newSpec, app, ...(ui ? ["--ui", ui] : [])];
  const r = await spawnGroup(process.execPath, args, { cwd: out, env: process.env, timeoutMs: 20 * 60_000 });
  const output = `${r.stdout}${r.stderr}`;
  writeFileSync(join(out, `build.${gens++}.log`), output);
  for (const m of r.stdout.matchAll(/^wrote stub: (.+)$/gm)) touched.add(m[1].trim());
  return { code: r.exitCode, output };
}
let b = await generate();
if (b.code === 2 || b.code === 4) finish("generate_refused", lastLines(b.output, 20));
const show = () => [...touched].filter((p) => existsSync(join(app, p))).map((p) => ({ path: p, text: readFileSync(join(app, p), "utf8") }));
const needs = (files) => files.map((f) => {
  const exp = after.get(f.path);
  const want = exp ? `It must export exactly: ${[...exp.names].map(([n, what]) => `${n} (${what})`).join(", ")}.` : "";
  return `### ${f.path}\n${want}\n\`\`\`ts\n${f.text.trimEnd()}\n\`\`\``;
}).join("\n\n");
const hooksTs = existsSync(join(app, "src/server/hooks.ts")) ? `\n\nsrc/server/hooks.ts, for the types:\n\`\`\`ts\n${readFileSync(join(app, "src/server/hooks.ts"), "utf8").trimEnd()}\n\`\`\`` : "";
if (touched.size) {
  run.customShown = [...touched];
  prompt = `The generator applied your patch and regenerated the app. These custom files belong to what you changed (new stubs, or files whose resource gained or lost a hook, action or effect). Nothing else in the app needs you.

${needs(show())}${hooksTs}

Return the full contents of each of these files as your structured output, \`{files: [{path, content}]}\`, implementing what the request asks for. Keep every function the file already has that it must still export.`;
  for (;;) {
    const answer = await call(prompt, FILES_SCHEMA);
    for (const f of Array.isArray(answer?.files) ? answer.files : []) if (touched.has(f.path) && typeof f.content === "string") writeFileSync(join(app, f.path), f.content);
    b = await generate();
    if (b.code === 0) break;
    if (b.code !== 3 || run.retries >= MAX_RETRIES) finish("gate_failed", lastLines(b.output, 30));
    run.retries++;
    const at = b.output.indexOf("GATE FAILED");
    prompt = `The app failed the generator's gate:\n${(at >= 0 ? b.output.slice(at) : b.output).slice(0, 12000)}\n\nReturn the corrected full contents of ${[...touched].join(", ")} as your structured output.`;
  }
} else if (b.code !== 0) finish("gate_failed", lastLines(b.output, 30));
run.gate = "passed";
finish("ok");
