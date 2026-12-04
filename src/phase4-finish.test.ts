// WP2.2: the finish gate in the seeded runner (FINISH_GATE=1), checked with a fake claude CLI (PHASE4_CLAUDE), a fake
// generator (PHASE4_BUILD) and a fake finish module (PHASE4_FINISH) that answers each gate run with a scripted report;
// the message the model gets is built by the real src/finish/feedback.ts. The fake claude also reads stream-json input,
// the way the real CLI takes image blocks. No browser, no network, no model. Every run uses a temporary PHASE4_RUNS.
// Also: runCapUsd and streamUserMessage of trial/phase4/claude.mjs, and spawnGroup's stdin.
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
interface Call { i: number; argv: string[]; cwd: string; prompt?: string; blocks?: string[]; outputFormat?: string; schema?: any; resume?: string; env: string[] }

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
const streamed = val('--input-format') === 'stream-json';
const stdin = streamed ? fs.readFileSync(0, 'utf8') : '';
const message = streamed ? JSON.parse(stdin.trim().split('\\n')[0]) : undefined;
const blocks = message ? message.message.content : undefined;
const raw = val('--json-schema');
const schema = raw === undefined ? undefined : JSON.parse(raw);
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ i: n, argv, cwd: process.cwd(), prompt: streamed ? (blocks.find((b) => b.type === 'text') || {}).text : val('-p'), blocks: blocks && blocks.map((b) => b.type), outputFormat: val('--output-format'), schema, resume: val('--resume'), env: Object.keys(process.env) }) + '\\n');
const r = responses[Math.min(n, responses.length - 1)] || {};
if (r.json) { if (streamed) process.stdout.write(JSON.stringify({ type: 'system', subtype: 'init' }) + '\\n'); process.stdout.write(JSON.stringify(r.json) + '\\n'); }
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

// ---------- The fake finish module ----------

const PNG_1X1 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
type Rep = { ok: boolean; failures: any[]; setup?: string };

const specFailure = (page = "todos-detail", extra: object = {}): any => ({
  kind: "probe", owner: "spec", page, cell: "panel-frame-ui/default phone light",
  message: "heading-uuid: the h1 shows an id", hint: "Give the resource a `title` so every record has a heading.", chapter: "layout", ...extra,
});
const generatorFailure = (): any => ({ kind: "probe", owner: "generator", page: "todos-list", message: "nav-landmark: no nav", cell: "panel-frame-ui/default desktop light" });
const bad = (...failures: any[]): Rep => ({ ok: false, failures });
const good: Rep = { ok: true, failures: [] };

