// Story 3: Run the seeded arm on the house stack
// The claude CLI is a fake (PHASE4_CLAUDE) answering from a list and recording each call's argv; the generator
// is a fake PHASE4_BUILD reproducing the real one's exit codes and lines (spec.md Story 3). The seeded runner has
// no isolation, so the fakes may read the files beside them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import {
  LONG, MODELS, REPO, SEEDED_CALL_CAP, argAfter, cellDir, cliJson, existsSync, fakeBuild, fakeSeededClaude, join,
  lastLine, node, readFileSync, readJson, refSpec, RUN_SEEDED, runsRoot, tail,
} from './helpers.mjs';

const STUB = 'src/server/item.custom.ts';
const todoSpec = () => refSpec('todo');
const inventorySpec = () => refSpec('inventory'); // declares hooks and an action on Item
const filesOut = (files) => ({ files });

/** One seeded run with the given fake answers and generator steps. */
async function seededRun({ responses, steps, target = 'todo', model = 'haiku' }) {
  const runs = runsRoot();
  const claude = fakeSeededClaude(responses);
  const build = fakeBuild(steps);
  const r = await node(RUN_SEEDED, [target, model], { env: { PHASE4_RUNS: runs, PHASE4_CLAUDE: claude.path, PHASE4_BUILD: build.path } });
  const cell = cellDir(runs, 'seeded', target, model);
  const runJson = () => readJson(join(cell, 'run.json'), `<PHASE4_RUNS>/seeded/${target}/${model}/run.json`);
  return { r, runs, cell, app: join(cell, 'app'), claude, build, runJson };
}

const exitedOk = (x) => assert.equal(x.r.status, 0, `run-seeded.mjs should exit 0 once run.json is written:\n${tail(x.r)}`);
const schemaText = (c) => JSON.stringify(c.schema ?? null);

// - [ ] `node trial/phase4/run-seeded.mjs <target> <model>` asks the model (no tools, structured output) for an
//       `ApiSpec` whose schema allows `hooks` and `actions`, and generates it with
//       `node <PHASE4_BUILD> <spec> <app> --ui <target>` (default `dist/backend/build.js`) in
//       `<PHASE4_RUNS>/seeded/<target>/<model>/app/`.
test('run-seeded.mjs asks for an ApiSpec whose schema allows hooks and actions and generates it with --ui <target> in app/', LONG, async () => {
  const x = await seededRun({ responses: [{ json: cliJson({ structured: todoSpec(), session: 'sess-a' }) }], steps: [{ exit: 0, stdout: 'ok: 1 resources' }] });
  exitedOk(x);
  const calls = x.claude.calls();
  assert.equal(calls.length, 1, 'one model call');
  assert.ok(calls[0].schema && typeof calls[0].schema === 'object', 'the call should pass a JSON schema');
  for (const key of ['resources', 'hooks', 'actions']) assert.ok(schemaText(calls[0]).includes(`"${key}"`), `the schema should allow ${key}`);
  // The schema is the generator's own (HOUSE_SPEC_JSON_SCHEMA), so the model can ask for every option it takes: a
  // hand-built copy once left out `ui`, and no seeded app could ask for the UI kit its request named.
  const house = createRequire(import.meta.url)(resolve(REPO, 'dist', 'http', 'spec.js')).HOUSE_SPEC_JSON_SCHEMA;
  assert.deepEqual(calls[0].schema, house, 'the spec call should pass HOUSE_SPEC_JSON_SCHEMA');
  assert.ok(calls[0].schema.properties.ui, 'the schema should allow ui (kit, theme, motion)');
  assert.equal(calls[0].cwd, x.cell, 'the CLI runs with cwd <PHASE4_RUNS>/seeded/<target>/<model>/');
  const builds = x.build.calls();
  assert.equal(builds.length, 1, 'the generator should run once');
  const [, app, ...rest] = builds[0].argv;
  assert.equal(resolve(builds[0].cwd, app), x.app, 'the app folder should be <PHASE4_RUNS>/seeded/todo/haiku/app');
  assert.deepEqual(rest, ['--ui', 'todo'], 'the generator should get --ui <target>');
  assert.deepEqual(builds[0].spec, todoSpec(), 'the generator should get the spec the model returned');
  const run = x.runJson();
  assert.equal(run.status, 'ok');
  assert.equal(run.app, x.app);
  assert.ok(run.spec && existsSync(resolve(x.cell, run.spec)), 'run.json spec should name the spec file');
  assert.deepEqual(JSON.parse(readFileSync(resolve(x.cell, run.spec), 'utf8')), todoSpec());
  assert.match(lastLine(x.r.stdout), /^seeded todo haiku: ok retries=0 cost=\S+ seconds=\d+(\.\d+)?$/);
});

