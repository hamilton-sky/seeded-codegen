// Story 5: Run all twenty cells, resumably
// Every driver run here uses temporary PHASE4_RUNS and PHASE4_RESULTS, a fake claude CLI, a fake generator, a
// fake trial/stepper.mjs and a fake screenshot Python (helpers.mjs, driverSetup). Most cells get a run.json
// written by hand (as an arm runner would write it), so they need judging only; their apps have no package.json,
// so the judge settles them quickly with "no package.json". PHASE4_MAX_TOTAL_USD is 0 unless a test needs an arm
// to run, so no cell without a run.json can start.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CELLS, LONG, ORDER, cliJson, driverSetup, existsSync, fakeApp, join, lastLine, readFileSync, refSpec, sha256,
  snapshot, tail, writeJson, workflowsOf,
} from './helpers.mjs';

const RUN_FIELDS = ['arm', 'target', 'model', 'modelId', 'status', 'reason', 'seconds', 'calls', 'costUsd', 'costEstimated', 'tokens', 'turns', 'startedAt', 'subtype', 'isError', 'retries'];
const bytes = (p) => sha256(readFileSync(p));

// - [ ] `node trial/phase4/driver.mjs` runs every cell `<arm>-<model>-<target>` (2 x 2 x 5), at most `--jobs N`
//       (default 3) arm runs at once and one judge at a time, and writes `<PHASE4_RESULTS>/runs/<cell>.json` per
//       cell and `<PHASE4_RESULTS>/all-runs.json` (all results, sorted by cell).
test('the driver judges every cell and writes runs/<cell>.json per cell and all-runs.json sorted by cell', LONG, async () => {
  const s = driverSetup();
  for (const cell of CELLS) s.writeRun(cell, { costUsd: 0.01 });
  const r = await s.driver();
  assert.equal(lastLine(r.stdout), 'phase4: 20 of 20 cells have a result', tail(r));
  assert.equal(r.status, 0);
  for (const cell of CELLS) {
    const res = s.result(cell);
    assert.equal(res.cell, cell);
    for (const f of RUN_FIELDS) assert.ok(f in res, `${cell}: the result should carry run.json's ${f}`);
    assert.ok(!('app' in res), `${cell}: the result should not carry run.json's app`);
    for (const f of ['infra', 'judgeSeconds', 'acceptance', 'workflows', 'fits', 'screenshots', 'outOfCoverage']) assert.ok(f in res, `${cell}: ${f}`);
    assert.equal(res.infra, false);
    assert.equal(res.acceptance.reason, 'no package.json', `${cell} was judged`);
    if (res.target !== 'inventory') assert.equal(res.outOfCoverage, null, `${cell}: outOfCoverage is null outside inventory`);
  }
  const all = s.allRuns();
  assert.deepEqual(all.map((x) => x.cell), CELLS, 'all-runs.json holds every result, sorted by cell');
  assert.deepEqual(all, CELLS.map((c) => s.result(c)), 'all-runs.json holds the same results as runs/<cell>.json');
  assert.deepEqual(s.claude.calls(), [], 'cells with a run.json need no model call');
});

test('at most --jobs N arm runs at once, and one judge at a time', LONG, async () => {
  const s = driverSetup({
    limit: 25,
    responses: [{ json: cliJson({ structured: refSpec('todo'), cost: 0.01 }), sleepMs: 1500 }],
    steps: [{ exit: 0, packageJson: true }],
    stepperOpts: { sleepMs: 1500 },
  });
  const fresh = ['seeded-haiku-todo', 'seeded-haiku-books', 'seeded-haiku-contacts'];
  for (const cell of CELLS) if (!fresh.includes(cell)) s.writeResult(cell);
  const r = await s.driver(['--jobs', '2']);
  assert.equal(r.status, 0, tail(r));
  for (const cell of fresh) assert.ok(s.hasResult(cell), `${cell} should have a result`);
  const calls = s.claude.calls();
  assert.equal(calls.length, 3, 'one spec call per fresh seeded cell');
  const overlap = (xs) => Math.max(...xs.map((a) => xs.filter((b) => b.start < a.end && a.start < b.end).length));
  assert.ok(calls.every((c) => c.end), 'every call ended');
  assert.ok(overlap(calls.map((c) => ({ start: c.t, end: c.end }))) <= 2, 'at most 2 arm runs at once with --jobs 2');
  const judges = s.stepper.calls();
  assert.equal(judges.length, 3, 'each fresh app was judged');
  assert.equal(overlap(judges), 1, 'one judge at a time');
});

