// trial/phase4/run-seeded.mjs, checked with a fake claude CLI (PHASE4_CLAUDE) and a fake generator (PHASE4_BUILD).
// The seeded runner has no isolation (spec.md § Interfaces), so both fakes may read files beside them: the CLI answers
// call i with responses[i] and records its argv, cwd, -p prompt, --json-schema and --resume; the generator follows
// steps[i], mimicking the real one's exit codes, its `- ` lines and its `wrote stub: <path>` lines, and records the
// spec it got and the custom files in the app at the time. The stepper the runner reads its book from is a fake too: a
// checkout holding only stepper/domains/http/register.py and a STEPPER_PYTHON that answers `stepper/main.py book
// <chapter>` (CI's unit job has no stepper). No network, no model. Every run uses a temporary PHASE4_RUNS.
import { test } from "node:test";
import { strict as assert } from "node:assert";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const repo = join(__dirname, "..");
const script = join(repo, "trial", "phase4", "run-seeded.mjs");
const LONG = { timeout: 2 * 60 * 1000 };
const CAP = { haiku: 0.25, opus: 1 };
const STUB = "src/server/item.custom.ts";

const temps: string[] = [];
process.on("exit", () => { for (const d of temps) rmSync(d, { recursive: true, force: true }); });
function temp(prefix: string): string {
  const d = mkdtempSync(join(tmpdir(), prefix));
  temps.push(d);
  return d;
}

const readJson = (p: string): any => JSON.parse(readFileSync(p, "utf8"));
const todoSpec = (): any => readJson(join(repo, "examples", "http", "todos.spec.json"));
const inventorySpec = (): any => readJson(join(repo, "targets", "inventory", "spec.json"));

interface Usage { input_tokens?: number; output_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number }
const cliJson = (o: { structured?: unknown; session?: string; cost?: number; turns?: number; subtype?: string; isError?: boolean; usage?: Usage } = {}): object => {
  const j: Record<string, unknown> = {
    type: "result", subtype: o.subtype ?? "success", is_error: o.isError ?? false, num_turns: o.turns ?? 1, result: "a text decoy",
    session_id: o.session ?? "sess", total_cost_usd: o.cost ?? 0.01,
    usage: o.usage ?? { input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 5, cache_creation_input_tokens: 7 },
  };
  if (o.structured !== undefined) j.structured_output = o.structured;
  return j;
};
const files = (fs: { path: string; content: string }[]): object => ({ files: fs });

interface Response { json?: object; raw?: string; exit?: number }
interface Call { i: number; argv: string[]; cwd: string; prompt?: string; schema?: any; resume?: string; env: string[] }