/** A fake src/finish: gate run i answers reports[i] (the last again), recording its arguments. */
function fakeFinish(reports: Rep[]): { path: string; calls: () => { app: string; round: number; spec: any; outDir: string }[] } {
  const dir = temp("p4-finish-gate-");
  const log = join(dir, "calls.jsonl");
  const conf = join(dir, "reports.json");
  writeFileSync(conf, JSON.stringify(reports));
  const file = join(dir, "finish.js");
  writeFileSync(file, `'use strict';
const fs = require('node:fs');
const reports = JSON.parse(fs.readFileSync(${JSON.stringify(conf)}, 'utf8'));
const rep = require(${JSON.stringify(join(repo, "dist", "finish", "report.js"))});
const fb = require(${JSON.stringify(join(repo, "dist", "finish", "feedback.js"))});
exports.countByOwner = rep.countByOwner;
exports.agentMessage = fb.agentMessage;
exports.finishGate = async (app, opts) => {
  const n = fs.existsSync(${JSON.stringify(log)}) ? fs.readFileSync(${JSON.stringify(log)}, 'utf8').split('\\n').filter(Boolean).length : 0;
  fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ app, round: opts.round, spec: opts.spec, outDir: opts.outDir }) + '\\n');
  const r = reports[Math.min(n, reports.length - 1)];
  if (r.setup) return { ok: false, exit: 2, lines: [r.setup] };
  return { ok: r.ok, exit: r.ok ? undefined : 6, lines: [], report: { ok: r.ok, rounds: opts.round, failures: r.failures } };
};
`);
  const calls = (): any[] => (existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  return { path: file, calls };
}

const revised = (): any => ({ ...todoSpec(), ui: { kit: "shadcn" } });
const answer = (structured: unknown, cost = 0.01, session = "s1"): Response => ({ json: cliJson({ structured, cost, session }) });
const FINISH = (gate: { path: string }, extra: Record<string, string> = {}): Record<string, string> => ({ FINISH_GATE: "1", PHASE4_FINISH: gate.path, ...extra });

// ---------- The tests ----------

test("a fix on round 1: the spec-owned failures go back grouped by page with hint and chapter, the app is generated again, the second gate run is clean", LONG, async () => {
  const gate = fakeFinish([bad(specFailure("todos-detail"), specFailure("todos-list", { message: "clipped-text: cut off" }), generatorFailure()), good]);
  const x = await seeded({
    responses: [answer(todoSpec(), 0.01, "s1"), answer(revised(), 0.02, "s2")],
    steps: [{ exit: 0 }, { exit: 0 }],
    env: FINISH(gate),
  });
  const calls = x.claude.calls();
  assert.equal(calls.length, 2, "the spec, then one finish round");
  assert.equal(calls[1]!.resume, "s1", "the finish round resumes the session");
  const p = calls[1]!.prompt ?? "";
  assert.ok(p.includes("### todos-detail") && p.includes("### todos-list"), "grouped by page");
  assert.ok(p.includes("Give the resource a `title`") && p.includes("book chapter: layout"), "hint and chapter");
  assert.ok(p.includes("### book layout"), "the chapter text follows");
  assert.ok(!p.includes("nav-landmark"), "a generator failure is never sent");
  assert.deepEqual(calls[1]!.argv.includes("--input-format"), false, "text only without FINISH_IMAGES");
  assert.equal(x.build.calls().length, 2, "generated again from the revised spec");
  assert.deepEqual(x.build.calls()[1]!.spec, revised());
  assert.deepEqual(gate.calls().map((c) => c.round), [1, 2]);
  assert.deepEqual(gate.calls()[0]!.spec, todoSpec(), "the gate is told the spec the app was built from");
  assert.equal(x.run.status, "ok");
  assert.equal(x.run.finish.rounds, 1);
  assert.equal(x.run.finish.ok, true);
  assert.deepEqual(x.run.finish.failuresByOwner, { spec: 0, generator: 0, custom: 0 });
  assert.deepEqual(x.run.finish.initialFailuresByOwner, { spec: 2, generator: 1, custom: 0 });
  assert.ok(near(x.run.finish.costUsd, 0.02), `finish.costUsd ${x.run.finish.costUsd}`);
  assert.ok(near(x.run.costUsd, 0.03));
  assert.ok(existsSync(join(x.cell, "finish.1.json")) && existsSync(join(x.cell, "finish.2.json")), "each gate report is kept");
});

test("a gate that is never satisfied: the run ledger stops it as cost_capped before the call that could pass the cap, and the app is kept", LONG, async () => {
  // haiku: call cap 0.25, so the default run cap is 0.75. Two calls of 0.3 leave 0.6; 0.6 + 0.25 > 0.75.
  const gate = fakeFinish([bad(specFailure())]);
  const x = await seeded({
    responses: [answer(todoSpec(), 0.3, "s1"), answer(revised(), 0.3, "s2"), answer(revised(), 0.3, "s3")],
    steps: [{ exit: 0 }],
    env: FINISH(gate),
  });
  assert.equal(x.claude.calls().length, 2, "the third call is not made");
  assert.equal(x.run.status, "cost_capped");
  assert.match(x.run.reason, /cost cap is \$0\.75/);
  assert.equal(x.run.finish.rounds, 1);
  assert.equal(x.run.finish.ok, false);
  assert.equal(x.run.finish.failuresByOwner.spec, 1);
  assert.ok(near(x.run.costUsd, 0.6));
  assert.equal(x.run.app, x.app, "the built app is kept");
  assert.match(lastLine(x.r.stdout), /^seeded todo haiku: cost_capped /);
});

test("FINISH_ROUNDS bounds the fix rounds: two rounds that fix nothing leave the spec failures in run.json, status ok, and the gate looks a third time", LONG, async () => {
  const gate = fakeFinish([bad(specFailure())]);
  const x = await seeded({
    responses: [answer(todoSpec(), 0.01, "s1"), answer(revised(), 0.01, "s2")],
    steps: [{ exit: 0 }],
    env: FINISH(gate),
  });
  assert.equal(x.claude.calls().length, 3, "the spec and two finish rounds");
  assert.deepEqual(gate.calls().map((c) => c.round), [1, 2, 3]);
  assert.equal(x.run.status, "ok");
  assert.equal(x.run.finish.rounds, 2);
  assert.equal(x.run.finish.ok, false);
  assert.match(x.run.reason, /1 spec-owned failure\(s\) remain after 2 round\(s\)/);
  const one = await seeded({ responses: [answer(todoSpec())], steps: [{ exit: 0 }], env: FINISH(gate, { FINISH_ROUNDS: "0" }) });
  assert.equal(one.claude.calls().length, 1, "FINISH_ROUNDS=0 only looks");
  assert.equal(one.run.finish.rounds, 0);
  assert.equal(one.run.finish.failuresByOwner.spec, 1);
});

test("a generator-owned or custom-owned failure is recorded and never sent back: no model call, no second build", LONG, async () => {
  const gate = fakeFinish([bad(generatorFailure(), { kind: "workflow", owner: "custom", message: "step failed in a custom action" })]);
  const x = await seeded({ responses: [answer(todoSpec())], steps: [{ exit: 0 }], env: FINISH(gate) });
  assert.equal(x.claude.calls().length, 1);
  assert.equal(x.build.calls().length, 1);
  assert.equal(gate.calls().length, 1, "one look, nothing to fix");
  assert.equal(x.run.status, "ok");
  assert.equal(x.run.finish.rounds, 0);
  assert.equal(x.run.finish.ok, false);
  assert.deepEqual(x.run.finish.failuresByOwner, { spec: 0, generator: 1, custom: 1 });
});

test("without FINISH_GATE nothing changes: the gate module is not loaded, run.json has no finish, and there is no ledger", LONG, async () => {
  const gate = fakeFinish([bad(specFailure())]);
  const x = await seeded({
    responses: [answer(todoSpec(), 0.9)],
    steps: [{ exit: 0 }],
    env: { PHASE4_FINISH: gate.path },
  });
  assert.equal(x.run.status, "ok");
  assert.equal("finish" in x.run, false);
  assert.equal(gate.calls().length, 0);
});

test("RUN_CAP_USD alone turns the ledger on for the ordinary calls: a retry that would pass it is not made", LONG, async () => {
  const x = await seeded({
    responses: [answer(todoSpec(), 0.1, "s1")],
    steps: [{ exit: 2, stdout: "- Todo: something" }],
    env: { RUN_CAP_USD: "0.3" },
  });
  assert.equal(x.claude.calls().length, 1);
  assert.equal(x.run.status, "cost_capped");
  assert.equal(x.run.retries, 1);
  assert.equal("finish" in x.run, false);
});

test("FINISH_IMAGES=1 sends the worst screenshots as image blocks through stream-json input; a screenshot too tall is left out", LONG, async () => {
  const dir = temp("p4-finish-shots-");
  const png = join(dir, "todos-detail-light.png");
  writeFileSync(png, PNG_1X1);
  const tall = join(dir, "tall.png");
  const t = Buffer.from(PNG_1X1);
  t.writeUInt32BE(9000, 20);
  writeFileSync(tall, t);
  const gate = fakeFinish([bad(specFailure("todos-detail", { screenshot: png }), specFailure("todos-list", { screenshot: tall })), good]);
  const x = await seeded({ responses: [answer(todoSpec(), 0.01, "s1"), answer(revised(), 0.01, "s2")], steps: [{ exit: 0 }], env: FINISH(gate, { FINISH_IMAGES: "1" }) });
  const second = x.claude.calls()[1]!;
  assert.deepEqual(second.blocks, ["text", "image"], "the text and the one screenshot that fits");
  assert.ok(second.argv.includes("--input-format") && second.argv[second.argv.indexOf("--input-format") + 1] === "stream-json");
  assert.equal(second.outputFormat, "stream-json");
  assert.ok(!second.argv.includes("### todos-detail"), "the prompt travels on stdin, not in argv");
  assert.ok((second.prompt ?? "").includes("### todos-detail"));
  assert.equal(second.resume, "s1");
  assert.equal(x.run.status, "ok");
  assert.equal(x.run.finish.ok, true);
  assert.equal(x.claude.calls()[0]!.blocks, undefined, "the first call is plain text");
});

test("a gate that cannot run is a note: the run stays ok and finish says why", LONG, async () => {
  const gate = fakeFinish([{ ok: false, failures: [], setup: "no browser here" }]);
  const x = await seeded({ responses: [answer(todoSpec())], steps: [{ exit: 0 }], env: FINISH(gate) });
  assert.equal(x.run.status, "ok");
  assert.match(x.run.finish.error, /no browser here/);
  assert.match(x.run.reason, /the finish gate did not run: no browser here/);
});

test("a revised spec the generator refuses goes back with its messages; one that is still refused is dropped and the spec before it is generated again", LONG, async () => {
  const gate = fakeFinish([bad(specFailure()), good]);
  const x = await seeded({
    responses: [answer(todoSpec(), 0.01, "s1"), answer(revised(), 0.01, "s2"), answer(revised(), 0.01, "s3")],
    steps: [{ exit: 0 }, { exit: 2, stdout: "- Todo: bad key" }, { exit: 2, stdout: "- Todo: bad key" }, { exit: 2, stdout: "- Todo: bad key" }, { exit: 2, stdout: "- Todo: bad key" }, { exit: 0 }],
    env: FINISH(gate, { FINISH_ROUNDS: "1" }),
  });
  const calls = x.claude.calls();
  assert.ok((calls[2]!.prompt ?? "").includes("- Todo: bad key"), "the validator's lines go back");
  assert.equal(x.run.finish.rounds, 1);
  assert.equal(x.run.status, "ok");
  assert.match(x.run.reason, /the revised spec was dropped/);
  assert.deepEqual(x.build.calls().at(-1)!.spec, todoSpec(), "the spec before the revision is generated again");
});

test("FINISH_GATE, FINISH_ROUNDS, FINISH_IMAGES and RUN_CAP_USD that are not understood exit 2 with no call", LONG, async () => {
  for (const env of <Record<string, string>[]>[{ FINISH_GATE: "yes" }, { FINISH_GATE: "1", FINISH_ROUNDS: "-1" }, { FINISH_GATE: "1", FINISH_ROUNDS: "9" }, { FINISH_IMAGES: "2" }, { RUN_CAP_USD: "free" }, { RUN_CAP_USD: "0" }]) {
    const runs = temp("p4-finish-runs-");
    const claude = fakeClaude([answer(todoSpec())]);
    const build = fakeBuild([{ exit: 0 }]);
    const r = await runSeeded(["todo", "haiku"], { ...env, PHASE4_RUNS: runs, PHASE4_CLAUDE: claude.path, PHASE4_BUILD: build.path });
    assert.equal(r.code, 2, `${JSON.stringify(env)}:\n${r.stderr}`);
    assert.equal(claude.calls().length, 0);
  }
});

// ---------- trial/phase4/claude.mjs ----------

/** Runs ESM code in a child Node (the compiled tests are CommonJS and cannot import a .mjs). */
function esm(code: string): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((res) => {
    const { NODE_TEST_CONTEXT: _o, ...env } = process.env;
    const p = spawn(process.execPath, ["--input-type=module", "-e", code], { cwd: repo, env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    p.stdout.on("data", (d) => (stdout += d));
    p.stderr.on("data", (d) => (stderr += d));
    p.on("close", (c) => res({ code: c, stdout, stderr }));
  });
}
const claudeMjs = join(repo, "trial", "phase4", "claude.mjs");

test("runCapUsd is RUN_CAP_USD, else 3 x the model's call cap, and refuses what is not a positive number", LONG, async () => {
  const r = await esm(`import { runCapUsd } from ${JSON.stringify(claudeMjs)};
const out = [runCapUsd("haiku", {}), runCapUsd("opus", {}), runCapUsd("haiku", { RUN_CAP_USD: "1.5" })];
for (const bad of ["0", "-1", "x"]) { try { runCapUsd("haiku", { RUN_CAP_USD: bad }); out.push("no throw"); } catch (e) { out.push(e instanceof TypeError); } }
console.log(JSON.stringify(out));`);
  assert.equal(r.code, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), [0.75, 3, 1.5, true, true, true]);
});

test("streamUserMessage is one JSON line: the text, then each PNG as a base64 image block; spawnGroup writes `input` to stdin and closes it", LONG, async () => {
  const r = await esm(`import { streamUserMessage, spawnGroup } from ${JSON.stringify(claudeMjs)};
const line = streamUserMessage("hi", ["QQ==", "Qg=="]);
const echo = await spawnGroup(process.execPath, ["-e", "process.stdin.pipe(process.stdout)"], { cwd: process.cwd(), env: process.env, timeoutMs: 10000, input: "abc" });
const none = await spawnGroup(process.execPath, ["-e", "process.stdin.on('data',()=>{}).on('end',()=>process.stdout.write('closed'))"], { cwd: process.cwd(), env: process.env, timeoutMs: 10000 });
console.log(JSON.stringify({ line, echo: echo.stdout, none: none.stdout }));`);
  assert.equal(r.code, 0, r.stderr);
  const o = JSON.parse(r.stdout);
  assert.ok(o.line.endsWith("\n") && o.line.trim().split("\n").length === 1);
  const m = JSON.parse(o.line);
  assert.equal(m.type, "user");
  assert.deepEqual(m.message.content.map((b: any) => b.type), ["text", "image", "image"]);
  assert.deepEqual(m.message.content[1].source, { type: "base64", media_type: "image/png", data: "QQ==" });
  assert.equal(o.echo, "abc");
  assert.equal(o.none, "closed", "stdin is closed without input too");
});