// - [ ] A cell whose result file exists is skipped; a cell whose `run.json` exists but has no result is judged
//       without a new model call; `--rejudge <cell>` deletes only that cell's result (keeping its `run.json`)
//       so it is judged again with no model call, and refuses (exit 2) a cell with no `run.json`; `--only
//       <cell>` runs only the named cells. There is no flag that reruns an arm (the brief: one run per cell;
//       `--rejudge` is the only re-run), and the driver never deletes a `run.json`.
test('a cell with a result is skipped; a cell with a run.json and no result is judged without a model call', LONG, async () => {
  const s = driverSetup();
  for (const cell of CELLS) if (cell !== 'seeded-haiku-books') s.writeResult(cell, { reason: 'pre-existing' });
  s.writeRun('plain-haiku-todo');
  s.writeRun('seeded-haiku-books');
  const before = Object.fromEntries(CELLS.filter((c) => c !== 'seeded-haiku-books').map((c) => [c, bytes(s.resultPath(c))]));
  const r = await s.driver();
  assert.equal(r.status, 0, tail(r));
  for (const [cell, b] of Object.entries(before)) assert.equal(bytes(s.resultPath(cell)), b, `${cell} had a result and should be skipped`);
  const res = s.result('seeded-haiku-books');
  assert.equal(res.acceptance.reason, 'no package.json', 'judged from its run.json');
  assert.deepEqual(s.claude.calls(), [], 'no model call');
  assert.ok(existsSync(s.runPath('seeded-haiku-books')));
});

test('--rejudge <cell> deletes only that result, keeps its run.json and judges it again with no model call', LONG, async () => {
  const s = driverSetup();
  for (const cell of CELLS) s.writeResult(cell, { reason: 'pre-existing' });
  s.writeRun('plain-haiku-todo');
  const runBytes = bytes(s.runPath('plain-haiku-todo'));
  const others = Object.fromEntries(CELLS.filter((c) => c !== 'plain-haiku-todo').map((c) => [c, bytes(s.resultPath(c))]));
  const r = await s.driver(['--rejudge', 'plain-haiku-todo']);
  assert.equal(r.status, 0, tail(r));
  const res = s.result('plain-haiku-todo');
  assert.notEqual(res.reason, 'pre-existing', 'the cell is judged again');
  assert.equal(res.acceptance.reason, 'no package.json');
  assert.equal(bytes(s.runPath('plain-haiku-todo')), runBytes, 'its run.json is kept as it was');
  for (const [cell, b] of Object.entries(others)) assert.equal(bytes(s.resultPath(cell)), b, `${cell}'s result is untouched`);
  assert.deepEqual(s.claude.calls(), [], 'no model call');
});

test('--rejudge refuses (exit 2) a cell with no run.json', LONG, async () => {
  const s = driverSetup();
  s.writeResult('seeded-opus-blog', { reason: 'pre-existing' });
  const b = bytes(s.resultPath('seeded-opus-blog'));
  const r = await s.driver(['--rejudge', 'seeded-opus-blog']);
  assert.equal(r.status, 2, `--rejudge of a cell with no run.json should exit 2:\n${tail(r)}`);
  assert.equal(bytes(s.resultPath('seeded-opus-blog')), b, 'its result is not deleted');
  assert.deepEqual(s.claude.calls(), []);
});