// - [ ] Every call passes its schema with `--json-schema <schema>`, and the runner reads the spec, and later the
//       custom files (`{files: [{path, content}]}`), from the `structured_output` field of the CLI's JSON.
test('every call passes --json-schema, and the spec and the custom files are read from structured_output', LONG, async () => {
  const decoy = JSON.stringify({ resources: [{ name: 'Decoy', path: 'decoys' }] });
  const x = await seededRun({
    target: 'inventory',
    responses: [
      { json: cliJson({ structured: inventorySpec(), session: 's1', result: decoy }) },
      { json: cliJson({ structured: filesOut([{ path: STUB, content: '// written by the model\n' }]), session: 's2', result: 'files: none' }) },
    ],
    steps: [{ exit: 0, stubs: [STUB] }, { exit: 0 }],
  });
  exitedOk(x);
  const calls = x.claude.calls();
  assert.equal(calls.length, 2, 'a spec call and a custom-file call');
  for (const c of calls) assert.ok(c.argv.includes('--json-schema'), `call ${c.i} should pass --json-schema`);
  for (const key of ['files', 'path', 'content']) assert.ok(schemaText(calls[1]).includes(`"${key}"`), `the custom-file schema should have ${key}`);
  const builds = x.build.calls();
  assert.deepEqual(builds[0].spec, inventorySpec(), 'the spec comes from structured_output, not from result');
  assert.equal(builds[1]?.custom[STUB], '// written by the model\n', 'the custom file comes from structured_output');
});

// - [ ] The runner reads the generator's outcome from its exit code and output, which a fake `PHASE4_BUILD`
//       must reproduce: exit 0 success; exit 2 an invalid spec, one `- <message>` line per problem; exit 3 a
//       gate failure, output starting `GATE FAILED (<step>):`; exit 4 a regeneration refusal; and one line
//       `wrote stub: <path>` (path relative to the app) for each custom-file stub it wrote.
test('the generator\'s exit 3 (GATE FAILED) is a gate failure and its exit 4 (refusal) is not ok', LONG, async () => {
  const gate = await seededRun({ responses: [{ json: cliJson({ structured: todoSpec() }) }], steps: [{ exit: 3, stderr: 'GATE FAILED (tsc):\nsrc/server/main.ts(1,1): error TS1005' }] });
  exitedOk(gate);
  assert.equal(gate.runJson().status, 'gate_failed');
  const refused = await seededRun({ responses: [{ json: cliJson({ structured: todoSpec() }) }], steps: [{ exit: 4, stdout: '- src/server/todo-router.ts was edited by hand' }] });
  exitedOk(refused);
  assert.notEqual(refused.runJson().status, 'ok', 'a regeneration refusal is not a success');
});

test('the generator\'s `wrote stub: <path>` lines name the custom files the model is asked for', LONG, async () => {
  const x = await seededRun({
    target: 'inventory',
    responses: [{ json: cliJson({ structured: inventorySpec(), session: 's1' }) }, { json: cliJson({ structured: filesOut([{ path: STUB, content: '// model\n' }]), session: 's2' }) }],
    steps: [{ exit: 0, stubs: [STUB] }, { exit: 0 }],
  });
  exitedOk(x);
  const calls = x.claude.calls();
  assert.equal(calls.length, 2, 'a custom-file call should follow the stub line');
  assert.ok(calls[1].prompt.includes(STUB), 'the custom-file prompt should name the stub path');
  assert.deepEqual(x.runJson().custom, [{ path: STUB, written: true }]);
});

// - [ ] Every prompt reaches the CLI as the argument of `-p`. Validator messages (build exit 2) go back to the
//       model in the same conversation, which means the next call passes `--resume <session_id>` with the
//       `session_id` of the previous call's JSON; at most 3 retries in all.
test('validator messages go back to the model with --resume <session_id of the previous call>', LONG, async () => {
  const bad = { resources: [{ ...todoSpec().resources[0], path: 'Todos' }] };
  const problems = ['- resources[0].path: must match ^[a-z][a-z0-9-]*$', '- resources[0].fields[0].type: unknown type "strng"'];
  const x = await seededRun({
    responses: [{ json: cliJson({ structured: bad, session: 'sess-1' }) }, { json: cliJson({ structured: todoSpec(), session: 'sess-2' }) }],
    steps: [{ exit: 2, stdout: problems.join('\n') }, { exit: 0 }],
  });
  exitedOk(x);
  const calls = x.claude.calls();
  assert.equal(calls.length, 2);
  for (const c of calls) assert.ok(typeof c.prompt === 'string' && c.prompt.length > 0, `call ${c.i}: the prompt should be the argument of -p`);
  for (const p of problems) assert.ok(calls[1].prompt.includes(p.slice(2)), `the retry prompt should carry "${p.slice(2)}"`);
  assert.equal(calls[0].resume, undefined, 'the first call starts a conversation');
  assert.equal(calls[1].resume, 'sess-1', 'the retry should pass --resume with the first call\'s session_id');
  const run = x.runJson();
  assert.equal(run.status, 'ok');
  assert.equal(run.retries, 1);
  assert.equal(run.calls, 2);
  assert.deepEqual(x.build.calls()[1].spec, todoSpec(), 'the corrected spec is generated');
});