/** A fake claude CLI: answers call i with responses[i] (the last again once they run out) and records each call. */
function fakeClaude(responses: Response[]): { path: string; calls: () => Call[] } {
  const dir = temp("p4-seeded-claude-");
  const log = join(dir, "calls.jsonl");
  const conf = join(dir, "responses.json");
  writeFileSync(conf, JSON.stringify(responses));
  const file = join(dir, "claude");
  writeFileSync(file, `#!${process.execPath}
'use strict';
const fs = require('node:fs');
const argv = process.argv.slice(2);
const val = (f) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : undefined; };
const responses = JSON.parse(fs.readFileSync(${JSON.stringify(conf)}, 'utf8'));
const n = fs.existsSync(${JSON.stringify(log)}) ? fs.readFileSync(${JSON.stringify(log)}, 'utf8').split('\\n').filter(Boolean).length : 0;
const raw = val('--json-schema');
const schema = raw === undefined ? undefined : JSON.parse(raw);
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ i: n, argv, cwd: process.cwd(), prompt: val('-p'), schema, resume: val('--resume'), env: Object.keys(process.env) }) + '\\n');
const r = responses[Math.min(n, responses.length - 1)] || {};
if (r.json) process.stdout.write(JSON.stringify(r.json) + '\\n');
else if (r.raw) process.stdout.write(r.raw);
process.exitCode = r.exit ?? 0;
`);
  chmodSync(file, 0o755);
  const calls = (): Call[] => (existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  return { path: file, calls };
}

interface Step { exit: number; stdout?: string; stderr?: string; stubs?: string[]; ghosts?: string[]; hang?: boolean; http?: boolean; files?: Record<string, string>; junkMb?: number }
interface Build { argv: string[]; cwd: string; spec: any; custom: Record<string, string>; env: string[] }

/**
 * A fake `node <PHASE4_BUILD> <spec> <app> --ui <name>`: follows steps[i] and records each call. `ghosts` are printed as
 * `wrote stub:` lines with no file left behind; `hang` never exits; `http` writes src/server/http.ts exporting HttpError;
 * `files` are written into the app (over a stub too) after the stubs; `junkMb` MB of other output come first on stdout.
 */
function fakeBuild(steps: Step[]): { path: string; calls: () => Build[]; stubText: (p: string) => string } {
  const dir = temp("p4-seeded-build-");
  const log = join(dir, "calls.jsonl");
  const conf = join(dir, "steps.json");
  writeFileSync(conf, JSON.stringify(steps));
  const file = join(dir, "build.js");
  writeFileSync(file, `'use strict';
const fs = require('node:fs');
const path = require('node:path');
const steps = JSON.parse(fs.readFileSync(${JSON.stringify(conf)}, 'utf8'));
const log = ${JSON.stringify(log)};
const argv = process.argv.slice(2);
const n = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').split('\\n').filter(Boolean).length : 0;
const step = steps[Math.min(n, steps.length - 1)];
const [specPath, app] = argv;
const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
const custom = {};
const server = path.join(app, 'src', 'server');
if (fs.existsSync(server)) for (const f of fs.readdirSync(server)) if (f.endsWith('.custom.ts')) custom['src/server/' + f] = fs.readFileSync(path.join(server, f), 'utf8');
fs.appendFileSync(log, JSON.stringify({ argv, cwd: process.cwd(), spec, custom, env: Object.keys(process.env) }) + '\\n');
if (step.hang) {
  console.log('installing ...');
  setInterval(() => {}, 1 << 30);
  return;
}
const junk = Buffer.from('x'.repeat(1024 * 1024 - 1) + '\\n');
for (let i = 0; i < (step.junkMb || 0); i++) {
  for (let off = 0; off < junk.length;) {
    try { off += fs.writeSync(1, junk, off); } catch (e) { if (e.code !== 'EAGAIN') throw e; }
  }
}
if (step.exit === 0 || step.exit === 3) {
  fs.mkdirSync(app, { recursive: true });
  for (const s of step.stubs || []) {
    const p = path.join(app, s);
    if (fs.existsSync(p)) continue;
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, '// STUB for ' + s + '\\nexport async function beforeCreate() {}\\n');
    console.log('wrote stub: ' + s);
  }
  for (const s of step.ghosts || []) console.log('wrote stub: ' + s);
  if (step.http) {
    fs.mkdirSync(server, { recursive: true });
    fs.writeFileSync(path.join(server, 'http.ts'), 'export class HttpError extends Error {}\\n');
  }
  for (const [rel, text] of Object.entries(step.files || {})) {
    fs.mkdirSync(path.dirname(path.join(app, rel)), { recursive: true });
    fs.writeFileSync(path.join(app, rel), text);
  }
}
if (step.stdout) console.log(step.stdout);
if (step.stderr) console.error(step.stderr);
process.exitCode = step.exit;
`);
  const calls = (): Build[] => (existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  return { path: file, calls, stubText: (s) => `// STUB for ${s}\nexport async function beforeCreate() {}\n` };
}

/**
 * A fake stepper: a checkout with only stepper/domains/http/register.py, and a STEPPER_PYTHON that answers
 * `stepper/main.py book <chapter>` with `BOOK <chapter>` (and, for `site/<x>`, whether stepper/sites/<x>/register.py is
 * installed where it runs) and records each call. With `fail`, it exits 1 on every call.
 */
function fakeStepper({ fail = false }: { fail?: boolean } = {}): { env: Record<string, string>; calls: () => string[][] } {
  const root = temp("p4-seeded-stepper-");
  const dir = join(root, "checkout");
  mkdirSync(join(dir, "stepper", "domains", "http"), { recursive: true });
  writeFileSync(join(dir, "stepper", "domains", "http", "register.py"), "def register(registry):\n    pass\n");
  const log = join(root, "calls.jsonl");
  const python = join(root, "python");
  writeFileSync(python, `#!${process.execPath}
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const argv = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(argv) + '\\n');
if (${JSON.stringify(fail)} || argv[0] !== 'stepper/main.py' || argv[1] !== 'book' || argv.length !== 3) { console.error('no book here'); process.exit(1); }
const chapter = argv[2];
const site = chapter.startsWith('site/') ? ' installed=' + fs.existsSync(path.join(process.cwd(), 'stepper', 'sites', chapter.slice(5), 'register.py')) : '';
console.log('BOOK ' + chapter + site + '\\nthe text of ' + chapter);
`);
  chmodSync(python, 0o755);
  const calls = (): string[][] => (existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  return { env: { STEPPER_DIR: dir, STEPPER_PYTHON: python }, calls };
}
let sharedStepper: ReturnType<typeof fakeStepper> | undefined;

interface Run { code: number | null; stdout: string; stderr: string }
/**
 * `node trial/phase4/run-seeded.mjs ...args` with the parent's environment (no outer test runner), a shared fake
 * stepper, then env.
 */
function runSeeded(args: string[], env: Record<string, string>): Promise<Run> {
  const { NODE_TEST_CONTEXT: _outer, ...base } = process.env;
  sharedStepper ??= fakeStepper();
  return new Promise((res) => {
    const p = spawn(process.execPath, [script, ...args], { cwd: repo, env: { ...base, ...sharedStepper!.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    p.stdout.on("data", (d) => (stdout += d));
    p.stderr.on("data", (d) => (stderr += d));
    p.on("close", (code) => res({ code, stdout, stderr }));
  });
}

/** One seeded run in a fresh temporary PHASE4_RUNS. */
async function seeded({ responses, steps, target = "todo", model = "haiku", env = {} }: { responses: Response[]; steps: Step[]; target?: string; model?: string; env?: Record<string, string> }) {
  const runs = temp("p4-seeded-runs-");
  const claude = fakeClaude(responses);
  const build = fakeBuild(steps);
  const r = await runSeeded([target, model], { ...env, PHASE4_RUNS: runs, PHASE4_CLAUDE: claude.path, PHASE4_BUILD: build.path });
  const cell = join(runs, "seeded", target, model);
  assert.equal(r.code, 0, `run-seeded.mjs should exit 0 once run.json is written:\n${r.stdout}${r.stderr}`);
  const run = readJson(join(cell, "run.json"));
  assert.equal(typeof run.retries, "number", "retries is always a number in a seeded run.json");
  return { r, run, cell, app: join(cell, "app"), claude, build };
}

const lastLine = (t: string): string => t.trim().split("\n").at(-1) ?? "";
const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-9;

test("four invalid specs give spec_invalid after 3 retries and 4 calls, each retry resuming with the validator lines", LONG, async () => {
  const problems = ["- Todo: field \"title\" is listed twice.", "- resources[0].path must be a string."];
  const x = await seeded({
    responses: [1, 2, 3, 4, 5].map((i) => ({ json: cliJson({ structured: todoSpec(), session: `s${i}` }) })),
    steps: [{ exit: 2, stdout: problems.join("\n") }],
  });
  const calls = x.claude.calls();
  assert.equal(calls.length, 4, "one call and 3 retries");
  assert.deepEqual(calls.map((c) => c.resume), [undefined, "s1", "s2", "s3"]);
  for (const c of calls.slice(1)) for (const p of problems) assert.ok(c.prompt?.includes(p), `retry ${c.i} should carry ${p}`);
  assert.equal(x.build.calls().length, 4, "each answer is generated once");
  assert.equal(x.run.status, "spec_invalid");
  assert.equal(x.run.retries, 3);
  assert.equal(x.run.calls, 4);
  assert.equal(x.run.app, null);
  assert.ok(x.run.spec && existsSync(x.run.spec), "spec names the last spec file");
  assert.match(lastLine(x.r.stdout), /^seeded todo haiku: spec_invalid retries=3 cost=\S+ seconds=\d+(\.\d+)?$/);
});

test("a valid spec without hooks is one call and ok, generated with --ui <target> into app/", LONG, async () => {
  const x = await seeded({ responses: [{ json: cliJson({ structured: todoSpec(), session: "s1" }) }], steps: [{ exit: 0, stdout: "ok: 1 resources" }] });
  const calls = x.claude.calls();
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.cwd, x.cell, "the CLI runs in the cell folder");
  for (const flag of ["--json-schema", "--strict-mcp-config", "--tools"]) assert.ok(calls[0]!.argv.includes(flag), `the call passes ${flag}`);
  assert.equal(calls[0]!.argv[calls[0]!.argv.indexOf("--tools") + 1], "", "no tools");
  assert.equal(calls[0]!.argv[calls[0]!.argv.indexOf("--max-budget-usd") + 1], String(CAP.haiku));
  assert.equal(calls[0]!.argv[calls[0]!.argv.indexOf("--model") + 1], "claude-haiku-5-5");
  const prompt = calls[0]!.prompt ?? "";
  for (const part of ["export type FieldType", "HookName", readFileSync(join(repo, "targets", "todo", "requests.md"), "utf8").trim().split("\n")[0]!]) {
    assert.ok(prompt.includes(part), `the prompt should hold ${part}`);
  }
  assert.ok(!prompt.includes("const fieldSchema"), "the type section stops before const fieldSchema");
  for (const doc of ["HOUSE-STACK.md", "UI-CONTRACT.md"]) {
    const first = readFileSync(join(repo, "trial", "phase4", doc), "utf8").trim().split("\n")[0]!;
    assert.ok(prompt.includes(first), `the prompt should hold ${doc}`);
  }
  const builds = x.build.calls();
  assert.equal(builds.length, 1);
  assert.deepEqual(builds[0]!.argv.slice(1), [x.app, "--ui", "todo"]);
  assert.deepEqual(builds[0]!.spec, todoSpec(), "the spec comes from structured_output");
  assert.equal(x.run.status, "ok");
  assert.equal(x.run.retries, 0);
  assert.equal(x.run.calls, 1);
  assert.equal(x.run.app, x.app);
  assert.deepEqual(x.run.custom, []);
  assert.deepEqual(readJson(x.run.spec), todoSpec());
  assert.match(lastLine(x.r.stdout), /^seeded todo haiku: ok retries=0 cost=0\.01 seconds=\d+(\.\d+)?$/);
});

test("the spec schema is API_SPEC_JSON_SCHEMA whose resources also allow hooks and actions, and whose fields allow format date and values; the module's own is unchanged", LONG, async () => {
  const x = await seeded({ responses: [{ json: cliJson({ structured: todoSpec() }) }], steps: [{ exit: 0 }] });
  const schema = x.claude.calls()[0]!.schema;
  const mod = require(join(repo, "dist", "http", "spec.js"));
  const item = schema.properties.resources.items;
  assert.equal(item.additionalProperties, false);
  assert.deepEqual(item.properties.hooks, { type: "array", items: { enum: [...mod.HOOK_NAMES] } });
  assert.equal(item.properties.actions.type, "array");
  assert.deepEqual(item.properties.actions.items.required, ["name"]);
  assert.deepEqual(Object.keys(item.properties.actions.items.properties).sort(), ["icon", "label", "name"]);
  const field = item.properties.fields.items;
  assert.equal(field.additionalProperties, false);
  assert.deepEqual(field.properties.format, { enum: ["email", "date"] });
  assert.deepEqual(field.properties.values, { type: "array", minItems: 1, maxItems: 50, items: { type: "string" } });
  const moduleField = mod.API_SPEC_JSON_SCHEMA.properties.resources.items.properties.fields.items;
  const rules = require(join(repo, "dist", "http", "business.js")).BUSINESS_JSON_SCHEMA;
  assert.deepEqual(item.properties.stateMachine, rules.resource.stateMachine, "the copy allows the business rules");
  assert.deepEqual(schema.properties.webhooks, rules.top.webhooks);
  const { values: _v, readOnly: _ro, label: _lb, tones: _tn, exclusiveMin: _xn, exclusiveMax: _xx, minLength: _ml, maxLength: _xl, currency: _cur, minItems: _mi, maxItems: _xi, accept: _ac, maxBytes: _mb, ignoreCase: _ic, user: _us, renamedFrom: _rf, deprecated: _dp, backfillFrom: _bf, column: _col, ...fieldRest } = field.properties;
  const { title: _tt, hooks: _h, hookSets: _hs, actions: _a, compare: _cmp, stateMachine: _sm, computed: _c, aggregates: _ag, owner: _o, permissions: _p, csv: _csv, ui: _ui, sortable: _so, search: _se, links: _li, filters: houseFilters, unique: _uq, noOverlap: _no, number: _nm, archive: _ar, capacity: _cp, monotonic: _mo, renamedFrom: _rn, table: _tb, id: _id, ...rest } = item.properties;
  assert.deepEqual(Object.keys(item.properties.ui.properties).sort(), ["childTabs", "detail", "icon", "view"], "the copy allows a resource's ui");
  // The list keys the house schema adds: sortable, search, links, and filters that may also be { field, match }.
  assert.deepEqual(houseFilters.items.oneOf[0], { type: "string" }, "a filter is still a field name");
  assert.deepEqual(Object.keys(houseFilters.items.oneOf[1].properties).sort(), ["field", "match"]);
  const moduleFilters = mod.API_SPEC_JSON_SCHEMA.properties.resources.items.properties.filters;
  const { whileParent: _wp, column: _rcol, ...refRest } = rest.refs.items.properties;
  const fields = { ...rest.fields, items: { ...field, properties: { ...fieldRest, type: moduleField.properties.type, format: moduleField.properties.format } } };
  const refs = { ...rest.refs, items: { ...rest.refs.items, properties: refRest } };
  const top = schema.properties;
  assert.deepEqual({ ...schema, properties: { resources: { ...top.resources, items: { ...item, properties: { ...rest, filters: moduleFilters, fields, refs } } } } },
    JSON.parse(JSON.stringify(mod.API_SPEC_JSON_SCHEMA)), "everything else is the module's schema");
  assert.equal(mod.API_SPEC_JSON_SCHEMA.properties.resources.items.properties.hooks, undefined, "src/http/spec.ts is not changed");
  assert.deepEqual(moduleField.properties.format, { enum: ["email"] }, "API_SPEC_JSON_SCHEMA still offers email only");
  assert.equal(moduleField.properties.values, undefined, "API_SPEC_JSON_SCHEMA has no values");
  assert.equal(schema.properties.checks.type, "array", "the copy also allows checks");
  assert.equal(mod.API_SPEC_JSON_SCHEMA.properties.checks, undefined, "API_SPEC_JSON_SCHEMA does not");
});

test("with hooks, the stub reaches the model, only the stub path is written, an extra path is named in reason, and the app is built again", LONG, async () => {
  const x = await seeded({
    target: "inventory",
    responses: [
      { json: cliJson({ structured: inventorySpec(), session: "s1" }) },
      { json: cliJson({ structured: files([{ path: STUB, content: "// mine\n" }, { path: "src/server/other.custom.ts", content: "// extra\n" }]), session: "s2" }) },
    ],
    steps: [{ exit: 0, stubs: [STUB] }, { exit: 0 }],
  });
  const calls = x.claude.calls();
  assert.equal(calls.length, 2);
  assert.ok(calls[1]!.prompt?.includes(x.build.stubText(STUB).trim()), "the custom-file prompt holds the stub");
  assert.equal(calls[1]!.resume, "s1");
  assert.deepEqual(Object.keys(calls[1]!.schema.properties), ["files"], "the custom-file schema is {files: [{path, content}]}");
  assert.deepEqual(calls[1]!.schema.properties.files.items.required, ["path", "content"]);
  assert.ok(!existsSync(join(x.app, "src/server/other.custom.ts")), "a path the generator did not stub is not written");
  assert.equal(readFileSync(join(x.app, STUB), "utf8"), "// mine\n");
  const builds = x.build.calls();
  assert.equal(builds.length, 2, "the app is generated again");
  assert.equal(builds[1]!.custom[STUB], "// mine\n");
  assert.equal(x.run.status, "ok");
  assert.match(x.run.reason, /src\/server\/other\.custom\.ts/);
  assert.deepEqual(x.run.custom, [{ path: STUB, written: true }]);
});

test("a gate failure after a custom file goes back to the model and counts a retry", LONG, async () => {
  const x = await seeded({
    target: "inventory",
    responses: [
      { json: cliJson({ structured: inventorySpec(), session: "s1" }) },
      { json: cliJson({ structured: files([{ path: STUB, content: "// v1\n" }]), session: "s2" }) },
      { json: cliJson({ structured: files([{ path: STUB, content: "// v2\n" }]), session: "s3" }) },
    ],
    steps: [{ exit: 0, stubs: [STUB] }, { exit: 3, stderr: "GATE FAILED (tsc):\nitem.custom.ts(1,1): error TS2304: v1 is wrong" }, { exit: 0 }],
  });
  const calls = x.claude.calls();
  assert.equal(calls.length, 3);
  assert.ok(calls[2]!.prompt?.includes("TS2304: v1 is wrong"), "the gate output goes back");
  assert.equal(calls[2]!.resume, "s2");
  assert.equal(readFileSync(join(x.app, STUB), "utf8"), "// v2\n");
  assert.equal(x.build.calls().length, 3);
  assert.equal(x.run.status, "ok");
  assert.equal(x.run.retries, 1);
});

test("a custom-exports mismatch asks for the spec once, then the files; the corrected spec is what gets generated", LONG, async () => {
  const fixed = { ...inventorySpec(), note: "declares cancel" };
  const mismatch = "GATE FAILED (custom exports):\n- src/server/item.custom.ts exports cancel, but no hook, action or transition effect of Item is exported as cancel, so it never runs.";
  const x = await seeded({
    target: "inventory",
    responses: [
      { json: cliJson({ structured: inventorySpec(), session: "s1" }) },
      { json: cliJson({ structured: files([{ path: STUB, content: "// v1\n" }]), session: "s2" }) },
      { json: cliJson({ structured: fixed, session: "s3" }) },
      { json: cliJson({ structured: files([{ path: STUB, content: "// v2\n" }]), session: "s4" }) },
    ],
    steps: [{ exit: 0, stubs: [STUB] }, { exit: 3, stderr: mismatch }, { exit: 3, stderr: mismatch }, { exit: 0 }],
  });
  const calls = x.claude.calls();
  assert.equal(calls.length, 4);
  assert.ok(calls[2]!.prompt?.includes("exports cancel") && calls[2]!.prompt?.includes("ApiSpec"), "the mismatch asks for the spec");
  assert.ok(calls[2]!.schema?.properties?.resources, "with the spec schema");
  assert.ok(calls[3]!.schema?.properties?.files, "then the files, with the files schema");
  assert.equal(x.build.calls()[2]!.spec.note, "declares cancel", "the corrected spec is generated");
  assert.equal(x.run.status, "ok");
  assert.equal(x.run.retries, 2);
});

test("gate failures after custom files run out the retry budget as custom_failed", LONG, async () => {
  const x = await seeded({
    target: "inventory",
    responses: [
      { json: cliJson({ structured: inventorySpec(), session: "s1" }) },
      ...[2, 3, 4, 5, 6].map((i) => ({ json: cliJson({ structured: files([{ path: STUB, content: `// v${i}\n` }]), session: `s${i}` }) })),
    ],
    // Each answer fails differently (the model is getting somewhere), so the budget is what ends the run.
    steps: [{ exit: 0, stubs: [STUB] }, ...[1, 2, 3, 4].map((n) => ({ exit: 3, stderr: `GATE FAILED (generated tests):\nnot ok ${n} - Item: case ${n} fails` }))],
  });
  assert.equal(x.claude.calls().length, 5, "a spec call, a custom-file call and 3 retries");
  assert.equal(x.run.status, "custom_failed");
  assert.equal(x.run.retries, 3);
  assert.equal(x.run.calls, 5);
});

test("the same gate failure twice in a row ends the run at once as custom_failed, naming the failed test, with no further call", LONG, async () => {
  const x = await seeded({
    target: "inventory",
    responses: [
      { json: cliJson({ structured: inventorySpec(), session: "s1" }) },
      ...[2, 3, 4, 5, 6].map((i) => ({ json: cliJson({ structured: files([{ path: STUB, content: `// v${i}\n` }]), session: `s${i}` }) })),
    ],
    // The test number and the duration change between runs; the failure is the same.
    steps: [
      { exit: 0, stubs: [STUB] },
      { exit: 3, stderr: "GATE FAILED (generated tests):\nnot ok 105 - Session: two overlapping creates at once, one wins\n  duration_ms: 31.3" },
      { exit: 3, stderr: "GATE FAILED (generated tests):\nnot ok 106 - Session: two overlapping creates at once, one wins\n  duration_ms: 44.9" },
    ],
  });
  assert.equal(x.claude.calls().length, 3, "a spec call, a custom-file call and one retry: the repeat stops the loop");
  assert.equal(x.run.status, "custom_failed");
  assert.equal(x.run.retries, 1);
  assert.match(x.run.reason, /the same gate failure came back/);
  assert.match(x.run.reason, /Session: two overlapping creates at once, one wins/);
});

test("a regeneration whose stepper validate fails after custom files is gate_failed with no further model call", LONG, async () => {
  const x = await seeded({
    target: "inventory",
    responses: [
      { json: cliJson({ structured: inventorySpec(), session: "s1" }) },
      { json: cliJson({ structured: files([{ path: STUB, content: "// v1\n" }]), session: "s2" }) },
      { json: cliJson({ structured: files([{ path: STUB, content: "// v2\n" }]), session: "s3" }) },
    ],
    steps: [{ exit: 0, stubs: [STUB] }, { exit: 3, stderr: "GATE FAILED (stepper validate): the stepper timed out after 120s" }, { exit: 0 }],
  });
  assert.equal(x.claude.calls().length, 2, "the spec call and the custom-file call, and no call for the stepper's failure");
  assert.equal(x.build.calls().length, 2);
  assert.equal(x.run.status, "gate_failed");
  assert.equal(x.run.retries, 0);
  assert.match(x.run.reason, /GATE FAILED \(stepper validate\): the stepper timed out/);
  assert.deepEqual(x.run.custom, [{ path: STUB, written: true }]);
});

test("a gate failure with no custom file written is gate_failed with no retry", LONG, async () => {
  const plain = await seeded({ responses: [{ json: cliJson({ structured: todoSpec() }) }], steps: [{ exit: 3, stderr: "GATE FAILED (tsc):\nboom" }] });
  assert.equal(plain.claude.calls().length, 1);
  assert.equal(plain.run.status, "gate_failed");
  assert.equal(plain.run.retries, 0);
  assert.match(plain.run.reason, /GATE FAILED \(tsc\)/);
  const left = await seeded({
    target: "inventory",
    responses: [{ json: cliJson({ structured: inventorySpec(), session: "s1" }) }, { json: cliJson({ structured: files([]), session: "s2" }) }],
    steps: [{ exit: 0, stubs: [STUB] }, { exit: 3, stderr: "GATE FAILED (generated tests): stub left" }],
  });
  assert.equal(left.claude.calls().length, 2, "the model left the stub, so the failure is not sent back");
  assert.equal(left.run.status, "gate_failed");
  assert.equal(left.run.retries, 0);
  assert.deepEqual(left.run.custom, [{ path: STUB, written: false }]);
  const refused = await seeded({ responses: [{ json: cliJson({ structured: todoSpec() }) }], steps: [{ exit: 4, stdout: "- src/server/app.ts was edited by hand" }] });
  assert.equal(refused.run.status, "gate_failed");
  assert.match(refused.run.reason, /edited by hand/);
});

test("cost, tokens and turns are summed over every call; subtype and isError are the last call's", LONG, async () => {
  const x = await seeded({
    responses: [
      { json: cliJson({ structured: { resources: [] }, session: "s1", cost: 0.1, turns: 1, usage: { input_tokens: 100, output_tokens: 10, cache_read_input_tokens: 1, cache_creation_input_tokens: 2 } }) },
      { json: cliJson({ structured: todoSpec(), session: "s2", cost: 0.2, turns: 2, usage: { input_tokens: 200, output_tokens: 20, cache_read_input_tokens: 3, cache_creation_input_tokens: 4 } }) },
    ],
    steps: [{ exit: 2, stdout: "- resources: must have at least 1 item" }, { exit: 0 }],
  });
  assert.equal(x.run.status, "ok");
  assert.ok(near(x.run.costUsd, 0.3), `costUsd ${x.run.costUsd}`);
  assert.equal(x.run.costEstimated, false);
  assert.deepEqual(x.run.tokens, { input: 300, output: 30, cacheRead: 4, cacheCreation: 6 });
  assert.equal(x.run.turns, 3);
  assert.equal(x.run.subtype, "success");
  assert.equal(x.run.isError, false);
  assert.equal(x.run.arm, "seeded");
  assert.equal(x.run.modelId, "claude-haiku-5-5");
  assert.ok(!Number.isNaN(Date.parse(x.run.startedAt)), "startedAt is an ISO time");
  assert.equal(typeof x.run.seconds, "number");
});

test("cache counts are null when no call's usage had the key", LONG, async () => {
  const x = await seeded({ responses: [{ json: cliJson({ structured: todoSpec(), usage: { input_tokens: 7, output_tokens: 3 } }) }], steps: [{ exit: 0 }] });
  assert.deepEqual(x.run.tokens, { input: 7, output: 3, cacheRead: null, cacheCreation: null });
});

test("a second call that prints no JSON counts at the per-call cap, estimated, and adds no tokens", LONG, async () => {
  const x = await seeded({
    responses: [
      { json: cliJson({ structured: todoSpec(), session: "s1", cost: 0.1, turns: 2, usage: { input_tokens: 100, output_tokens: 10, cache_read_input_tokens: 1, cache_creation_input_tokens: 2 } }) },
      { raw: "not json at all\n", exit: 1 },
    ],
    steps: [{ exit: 2, stdout: "- Todo: something" }],
  });
  assert.equal(x.claude.calls().length, 2);
  assert.equal(x.run.status, "model_error");
  assert.ok(near(x.run.costUsd, 0.1 + CAP.haiku), `costUsd ${x.run.costUsd}`);
  assert.equal(x.run.costEstimated, true);
  assert.deepEqual(x.run.tokens, { input: 100, output: 10, cacheRead: 1, cacheCreation: 2 });
  assert.equal(x.run.turns, 2);
  assert.equal(x.run.retries, 1);
  assert.equal(x.run.calls, 2);
});

test("a call whose subtype is error_max_budget_usd ends the run as budget", LONG, async () => {
  const x = await seeded({
    model: "opus",
    responses: [{ json: cliJson({ subtype: "error_max_budget_usd", isError: true, cost: 1.02, session: "s1" }), exit: 1 }],
    steps: [{ exit: 0 }],
  });
  assert.equal(x.claude.calls().length, 1);
  assert.equal(x.claude.calls()[0]!.argv[x.claude.calls()[0]!.argv.indexOf("--max-budget-usd") + 1], String(CAP.opus));
  assert.equal(x.build.calls().length, 0, "nothing is generated");
  assert.equal(x.run.status, "budget");
  assert.equal(x.run.costUsd, 1.02);
  assert.equal(x.run.costEstimated, false);
  assert.equal(x.run.subtype, "error_max_budget_usd");
  assert.equal(x.run.isError, true);
  assert.equal(x.run.app, null);
  assert.equal(x.run.spec, null);
});

test("nothing from targets/<t>/custom/ lands in the app", LONG, async () => {
  const theirs = readFileSync(join(repo, "targets", "inventory", "custom", STUB), "utf8");
  const x = await seeded({
    target: "inventory",
    responses: [{ json: cliJson({ structured: inventorySpec(), session: "s1" }) }, { json: cliJson({ structured: files([]), session: "s2" }) }],
    steps: [{ exit: 0, stubs: [STUB] }, { exit: 0 }],
  });
  assert.deepEqual(x.build.calls()[0]!.custom, {}, "no custom file before the first generation");
  assert.equal(readFileSync(join(x.app, STUB), "utf8"), x.build.stubText(STUB), "the stub is left as generated");
  assert.notEqual(readFileSync(join(x.app, STUB), "utf8"), theirs);
  assert.equal(x.run.status, "ok");
  assert.deepEqual(x.run.custom, [{ path: STUB, written: false }]);
  const rule = "the item is archived; its stock cannot be adjusted";
  assert.ok(theirs.includes(rule));
  for (const c of x.claude.calls()) assert.ok(!(c.prompt ?? "").includes(rule), "the hand-written file is never shown to the model");
});

test("PHASE4_RUNS inside the repo, an unknown target or model exit 2 with no call", LONG, async () => {
  const claude = fakeClaude([{ json: cliJson({ structured: todoSpec() }) }]);
  const build = fakeBuild([{ exit: 0 }]);
  const inRepo = join(repo, "out", `p4-seeded-refused-${process.pid}`);
  const cases: [string[], Record<string, string>, RegExp][] = [
    [["todo", "haiku"], { PHASE4_RUNS: inRepo }, /inside the repo/],
    [["nosuch", "haiku"], { PHASE4_RUNS: temp("p4-seeded-runs-") }, /unknown target/],
    [["todo", "sonnet"], { PHASE4_RUNS: temp("p4-seeded-runs-") }, /unknown model/],
    [["todo"], { PHASE4_RUNS: temp("p4-seeded-runs-") }, /usage/],
  ];
  for (const [args, env, why] of cases) {
    const r = await runSeeded(args, { ...env, PHASE4_CLAUDE: claude.path, PHASE4_BUILD: build.path });
    assert.equal(r.code, 2, `${args.join(" ")}: exit 2\n${r.stdout}${r.stderr}`);
    assert.match(r.stderr, why);
  }
  assert.ok(!existsSync(inRepo), "nothing is written inside the repo");
  assert.equal(claude.calls().length, 0, "no model call");
  assert.equal(build.calls().length, 0, "no generation");
});

test("a run recreates its cell folder", LONG, async () => {
  const runs = temp("p4-seeded-runs-");
  const cell = join(runs, "seeded", "todo", "haiku");
  const claude = fakeClaude([{ json: cliJson({ structured: todoSpec() }) }]);
  const build = fakeBuild([{ exit: 0 }]);
  const env = { PHASE4_RUNS: runs, PHASE4_CLAUDE: claude.path, PHASE4_BUILD: build.path };
  assert.equal((await runSeeded(["todo", "haiku"], env)).code, 0);
  writeFileSync(join(cell, "left-over.txt"), "from an earlier run");
  assert.equal((await runSeeded(["todo", "haiku"], env)).code, 0);
  assert.ok(!existsSync(join(cell, "left-over.txt")), "the cell folder is recreated");
  assert.equal(readJson(join(cell, "run.json")).status, "ok");
});

test("a generator that never exits is killed at PHASE4_BUILD_MINUTES and the run ends gate_failed with a run.json", LONG, async () => {
  const env = { PHASE4_BUILD_MINUTES: "0.02" };
  const first = await seeded({ env, responses: [{ json: cliJson({ structured: todoSpec(), session: "s1" }) }], steps: [{ exit: 0, hang: true }] });
  assert.equal(first.claude.calls().length, 1);
  assert.equal(first.run.status, "gate_failed");
  assert.equal(first.run.retries, 0);
  assert.match(first.run.reason, /0\.02 minutes/, "the reason names the limit");
  assert.ok(first.run.seconds < 60, `killed near its limit, not left to hang (${first.run.seconds} s)`);
  const second = await seeded({
    env,
    target: "inventory",
    responses: [
      { json: cliJson({ structured: inventorySpec(), session: "s1" }) },
      { json: cliJson({ structured: files([{ path: STUB, content: "// mine\n" }]), session: "s2" }) },
    ],
    steps: [{ exit: 0, stubs: [STUB] }, { exit: 0, hang: true }],
  });
  assert.equal(second.claude.calls().length, 2, "a hung gate is not sent back to the model");
  assert.equal(second.build.calls().length, 2);
  assert.equal(second.run.status, "gate_failed");
  assert.equal(second.run.retries, 0);
  assert.match(second.run.reason, /0\.02 minutes/);
  assert.deepEqual(second.run.custom, [{ path: STUB, written: true }]);
});

test("PHASE4_BUILD_MINUTES that is not a positive number of minutes exits 2 with no call", LONG, async () => {
  const claude = fakeClaude([{ json: cliJson({ structured: todoSpec() }) }]);
  const build = fakeBuild([{ exit: 0 }]);
  for (const bad of ["", "0", "-1", "soon", "99999999"]) {
    const r = await runSeeded(["todo", "haiku"], { PHASE4_RUNS: temp("p4-seeded-runs-"), PHASE4_BUILD_MINUTES: bad, PHASE4_CLAUDE: claude.path, PHASE4_BUILD: build.path });
    assert.equal(r.code, 2, `PHASE4_BUILD_MINUTES=${JSON.stringify(bad)}: exit 2\n${r.stdout}${r.stderr}`);
    assert.match(r.stderr, /PHASE4_BUILD_MINUTES/);
  }
  assert.equal(claude.calls().length, 0, "no model call");
  assert.equal(build.calls().length, 0, "no generation");
});

test("a stub the generator printed but did not leave is named in reason and not offered; the run still writes run.json", LONG, async () => {
  const GONE = "src/server/gone.custom.ts";
  const x = await seeded({
    target: "inventory",
    responses: [
      { json: cliJson({ structured: inventorySpec(), session: "s1" }) },
      { json: cliJson({ structured: files([{ path: STUB, content: "// mine\n" }, { path: GONE, content: "// no\n" }]), session: "s2" }) },
    ],
    steps: [{ exit: 0, stubs: [STUB], ghosts: [GONE] }, { exit: 0 }],
  });
  const calls = x.claude.calls();
  assert.equal(calls.length, 2);
  assert.ok(!(calls[1]!.prompt ?? "").includes(GONE), "the missing stub is not offered to the model");
  assert.ok(!existsSync(join(x.app, GONE)), "and not written");
  assert.equal(readFileSync(join(x.app, STUB), "utf8"), "// mine\n");
  assert.equal(x.run.status, "ok");
  assert.deepEqual(x.run.custom, [{ path: STUB, written: true }]);
  assert.match(x.run.reason, /gone\.custom\.ts/);
  const only = await seeded({
    target: "inventory",
    responses: [{ json: cliJson({ structured: inventorySpec(), session: "s1" }) }],
    steps: [{ exit: 0, ghosts: [GONE] }],
  });
  assert.equal(only.claude.calls().length, 1, "no stub left to send, so no custom-file call");
  assert.equal(only.run.status, "ok");
  assert.match(only.run.reason, /gone\.custom\.ts/);
});

/** A generated app as the fake generator lays it out: each file carries a marker, so a prompt shows what it read. */
const APP: Record<string, string> = {
  "src/server/hooks.ts": "// HOOKS-MARK\nexport type HookContext = { db: unknown };\nexport type Change<I> = { op: \"update\"; input: I };\nexport function actionRoute(): void {}\n",
  "src/server/http.ts": "// HTTP-REST-MARK\nexport class HttpError extends Error {\n  constructor(public status: number, message: string) { super(message); }\n}\nexport const NOT_SHOWN = 1;\n",
  "src/db/item-schema.ts": "// ITEM-SCHEMA-MARK v1\n",
  "src/db/tag-schema.ts": "// TAG-SCHEMA-MARK\n",
  "src/db/schema.ts": "// SCHEMA-INDEX-MARK\n",
  "src/shared/item.ts": "// SHARED-ITEM-MARK\n",
  "src/shared/tag.ts": "// SHARED-TAG-MARK\n",
  [STUB]: [
    'import type { Item } from "../db/item-schema.ts";',
    'import type { CreateItem } from "../shared/item.ts";',
    'import { HttpError } from "./http.ts";',
    'import type { HookContext } from "./hooks.ts";',
    "// STUB-MARK",
    "export async function beforeCreate(input: CreateItem, _ctx: HookContext): Promise<CreateItem> { return input; }",
    "",
  ].join("\n"),
};

/** Where `text` first appears in `prompt`, which must be after the stub and after the heading `path`. */
function shownAfterStub(prompt: string, path: string, text: string): void {
  const stub = prompt.indexOf("STUB-MARK");
  const at = prompt.indexOf(text);
  assert.ok(stub >= 0, "the prompt shows the stub");
  assert.ok(at > stub, `the prompt shows ${JSON.stringify(text)} after the stub`);
  const heading = prompt.lastIndexOf(path, at);
  assert.ok(heading > stub, `${JSON.stringify(text)} is under a heading naming ${path}`);
}

test("the custom-file and gate prompts show hooks.ts, HttpError's export line, the stubs' imports and every schema, read from the app each time", LONG, async () => {
  const x = await seeded({
    target: "inventory",
    responses: [
      { json: cliJson({ structured: inventorySpec(), session: "s1" }) },
      { json: cliJson({ structured: files([{ path: STUB, content: "// v1\n" }]), session: "s2" }) },
      { json: cliJson({ structured: files([{ path: STUB, content: "// v2\n" }]), session: "s3" }) },
    ],
    steps: [
      { exit: 0, stubs: [STUB], files: APP },
      { exit: 3, stderr: "GATE FAILED (tsc):\nitem.custom.ts(1,1): error TS2304: v1 is wrong", files: { "src/db/item-schema.ts": "// ITEM-SCHEMA-MARK v2\n" } },
      { exit: 0 },
    ],
  });
  const calls = x.claude.calls();
  assert.equal(calls.length, 3);
  const custom = calls[1]!.prompt ?? "";
  const gate = calls[2]!.prompt ?? "";
  shownAfterStub(custom, "src/server/hooks.ts", APP["src/server/hooks.ts"]!.trim());
  shownAfterStub(custom, "src/server/http.ts", "export class HttpError extends Error {");
  shownAfterStub(custom, "src/db/item-schema.ts", "// ITEM-SCHEMA-MARK v1");
  shownAfterStub(custom, "src/shared/item.ts", "// SHARED-ITEM-MARK");
  shownAfterStub(custom, "src/db/tag-schema.ts", "// TAG-SCHEMA-MARK");
  assert.equal(custom.split("ITEM-SCHEMA-MARK").length, 2, "an imported schema is shown once");
  for (const [mark, why] of [["HTTP-REST-MARK", "only HttpError's export line of http.ts"], ["NOT_SHOWN", "only HttpError's export line of http.ts"],
    ["SCHEMA-INDEX-MARK", "src/db/schema.ts is not a resource's schema"], ["SHARED-TAG-MARK", "a module no stub imports"]] as [string, string][]) {
    assert.ok(!custom.includes(mark), `the custom-file prompt does not show ${mark}: ${why}`);
  }
  assert.ok(!custom.includes("which the stub's comments mention, is exported by the generated"), "httpErrorHint's line is gone");
  assert.ok(gate.includes("TS2304: v1 is wrong"), "the gate output goes back");
  const failure = gate.indexOf("TS2304");
  for (const text of [APP["src/server/hooks.ts"]!.trim(), "export class HttpError extends Error {", "// SHARED-ITEM-MARK", "// TAG-SCHEMA-MARK"]) {
    assert.ok(gate.indexOf(text) > failure, `the gate prompt shows ${JSON.stringify(text)} too`);
  }
  assert.ok(gate.includes("// ITEM-SCHEMA-MARK v2") && !gate.includes("// ITEM-SCHEMA-MARK v1"), "the gate prompt reads the app again");
  assert.equal(x.run.status, "ok");
  assert.doesNotMatch(readFileSync(script, "utf8"), /httpErrorHint/);
});

test("an app without hooks.ts, http.ts or schemas still gets the custom-file prompt, with the stub", LONG, async () => {
  const x = await seeded({
    target: "inventory",
    responses: [{ json: cliJson({ structured: inventorySpec(), session: "s1" }) }, { json: cliJson({ structured: files([{ path: STUB, content: "// v1\n" }]), session: "s2" }) }],
    steps: [{ exit: 0, stubs: [STUB] }, { exit: 0 }],
  });
  assert.ok((x.claude.calls()[1]!.prompt ?? "").includes(x.build.stubText(STUB).trim()));
  assert.equal(x.run.status, "ok");
});

const CHAPTERS = (t: string): string[] => ["rules", `site/${t}`, "block/http_request", "block/http_assert_status", "block/http_assert_json", "block/http_store"];

test("the spec prompt shows the Check types and the book chapters, read with the target's site installed; the schema allows checks", LONG, async () => {
  const stepper = fakeStepper();
  const x = await seeded({ target: "books", env: stepper.env, responses: [{ json: cliJson({ structured: todoSpec() }) }], steps: [{ exit: 0 }] });
  const prompt = x.claude.calls()[0]!.prompt ?? "";
  for (const part of ["export type Check = ", "export type CheckStep = ", "checks?: Check[]"]) assert.ok(prompt.includes(part), `the prompt shows ${part}`);
  for (const part of ["values?: string[]", 'format?: "email" | "date"', "YYYY-MM-DD"]) assert.ok(prompt.includes(part), `the prompt shows the field options: ${part}`);
  assert.deepEqual(stepper.calls(), CHAPTERS("books").map((c) => ["stepper/main.py", "book", c]), "each chapter read once, in order");
  for (const c of CHAPTERS("books")) assert.ok(prompt.includes(`BOOK ${c}`) && prompt.includes(`the text of ${c}`), `the prompt shows the chapter ${c}`);
  assert.ok(prompt.includes("BOOK site/books installed=true"), "the site is installed under the target's name");
  assert.match(prompt, /Self-checks \(optional\)/);
  assert.match(prompt, /never used to judge/i, "the prompt says the checks never judge the app");
  const schema = x.claude.calls()[0]!.schema;
  const checks = schema.properties.checks;
  assert.equal(checks.type, "array");
  assert.deepEqual(checks.items.required, ["name", "description", "steps"]);
  assert.equal(checks.items.additionalProperties, false);
  assert.equal(checks.items.properties.name.pattern, "^[a-z][a-z0-9_]{0,40}$");
  assert.equal(checks.items.properties.steps.minItems, 1);
  assert.equal(checks.items.properties.steps.maxItems, 50);
  assert.deepEqual(checks.items.properties.steps.items.required, ["action", "description"]);
  assert.deepEqual(Object.keys(checks.items.properties.steps.items.properties).sort(), ["action", "description", "extra"]);
  assert.equal(checks.items.properties.steps.items.additionalProperties, false);
  assert.ok(!(schema.required as string[]).includes("checks"), "checks are optional");
});

test("a validator line about a check goes back to the model under the shared retry budget", LONG, async () => {
  const line = `- checks[0] "smoke": steps[0].extra.store_ide_as unknown_param: todo_create has no param 'store_ide_as'; fix: use 'store_id_as'; see book block/todo_create`;
  const x = await seeded({
    target: "inventory",
    responses: [
      { json: cliJson({ structured: inventorySpec(), session: "s1" }) },
      { json: cliJson({ structured: inventorySpec(), session: "s2" }) },
      ...[3, 4, 5, 6].map((i) => ({ json: cliJson({ structured: files([{ path: STUB, content: `// v${i}\n` }]), session: `s${i}` }) })),
    ],
    steps: [{ exit: 2, stdout: line }, { exit: 0, stubs: [STUB] }, ...[1, 2, 3].map((n) => ({ exit: 3, stderr: `GATE FAILED (tsc):\nitem.custom.ts(${n},1): error TS2304: wrong ${n}` }))],
  });
  const calls = x.claude.calls();
  assert.ok(calls[1]!.prompt?.includes(line), "the check's line goes back to the model");
  assert.equal(calls[1]!.resume, "s1");
  assert.equal(calls.length, 5, "the spec, its retry, the custom file and 2 gate retries: one budget of 3");
  assert.equal(x.run.status, "custom_failed");
  assert.equal(x.run.retries, 3);
});

test("a book that cannot be read: exit 2 before any model call or generation, and no cell folder", LONG, async () => {
  const claude = fakeClaude([{ json: cliJson({ structured: todoSpec() }) }]);
  const build = fakeBuild([{ exit: 0 }]);
  const failing = fakeStepper({ fail: true });
  for (const [what, env] of [
    ["a missing STEPPER_DIR", { STEPPER_DIR: join(temp("p4-seeded-nostepper-"), "missing") }],
    ["a Python that cannot read it", failing.env],
  ] as const) {
    const runs = temp("p4-seeded-runs-");
    const r = await runSeeded(["todo", "haiku"], { ...env, PHASE4_RUNS: runs, PHASE4_CLAUDE: claude.path, PHASE4_BUILD: build.path });
    assert.equal(r.code, 2, `${what}: exit 2\n${r.stdout}${r.stderr}`);
    assert.match(r.stderr, /book/, `${what}: the refusal names the book`);
    assert.ok(!existsSync(join(runs, "seeded")), `${what}: no cell folder`);
  }
  assert.equal(failing.calls().length, 1, "the failing Python was asked once");
  assert.equal(claude.calls().length, 0, "no model call");
  assert.equal(build.calls().length, 0, "no generation");
});

test("a generator stdout cut to its tail puts a note in reason that stub paths may be missing", LONG, async () => {
  const x = await seeded({ responses: [{ json: cliJson({ structured: todoSpec() }) }], steps: [{ exit: 0, junkMb: 33, stdout: "ok: 1 resources" }] });
  assert.equal(x.run.status, "ok");
  assert.match(x.run.reason, /build\.0\.log/);
  assert.match(x.run.reason, /stub paths .*may be missing/);
  const plain = await seeded({ responses: [{ json: cliJson({ structured: todoSpec() }) }], steps: [{ exit: 0, stdout: "ok: 1 resources" }] });
  assert.equal(plain.run.reason, "", "an uncut stdout adds no note");
});

test("the generator gets the allowlisted environment, without the host's secrets; the claude CLI keeps the runner's", LONG, async () => {
  const x = await seeded({ responses: [{ json: cliJson({ structured: todoSpec() }) }], steps: [{ exit: 0 }],
    env: { GH_TOKEN: "x", AWS_SECRET_ACCESS_KEY: "y" } });
  assert.equal(x.run.status, "ok", x.run.reason);
  const [build] = x.build.calls();
  assert.ok(build, "the generator ran");
  for (const k of ["GH_TOKEN", "AWS_SECRET_ACCESS_KEY"]) assert.ok(!build.env.includes(k), `the generator must not see ${k}`);
  assert.ok(build.env.includes("PATH"), "the generator sees PATH");
  for (const k of ["STEPPER_DIR", "STEPPER_PYTHON"]) assert.ok(build.env.includes(k), `the generator sees ${k}, to validate checks`);
  const [call] = x.claude.calls();
  for (const k of ["GH_TOKEN", "AWS_SECRET_ACCESS_KEY", "PATH"]) assert.ok(call!.env.includes(k), `the claude CLI still sees ${k}`);
});

test("SEEDED_PROMPT=book: the first prompt is the book's pack, not HOUSE-STACK.md; a spec with lint warnings gets one review round; the default is unchanged", LONG, async () => {
  // The inventory target is lint-clean now; a prose field called `note` is the warning that earns the review round.
  const noted = (): any => {
    const spec = inventorySpec();
    spec.resources[0].fields.push({ name: "note", type: "string", optional: true });
    return spec;
  };
  const warned = await seeded({
    target: "inventory",
    env: { SEEDED_PROMPT: "book" },
    responses: [{ json: cliJson({ structured: noted(), session: "s1" }) }, { json: cliJson({ structured: noted(), session: "s1" }) }],
    steps: [{ exit: 0, stdout: "ok: resources" }],
  });
  const calls = warned.claude.calls();
  const first = calls[0]!.prompt ?? "";
  assert.ok(first.includes("codegen: the book of this generator"), "the root page of the book is in the prompt");
  for (const doc of ["HOUSE-STACK.md", "UI-CONTRACT.md"]) {
    const line = readFileSync(join(repo, "trial", "phase4", doc), "utf8").trim().split("\n")[0]!;
    assert.ok(!first.includes(line), `the book prompt leaves out ${doc}`);
  }
  assert.equal(calls.length, 2, "one call and exactly one review round");
  assert.ok((calls[1]!.prompt ?? "").includes("long_text_by_meaning"), "the review carries the lint warning");
  assert.equal(warned.run.status, "ok");

  const plain = await seeded({ target: "inventory", responses: [{ json: cliJson({ structured: inventorySpec(), session: "s1" }) }], steps: [{ exit: 0, stdout: "ok: resources" }] });
  assert.equal(plain.claude.calls().length, 1, "the default arm has no review round");
  assert.ok(!(plain.claude.calls()[0]!.prompt ?? "").includes("codegen: the book of this generator"));
});