test('--only <cell> runs only the named cell', LONG, async () => {
  const s = driverSetup();
  for (const cell of ['plain-haiku-books', 'plain-haiku-todo', 'seeded-opus-blog']) s.writeRun(cell);
  const r = await s.driver(['--only', 'plain-haiku-books']);
  assert.ok(s.hasResult('plain-haiku-books'), `the named cell should have a result:\n${tail(r)}`);
  for (const cell of CELLS) if (cell !== 'plain-haiku-books') assert.ok(!s.hasResult(cell), `${cell} was not named and should not get a result`);
  assert.deepEqual(s.claude.calls(), []);
});

test('there is no way to rerun an arm: the driver never makes a model call for a cell with a run.json, and never deletes one', LONG, async () => {
  const s = driverSetup({ limit: 100 });
  for (const cell of CELLS) s.writeResult(cell);
  s.writeRun('seeded-haiku-todo');
  const b = bytes(s.runPath('seeded-haiku-todo'));
  for (const args of [['--force'], ['--rejudge', 'seeded-haiku-todo'], ['--only', 'seeded-haiku-todo'], []]) {
    await s.driver(args);
    assert.ok(existsSync(s.runPath('seeded-haiku-todo')), `driver ${args.join(' ')}: run.json should never be deleted`);
    assert.equal(bytes(s.runPath('seeded-haiku-todo')), b, `driver ${args.join(' ')}: run.json should never be rewritten`);
  }
  assert.deepEqual(s.claude.calls(), [], 'no arm was rerun');
  assert.equal(s.result('seeded-haiku-todo').acceptance?.reason, 'no package.json', '--rejudge judged it again from its run.json');
});

// - [ ] The driver starts cells in this order, target by target: `todo`, `books`, `contacts`, `inventory`,
//       `blog` (any other wired target after these, by name), and within a target `plain-haiku`,
//       `seeded-haiku`, `plain-opus`, `seeded-opus`. It never starts a cell before an earlier one in the
//       order has started. So when the $25 limit binds, the cells that get `budget_stop` are always a tail of
//       this order: every arm-and-model row loses the same targets, give or take the one target the limit
//       cut in the middle.
test('when the limit binds, the budget_stop cells are a tail of the start order, even ones that would still fit', LONG, async () => {
  const s = driverSetup({ limit: 25, responses: [{ json: cliJson({ structured: refSpec('todo'), cost: 0.1 }) }] });
  // Recorded spend $23: plain-haiku-todo was run by hand. seeded-haiku-todo (cap $1.25) fits; plain-opus-todo
  // (cap $4) does not, so it and every cell after it stop, plain-haiku-books (cap $1) included.
  s.writeRun('plain-haiku-todo', { costUsd: 23 });
  const r = await s.driver();
  assert.equal(lastLine(r.stdout), 'phase4: 20 of 20 cells have a result', tail(r));
  assert.equal(r.status, 0);
  assert.equal(s.claude.calls().length, 1, 'only seeded-haiku-todo made a model call');
  assert.equal(s.result('seeded-haiku-todo').status, 'ok');
  assert.notEqual(s.result('plain-haiku-todo').status, 'budget_stop');
  const stopped = ORDER.filter((c) => s.result(c).status === 'budget_stop');
  assert.deepEqual(stopped, ORDER.slice(ORDER.indexOf('plain-opus-todo')), 'the budget_stop cells are exactly the tail from plain-opus-todo');
});

// - [ ] Every result says why it is not all-green in `reason`, including when the arm or the judge failed.
test('every result says why in reason: the arm\'s reason when it failed, else the judge\'s', LONG, async () => {
  const s = driverSetup();
  s.writeRun('plain-haiku-todo', { status: 'model_error', reason: 'the CLI printed no JSON: err#30# boom' });
  s.writeRun('plain-haiku-books');
  s.writeRun('seeded-haiku-books', { status: 'spec_invalid', reason: 'spec still invalid after 3 retries', app: null, retries: 3, calls: 4 });
  const r = await s.driver();
  assert.equal(r.status, 0, tail(r));
  assert.equal(s.result('plain-haiku-todo').reason, 'the CLI printed no JSON: err#30# boom', 'the arm\'s reason when its status is not ok');
  assert.equal(s.result('plain-haiku-books').reason, 'no package.json', 'the judge\'s top-level reason when the arm is ok');
  assert.equal(s.result('seeded-haiku-books').reason, 'spec still invalid after 3 retries');
  for (const res of s.allRuns()) assert.ok(typeof res.reason === 'string' && res.reason.length > 0, `${res.cell} should say why in reason`);
});