test('at most 3 retries: a spec still invalid after them is spec_invalid with no app', LONG, async () => {
  const x = await seededRun({
    responses: [1, 2, 3, 4, 5].map((i) => ({ json: cliJson({ structured: todoSpec(), session: `sess-${i}` }) })),
    steps: [{ exit: 2, stdout: '- resources[0]: still wrong' }],
  });
  exitedOk(x);
  const calls = x.claude.calls();
  assert.equal(calls.length, 4, 'one call and 3 retries, no more');
  assert.deepEqual(calls.map((c) => c.resume), [undefined, 'sess-1', 'sess-2', 'sess-3'], 'each retry resumes the previous call\'s session');
  const run = x.runJson();
  assert.equal(run.status, 'spec_invalid');
  assert.equal(run.retries, 3);
  assert.equal(run.calls, 4);
  assert.equal(run.app, null, 'no app');
});

// - [ ] When the spec declares hooks or actions, the model gets the stub the generator wrote for each
//       `src/server/<name>.custom.ts` and returns its contents; only those paths are written, and the app is
//       generated again. A gate failure after that goes back to the model under the same retry budget.
test('the model gets each stub, only stub paths are written, the app is generated again, and a gate failure goes back to the model', LONG, async () => {
  const x = await seededRun({
    target: 'inventory',
    responses: [
      { json: cliJson({ structured: inventorySpec(), session: 's1', cost: 0.1 }) },
      { json: cliJson({ structured: filesOut([{ path: STUB, content: '// v1\n' }, { path: 'src/server/other.custom.ts', content: '// not asked for\n' }]), session: 's2', cost: 0.2 }) },
      { json: cliJson({ structured: filesOut([{ path: STUB, content: '// v2\n' }]), session: 's3', cost: 0.3 }) },
    ],
    steps: [{ exit: 0, stubs: [STUB] }, { exit: 3, stderr: 'GATE FAILED (tsc):\nsrc/server/item.custom.ts(1,1): error TS2304: v1 is wrong' }, { exit: 0 }],
  });
  exitedOk(x);
  const calls = x.claude.calls();
  assert.equal(calls.length, 3);
  assert.ok(calls[1].prompt.includes(x.build.stubText(STUB).trim()), 'the custom-file prompt should hold the stub the generator wrote');
  assert.equal(calls[1].resume, 's1');
  assert.ok(!existsSync(join(x.app, 'src/server/other.custom.ts')), 'a path the generator did not stub is not written');
  const builds = x.build.calls();
  assert.equal(builds.length, 3, 'the app is generated again after each set of custom files');
  assert.equal(builds[1].custom[STUB], '// v1\n', 'the second generation sees the model\'s file');
  assert.ok(calls[2].prompt.includes('TS2304: v1 is wrong'), 'the gate failure should go back to the model');
  assert.equal(calls[2].resume, 's2');
  assert.equal(builds[2].custom[STUB], '// v2\n');
  assert.equal(readFileSync(join(x.app, STUB), 'utf8'), '// v2\n');
  const run = x.runJson();
  assert.equal(run.status, 'ok');
  assert.equal(run.retries, 1, 'the gate failure used one retry of the same budget');
});

test('gate failures after custom files share the budget of 3 retries', LONG, async () => {
  const x = await seededRun({
    target: 'inventory',
    responses: [
      { json: cliJson({ structured: inventorySpec(), session: 's1' }) },
      ...[2, 3, 4, 5, 6].map((i) => ({ json: cliJson({ structured: filesOut([{ path: STUB, content: `// v${i}\n` }]), session: `s${i}` }) })),
    ],
    steps: [{ exit: 0, stubs: [STUB] }, { exit: 3, stderr: 'GATE FAILED (tests): 1 failed' }],
  });
  exitedOk(x);
  assert.equal(x.claude.calls().length, 5, 'a spec call, a custom-file call and 3 retries');
  const run = x.runJson();
  assert.equal(run.retries, 3);
  assert.notEqual(run.status, 'ok');
});