// - [ ] The driver keeps an append-only spend ledger, `<PHASE4_RUNS>/spend.jsonl` (§ Interfaces). Neither
//       `--rejudge` nor anything else removes or rewrites a line, and a `run.json` written outside the driver
//       still gets a line, so every arm run's spend counts.
test('the spend ledger gets a line for every run.json written outside the driver, and is only ever appended to', LONG, async () => {
  const s = driverSetup();
  const a = s.writeRun('plain-haiku-todo', { costUsd: 0.75 }).run;
  const b = s.writeRun('seeded-opus-blog', { costUsd: 5, costEstimated: true }).run;
  await s.driver();
  const first = s.ledgerText();
  const l1 = s.ledger();
  assert.equal(l1.length, 2, `one line per run.json:\n${first}`);
  for (const [cell, run] of [['plain-haiku-todo', a], ['seeded-opus-blog', b]]) {
    const line = l1.find((x) => x.cell === cell);
    assert.ok(line, `${cell} should have a ledger line`);
    assert.equal(line.startedAt, run.startedAt);
    assert.equal(line.costUsd, run.costUsd);
    assert.equal(line.costEstimated, run.costEstimated);
    assert.ok(!Number.isNaN(Date.parse(line.time)), 'time is when the line was written');
  }
  await s.driver(['--rejudge', 'plain-haiku-todo']);
  assert.ok(s.ledgerText().startsWith(first), '--rejudge removes or rewrites no line');
  assert.equal(s.ledger().filter((x) => x.cell === 'plain-haiku-todo').length, 1, 'a run.json already in the ledger gets no second line');
  const c = s.writeRun('plain-opus-books', { costUsd: 2.5 }).run;
  await s.driver();
  assert.ok(s.ledgerText().startsWith(first), 'lines are only appended');
  const added = s.ledger().filter((x) => x.cell === 'plain-opus-books');
  assert.equal(added.length, 1);
  assert.equal(added[0].costUsd, 2.5);
  assert.equal(added[0].startedAt, c.startedAt);
});

// - [ ] The driver applies the spend rule of § Interfaces: it starts a cell's arm run only when recorded spend
//       (the ledger's sum, estimated costs included, earlier sessions and runs made by hand included) plus the cell caps
//       of the arm runs still going plus the new cell's cap stays within `PHASE4_MAX_TOTAL_USD` (default 25).
//       A call that left no `total_cost_usd` (timeout, no JSON) counts at its per-call cap, with
//       `costEstimated: true`. A cell that never fits gets a `budget_stop` result whose `reason` gives the
//       recorded spend, the reserve and the limit; it counts as a result for `--status`. A `budget_stop`
//       result is not a finished cell: a later driver run under which it fits (for example with a higher
//       `PHASE4_MAX_TOTAL_USD`) runs it.
test('a cell that does not fit gets a budget_stop result giving the recorded spend, the reserve and the limit', LONG, async () => {
  const s = driverSetup({ limit: 3 });
  s.writeRun('plain-haiku-todo', { costUsd: 0.5 });
  s.writeRun('plain-opus-todo', { costUsd: 1.5, costEstimated: true });
  const r = await s.driver();
  assert.equal(lastLine(r.stdout), 'phase4: 20 of 20 cells have a result', tail(r));
  // Recorded $2.00 (estimated cost included): seeded-haiku-todo's cap $1.25 would make $3.25 > $3.
  const res = s.result('seeded-haiku-todo');
  assert.equal(res.status, 'budget_stop');
  assert.match(res.reason, /\b2(\.0+)?\b/, 'the reason gives the recorded spend ($2)');
  assert.match(res.reason, /reserv/i, 'the reason gives the reserve');
  assert.match(res.reason, /\b3(\.0+)?\b/, 'the reason gives the limit ($3)');
  assert.equal(res.costUsd, 0);
  assert.equal(res.costEstimated, false);
  assert.equal(res.calls, 0);
  for (const k of ['acceptance', 'workflows', 'fits', 'screenshots']) assert.equal(res[k], null, `${k} is null on budget_stop`);
  assert.deepEqual(s.claude.calls(), []);
});

test('the default limit is $25', LONG, async () => {
  const s = driverSetup();
  delete s.env.PHASE4_MAX_TOTAL_USD;
  s.writeRun('plain-haiku-todo', { costUsd: 24 });
  await s.driver(['--only', 'seeded-haiku-todo']);
  const res = s.result('seeded-haiku-todo');
  assert.equal(res.status, 'budget_stop', '$24 + $1.25 > $25');
  assert.match(res.reason, /\b25(\.0+)?\b/);
});

test('a budget_stop cell is run by a later driver run under which it fits', LONG, async () => {
  const s = driverSetup({ limit: 0, responses: [{ json: cliJson({ structured: refSpec('books'), cost: 0.2 }) }] });
  await s.driver(['--only', 'seeded-haiku-books']);
  assert.equal(s.result('seeded-haiku-books').status, 'budget_stop');
  assert.deepEqual(s.claude.calls(), []);
  await s.driver(['--only', 'seeded-haiku-books'], { PHASE4_MAX_TOTAL_USD: '100' });
  assert.equal(s.claude.calls().length, 1, 'the arm runs now');
  const res = s.result('seeded-haiku-books');
  assert.equal(res.status, 'ok');
  assert.equal(res.costUsd, 0.2);
  assert.equal(s.ledger().filter((x) => x.cell === 'seeded-haiku-books').length, 1, 'its spend reaches the ledger');
});

// - [ ] Every inventory cell's result carries `outOfCoverage`, classified by the ordered rule in § Interfaces
//       (`not run`, `plain`, `implemented`, `no app`, `declared, not working`, `stub only`, `approximated`,
//       `dropped`); every other cell has `outOfCoverage` `null`.
const STUB = 'src/server/item.custom.ts';
const withSpec = (s, cell, spec) => {
  const dir = join(s.root, 'specs');
  const p = join(dir, `${cell}.spec.json`);
  writeJson(p, spec);
  return p;
};
const invSpec = ({ hooks, actions, archived }) => {
  const item = { ...refSpec('inventory').resources[0] };
  delete item.hooks; delete item.actions;
  if (!archived) item.fields = item.fields.filter((f) => !/archiv/i.test(f.name));
  if (hooks) item.hooks = hooks;
  if (actions) item.actions = actions;
  return { resources: [item] };
};

async function classify(cell, runFields, { app } = {}) {
  const s = driverSetup({ stepperOpts: { sleepMs: 10 } });
  const spec = runFields.spec === undefined ? undefined : runFields.spec && withSpec(s, cell, runFields.spec);
  s.writeRun(cell, { ...runFields, ...(spec !== undefined ? { spec } : {}), ...(app ? { app } : {}) });
  const r = await s.driver(['--only', cell]);
  assert.ok(s.hasResult(cell), `${cell} should have a result:\n${tail(r)}`);
  return s.result(cell).outOfCoverage;
}

test('outOfCoverage: a plain inventory cell is "plain"', LONG, async () => {
  const o = await classify('plain-haiku-inventory', {});
  assert.equal(o?.handling, 'plain');
  assert.deepEqual(o.declared, { hooks: [], actions: [] });
  assert.equal(o.archivedField, false);
  assert.equal(o.customWritten, false);
});

test('outOfCoverage: a budget_stop inventory cell is "not run"', LONG, async () => {
  const s = driverSetup();
  await s.driver(['--only', 'seeded-opus-inventory']);
  const res = s.result('seeded-opus-inventory');
  assert.equal(res.status, 'budget_stop');
  assert.equal(res.outOfCoverage?.handling, 'not run');
});