// - [ ] `run.json` records `status`, `retries`, `seconds`, `costUsd`, `tokens` and `turns` summed over every call,
//       `subtype` and `isError` of the last call, the spec file and the custom files (and whether the model
//       wrote each or the stub was left). A call whose subtype is `error_max_budget_usd` ends the run with
//       status `budget`.
test('run.json sums cost, tokens and turns over every call and keeps subtype and isError of the last', LONG, async () => {
  const u = (i) => ({ input_tokens: 100 * i, output_tokens: 10 * i, cache_read_input_tokens: i, cache_creation_input_tokens: 2 * i });
  const x = await seededRun({
    responses: [
      { json: cliJson({ structured: { resources: [] }, session: 's1', cost: 0.1, turns: 1, usage: u(1) }) },
      { json: cliJson({ structured: todoSpec(), session: 's2', cost: 0.25, turns: 2, usage: u(2), subtype: 'success' }) },
    ],
    steps: [{ exit: 2, stdout: '- resources: must have at least 1 item' }, { exit: 0 }],
  });
  exitedOk(x);
  const run = x.runJson();
  assert.equal(run.arm, 'seeded');
  assert.equal(run.target, 'todo');
  assert.equal(run.model, 'haiku');
  assert.equal(run.modelId, MODELS.haiku);
  assert.equal(run.status, 'ok');
  assert.equal(run.retries, 1);
  assert.ok(typeof run.seconds === 'number' && run.seconds >= 0);
  assert.ok(Math.abs(run.costUsd - 0.35) < 1e-9, `costUsd should be 0.35; got ${run.costUsd}`);
  assert.equal(run.costEstimated, false);
  assert.deepEqual(run.tokens, { input: 300, output: 30, cacheRead: 3, cacheCreation: 6 });
  assert.equal(run.turns, 3);
  assert.equal(run.subtype, 'success');
  assert.equal(run.isError, false);
  assert.deepEqual(run.custom, [], 'no custom files were declared');
  for (const c of x.claude.calls()) {
    assert.equal(argAfter(c.argv, '--model'), MODELS.haiku);
    assert.equal(argAfter(c.argv, '--output-format'), 'json');
    assert.equal(Number(argAfter(c.argv, '--max-budget-usd')), SEEDED_CALL_CAP.haiku, 'the seeded haiku per-call cap is $0.25');
  }
});

test('run.json says whether the model wrote each custom file or the stub was left', LONG, async () => {
  const x = await seededRun({
    target: 'inventory',
    responses: [{ json: cliJson({ structured: inventorySpec(), session: 's1' }) }, { json: cliJson({ structured: filesOut([]), session: 's2' }) }],
    steps: [{ exit: 0, stubs: [STUB] }, { exit: 0 }],
  });
  exitedOk(x);
  assert.deepEqual(x.runJson().custom, [{ path: STUB, written: false }], 'the stub was left as generated');
  assert.equal(readFileSync(join(x.app, STUB), 'utf8'), x.build.stubText(STUB));
});

test('a call whose subtype is error_max_budget_usd ends the run with status budget', LONG, async () => {
  const x = await seededRun({
    model: 'opus',
    responses: [{ json: cliJson({ subtype: 'error_max_budget_usd', isError: true, cost: 1.04, session: 's1' }), exit: 1 }],
    steps: [{ exit: 0 }],
  });
  exitedOk(x);
  const run = x.runJson();
  assert.equal(run.status, 'budget');
  assert.equal(run.subtype, 'error_max_budget_usd');
  assert.equal(run.isError, true);
  assert.equal(run.costUsd, 1.04);
  assert.equal(x.claude.calls().length, 1, 'no further call');
  assert.equal(Number(argAfter(x.claude.calls()[0].argv, '--max-budget-usd')), SEEDED_CALL_CAP.opus, 'the seeded opus per-call cap is $1');
});

// - [ ] `targets/<t>/custom/` is never copied into a seeded app: the model writes its own.
test('targets/<t>/custom/ is never copied into a seeded app', LONG, async () => {
  const theirs = readFileSync(join(REPO, 'targets', 'inventory', 'custom', STUB), 'utf8');
  const x = await seededRun({
    target: 'inventory',
    responses: [{ json: cliJson({ structured: inventorySpec(), session: 's1' }) }, { json: cliJson({ structured: filesOut([{ path: STUB, content: '// mine\n' }]), session: 's2' }) }],
    steps: [{ exit: 0, stubs: [STUB] }, { exit: 0 }],
  });
  exitedOk(x);
  const builds = x.build.calls();
  assert.ok(builds.length >= 1);
  assert.deepEqual(builds[0].custom, {}, 'the app holds no custom file before the first generation');
  assert.notEqual(readFileSync(join(x.app, STUB), 'utf8'), theirs);
  assert.equal(readFileSync(join(x.app, STUB), 'utf8'), '// mine\n');
});