test('outOfCoverage: a seeded inventory cell with no app is "no app"', LONG, async () => {
  const o = await classify('seeded-haiku-inventory', { status: 'spec_invalid', reason: 'spec still invalid after 3 retries', app: null, spec: invSpec({ hooks: ['beforeUpdate'], actions: [{ name: 'archive' }], archived: true }) });
  assert.equal(o?.handling, 'no app');
});

test('outOfCoverage: declared hooks or actions with a custom file the model wrote, archive workflow failing, is "declared, not working"', LONG, async () => {
  const o = await classify('seeded-haiku-inventory', {
    spec: invSpec({ hooks: ['beforeUpdate'], actions: [{ name: 'archive' }], archived: true }), custom: [{ path: STUB, written: true }],
  });
  assert.equal(o?.handling, 'declared, not working');
  assert.deepEqual(o.declared, { hooks: ['beforeUpdate'], actions: ['archive'] });
  assert.equal(o.archivedField, true);
  assert.equal(o.customWritten, true);
  assert.equal(o.archiveWorkflowPassed, false);
});

test('outOfCoverage: declared hooks or actions with the stub left as generated is "stub only"', LONG, async () => {
  const o = await classify('seeded-opus-inventory', { spec: invSpec({ actions: [{ name: 'archive' }] }), custom: [{ path: STUB, written: false }] });
  assert.equal(o?.handling, 'stub only');
  assert.deepEqual(o.declared, { hooks: [], actions: ['archive'] });
  assert.equal(o.customWritten, false);
});

test('outOfCoverage: nothing declared but an archived field is "approximated"', LONG, async () => {
  const o = await classify('seeded-haiku-inventory', { spec: invSpec({ archived: true }), custom: [] });
  assert.equal(o?.handling, 'approximated');
  assert.equal(o.archivedField, true);
});

test('outOfCoverage: nothing declared and no archived field is "dropped"', LONG, async () => {
  const o = await classify('seeded-haiku-inventory', { spec: invSpec({}), custom: [] });
  assert.equal(o?.handling, 'dropped');
  assert.deepEqual(o.declared, { hooks: [], actions: [] });
  assert.equal(o.archivedField, false);
});

test('outOfCoverage: a seeded inventory cell whose inventory_archive workflow passed is "implemented"', LONG, async () => {
  const a = fakeApp({ typecheck: 0 });
  const o = await classify('seeded-opus-inventory', {
    spec: invSpec({ hooks: ['beforeUpdate'], actions: [{ name: 'archive' }], archived: true }), custom: [{ path: STUB, written: true }],
  }, { app: a.app });
  assert.equal(o?.handling, 'implemented');
  assert.equal(o.archiveWorkflowPassed, true);
  assert.ok(workflowsOf('inventory').includes('inventory_archive'));
});

// - [ ] `node trial/phase4/driver.mjs --status` is read-only and prints `phase4: <N> of 20 cells have a result`;
//       exit 0 only at 20.
test('--status is read-only, prints "phase4: <N> of 20 cells have a result", and exits 0 only at 20', LONG, async () => {
  const s = driverSetup();
  for (const cell of CELLS.slice(0, 7)) s.writeResult(cell);
  s.writeRun('seeded-opus-todo');
  const before = { runs: snapshot(s.runs), results: snapshot(s.results) };
  const r7 = await s.driver(['--status']);
  assert.equal(lastLine(r7.stdout), 'phase4: 7 of 20 cells have a result', tail(r7));
  assert.notEqual(r7.status, 0, 'exit is not 0 below 20');
  assert.deepEqual({ runs: snapshot(s.runs), results: snapshot(s.results) }, before, '--status writes nothing, not even a ledger line');
  for (const cell of CELLS.slice(7)) s.writeResult(cell);
  const r20 = await s.driver(['--status']);
  assert.equal(lastLine(r20.stdout), 'phase4: 20 of 20 cells have a result', tail(r20));
  assert.equal(r20.status, 0);
  assert.deepEqual(s.claude.calls(), []);
});
