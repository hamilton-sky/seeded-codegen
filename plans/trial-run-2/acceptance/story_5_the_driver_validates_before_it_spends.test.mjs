// Story 5: The driver validates before it spends.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import {
  DRIVER, MIN, REPO, REPORT, RULE_WORKFLOWS, cpSync, esc, exclusive, existsSync, fakeClaude, join, lines,
  misspelledTodoWorkflow, mkdirSync, mutableCopy, node, out, phase4Env, readFileSync, readJson, readdirSync, sleep, tail,
  tempDir, wiredTargets, workflowFiles, writeFileSync,
} from './helpers.mjs';

/** A process that lives until the test kills it: a pid that is not the driver's. */
function otherPid() {
  const p = spawn('sleep', ['600'], { stdio: 'ignore', detached: true });
  return { pid: p.pid, kill: () => { try { process.kill(p.pid, 'SIGKILL'); } catch {} } };
}
const driverIn = (repo) => join(repo, 'trial', 'phase4', 'driver.mjs');
const workflowCount = (repo = REPO) => wiredTargets(repo).reduce((n, t) => n + workflowFiles(t, repo).length, 0);
/** A copy of this checkout with targets/todo/workflows/todo_bad.json, a workflow with a misspelled param. */
function copyWithBadWorkflow() {
  const copy = mutableCopy();
  cpSync(misspelledTodoWorkflow('todo_bad'), join(copy, 'targets', 'todo', 'workflows', 'todo_bad.json'));
  return copy;
}

// - [ ] `node trial/phase4/driver.mjs --validate` renders each wired target's reference site, validates that target's
//       workflows through `trial/stepper.mjs validate`, and prints per target `<t>: <V> valid, <I> invalid`. Under it
//       go the problems, and last `validate: <N> workflows valid, <I> invalid`. Exit 0 when all are valid, 1 when any
//       is invalid, 2 when the stepper cannot be run. It spends nothing and takes no lock.
describe('driver.mjs --validate', () => {
  test('prints a line per target and the totals; exit 0; no lock, no spend', { timeout: 20 * MIN }, async () => {
    const claude = fakeClaude();
    const p = phase4Env(claude);
    const other = otherPid();
    try {
      writeFileSync(join(p.runs, 'driver.lock'), `${other.pid}\n`);
      const r = await node(DRIVER, ['--validate'], { env: p.env, timeoutMs: 15 * MIN });
      assert.equal(r.status, 0, `--validate should exit 0 when every workflow is valid (and not mind another driver's lock):\n${tail(r)}`);
      const ls = lines(r.stdout);
      for (const t of wiredTargets()) {
        assert.ok(ls.includes(`${t}: ${workflowFiles(t).length} valid, 0 invalid`), `expected "${t}: ${workflowFiles(t).length} valid, 0 invalid" in:\n${r.stdout}`);
      }
      assert.equal(lines(r.stdout.trim()).at(-1), `validate: ${workflowCount()} workflows valid, 0 invalid`);
      assert.equal(readFileSync(join(p.runs, 'driver.lock'), 'utf8'), `${other.pid}\n`, 'the lock should be left as it was');
      assert.equal(p.ledger(), '', 'nothing should be spent');
      assert.equal(claude.calls().length, 0, 'no model call');
      assert.ok(!existsSync(p.results), 'no result should be written');
    } finally {
      other.kill();
    }
  });

  test('exit 1, the problems under their target, when a workflow is invalid', { timeout: 20 * MIN }, async () => {
    const copy = copyWithBadWorkflow();
    const claude = fakeClaude();
    const p = phase4Env(claude);
    const r = await node(driverIn(copy), ['--validate'], { env: p.env, cwd: copy, timeoutMs: 15 * MIN });
    assert.equal(r.status, 1, tail(r));
    const ls = lines(r.stdout);
    const at = ls.indexOf('todo: 1 valid, 1 invalid');
    assert.ok(at >= 0, `expected "todo: 1 valid, 1 invalid" in:\n${r.stdout}`);
    const under = [];
    for (const l of ls.slice(at + 1)) { if (!/^\s/.test(l)) break; under.push(l); }
    assert.ok(under.some((l) => /todo_bad/.test(l)) && under.some((l) => /store_ide_as/.test(l) && /unknown_param/.test(l)),
      `the problem should be listed under todo's line:\n${r.stdout}`);
    assert.equal(lines(r.stdout.trim()).at(-1), `validate: ${workflowCount(copy) - 1} workflows valid, 1 invalid`);
    assert.equal(p.ledger(), '');
  });

  test('exit 2 when the stepper cannot be run', { timeout: 10 * MIN }, async () => {
    const claude = fakeClaude();
    const p = phase4Env(claude, { STEPPER_PYTHON: '/nonexistent/python' });
    const r = await node(DRIVER, ['--validate'], { env: p.env, timeoutMs: 5 * MIN });
    assert.equal(r.status, 2, tail(r));
    assert.match(out(r), /\/nonexistent\/python|stepper/i, `the message should say the stepper could not be run:\n${tail(r)}`);
    assert.ok(!/^validate: /m.test(r.stdout), 'no totals when nothing could be validated');
  });
});

// - [ ] A driver run without `--status` or `--rejudge` does the same before its first arm run. If any workflow is
//       invalid, or the stepper cannot be run, it exits 2 and starts no cell.
describe('a driver run validates before its first arm run', () => {
  test('an invalid workflow: exit 2, no cell started, nothing spent', { timeout: 20 * MIN }, async () => {
    const copy = copyWithBadWorkflow();
    const claude = fakeClaude();
    const p = phase4Env(claude);
    const r = await node(driverIn(copy), ['--only', 'seeded-haiku-todo'], { env: p.env, cwd: copy, timeoutMs: 15 * MIN });
    assert.equal(r.status, 2, tail(r));
    assert.match(out(r), /todo_bad/, 'the problems should be listed');
    assert.equal(claude.calls().length, 0, 'no arm should run');
    assert.equal(p.ledger(), '', 'no ledger line');
    assert.ok(!existsSync(join(p.runs, 'seeded')), 'no cell should start');
    assert.ok(!existsSync(join(p.results, 'runs', 'seeded-haiku-todo.json')), 'no result should be written');
  });

  test('a stepper that cannot be run: exit 2, no cell started', { timeout: 20 * MIN }, async () => {
    const claude = fakeClaude();
    const p = phase4Env(claude, { STEPPER_PYTHON: '/nonexistent/python' });
    const r = await node(DRIVER, ['--only', 'seeded-haiku-todo'], { env: p.env, timeoutMs: 15 * MIN });
    assert.equal(r.status, 2, tail(r));
    assert.equal(claude.calls().length, 0, 'no arm should run');
    assert.equal(p.ledger(), '', 'no ledger line');
    assert.ok(!existsSync(join(p.results, 'runs', 'seeded-haiku-todo.json')), 'no result should be written');
  });
});

// - [ ] Before each arm run, the driver checks that `driver.lock` still holds its own pid. If it does not, it starts no
//       further arm runs, waits for its running children, prints `driver.lock now holds pid <p>; stopped starting
//       cells` on stderr, and exits 1.
test('a driver whose lock was taken over starts no further arm runs and exits 1', { timeout: 30 * MIN }, async () => {
  const gate = join(tempDir('tr2-gate-'), 'go');
  const claude = fakeClaude([{ waitFor: gate, exit: 1 }]);
  const p = phase4Env(claude);
  const other = otherPid();
  try {
    const running = node(DRIVER, ['--jobs', '1', '--only', 'seeded-haiku-todo', 'seeded-haiku-books'], { env: p.env, timeoutMs: 20 * MIN });
    const deadline = Date.now() + 15 * MIN;
    while (claude.calls().length === 0 && Date.now() < deadline) await sleep(200);
    assert.equal(claude.calls().length, 1, 'the first cell\'s arm run should start');
    writeFileSync(join(p.runs, 'driver.lock'), `${other.pid}\n`);
    writeFileSync(gate, 'go');
    const r = await running;
    assert.equal(r.status, 1, tail(r));
    assert.ok(r.stderr.includes(`driver.lock now holds pid ${other.pid}; stopped starting cells`), `stderr should say so:\n${r.stderr}`);
    assert.equal(claude.calls().length, 1, 'no further arm run should start');
    assert.ok(!existsSync(join(p.runs, 'seeded', 'books')), 'the books cell should not start');
    assert.ok(existsSync(join(p.runs, 'seeded', 'todo', 'haiku', 'run.json')), 'the running arm run should be waited for');
  } finally {
    other.kill();
  }
});

// - [ ] A marker with `pid: null` gives an `arm_failed` reason. The reason says the runner may never have started and
//       that deleting the cell's result file lets it run again.
test('a marker with pid null gives an arm_failed reason that says how to run the cell again', { timeout: 20 * MIN }, async () => {
  const claude = fakeClaude();
  const p = phase4Env(claude);
  mkdirSync(join(p.runs, 'running'), { recursive: true });
  writeFileSync(join(p.runs, 'running', 'seeded-haiku-todo.json'),
    JSON.stringify({ cell: 'seeded-haiku-todo', startedAt: new Date(Date.now() - 3600_000).toISOString(), pid: null, pids: [] }));
  const r = await node(DRIVER, ['--only', 'seeded-haiku-todo'], { env: p.env, timeoutMs: 15 * MIN });
  const res = p.result('seeded-haiku-todo');
  assert.ok(res, `the cell should get a result:\n${tail(r)}`);
  assert.equal(res.status, 'arm_failed');
  assert.match(res.reason, /never (have )?started|may not have started|might never have started/i, `the reason should say the runner may never have started: ${res.reason}`);
  assert.ok(res.reason.includes(join(p.results, 'runs', 'seeded-haiku-todo.json')) || res.reason.includes('runs/seeded-haiku-todo.json'),
    `the reason should name the result file: ${res.reason}`);
  assert.match(res.reason, /delet/i, `the reason should say deleting it lets the cell run again: ${res.reason}`);
});

// - [ ] An `error` on a child's log stream (for example `<PHASE4_RUNS>/logs/<cell>.arm.log` is a folder) does not crash
//       the driver. The child is stopped and the run counts as failed with the reason
//       `could not write its log <file>: <message>`:
//       - an arm run that left no run.json gives the cell an `arm_failed` result (`infra: true`, counted at its cell
//         cap) whose `reason` contains that text;
//       - a judge run gives the cell a result with `infra: true` whose `crash` contains it.
//
//       The driver goes on with the next cell.
describe('a child\'s log that cannot be written', () => {
  test('an arm run: arm_failed with the reason, and the driver goes on with the next cell', { timeout: 30 * MIN }, async () => {
    const claude = fakeClaude([{ hangIf: '/todo/', exit: 1 }]);
    const p = phase4Env(claude);
    const log = join(p.runs, 'logs', 'seeded-haiku-todo.arm.log');
    mkdirSync(log, { recursive: true });
    const r = await node(DRIVER, ['--jobs', '1', '--only', 'seeded-haiku-todo', 'seeded-haiku-books'], { env: p.env, timeoutMs: 20 * MIN });
    const todo = p.result('seeded-haiku-todo');
    assert.ok(todo, `seeded-haiku-todo should get a result:\n${tail(r)}`);
    assert.equal(todo.status, 'arm_failed');
    assert.equal(todo.infra, true);
    assert.ok(todo.reason.includes(`could not write its log ${log}: `), `the reason should say so: ${todo.reason}`);
    assert.match(p.ledger(), /seeded-haiku-todo/, 'the failed arm run is counted at its cell cap');
    assert.ok(p.result('seeded-haiku-books'), 'the driver should go on with the next cell');
  });

  test('a judge run: a result with infra true whose crash says so', { timeout: 30 * MIN }, async () => {
    const claude = fakeClaude();
    const p = phase4Env(claude);
    const cellDir = join(p.runs, 'seeded', 'todo', 'haiku');
    const app = join(cellDir, 'app');
    mkdirSync(app, { recursive: true });
    writeFileSync(join(cellDir, 'run.json'), JSON.stringify({
      arm: 'seeded', target: 'todo', model: 'haiku', modelId: 'claude-haiku-5-5', status: 'ok', reason: '', seconds: 42, calls: 1,
      costUsd: 0.01, costEstimated: false, tokens: { input: 100, output: 20, cacheRead: 0, cacheCreation: 0 }, turns: 1,
      startedAt: new Date(Date.now() - 3600_000).toISOString(), subtype: 'success', isError: false, retries: 0, app, spec: null, custom: [],
    }, null, 2));
    const log = join(p.runs, 'logs', 'seeded-haiku-todo.judge.log');
    mkdirSync(log, { recursive: true });
    const r = await exclusive(() => node(DRIVER, ['--only', 'seeded-haiku-todo'], { env: p.env, timeoutMs: 20 * MIN }));
    const res = p.result('seeded-haiku-todo');
    assert.ok(res, `the cell should get a result:\n${tail(r)}`);
    assert.equal(res.infra, true);
    assert.ok(typeof res.crash === 'string' && res.crash.includes(`could not write its log ${log}: `), `crash should say so: ${res.crash}`);
  });
});

// - [ ] `outOfCoverage()` covers each rule target in `RULE_WORKFLOWS` (Interfaces), not just inventory. When the rule
//       workflow failed, its result carries `stoppedAt: { step, of, description }`, parsed from the verdict.
// - [ ] The handling label takes the failing step into account. A seeded cell that declared hooks or actions and wrote
//       custom files, and whose rule workflow failed at a known step, is labelled `declared, failed at step <i> of
//       <n>`, not `declared, not working`. ... `declared, not working` is left for a rule workflow that gave no failing
//       step. The report's out-of-coverage table shows the label, and the failing step's description in a `Failing
//       step` column.
describe('outOfCoverage() and RULE_WORKFLOWS', () => {
  const driver = () => import(DRIVER);
  const asObject = (v) => (v instanceof Map ? Object.fromEntries(v) : v);
  const verdict = (i, n, description) => `1 failed of ${n} steps; first: step ${i} of ${n} "${description}" http_assert_status failed (http_assert_status FAILED: answered 201, expected 409); log out/stepper-run/01-x.log`;
  const seeded = (target, workflow, reason, passed = false) => ({
    target, arm: 'seeded', status: 'ok',
    run: { app: '/tmp/app', custom: [{ path: `src/server/${target}.custom.ts`, written: true }] },
    spec: { resources: [{ name: 'Thing', path: 'things', fields: [], hooks: ['beforeCreate'], actions: [{ name: 'act' }] }] },
    workflows: { results: [{ workflow, passed, reason: passed ? '' : reason }] },
  });

  test('RULE_WORKFLOWS is exported with the four rule targets', async () => {
    const { RULE_WORKFLOWS: got } = await driver();
    assert.deepEqual(asObject(got), RULE_WORKFLOWS);
  });

  test('covers every rule target, not just inventory', async () => {
    const { outOfCoverage } = await driver();
    for (const [t, wf] of Object.entries(RULE_WORKFLOWS)) {
      const plain = outOfCoverage({ target: t, arm: 'plain', status: 'ok', run: { app: '/tmp/app' }, spec: null, workflows: { results: [{ workflow: wf, passed: true, reason: '' }] } });
      assert.ok(plain, `outOfCoverage should give a value for ${t}`);
      assert.equal(plain.handling, 'plain');
      const done = outOfCoverage(seeded(t, wf, '', true));
      assert.ok(done, `outOfCoverage should give a value for ${t}`);
      assert.equal(done.handling, 'implemented', `${t}: a passing ${wf} is implemented`);
      assert.equal(done.ruleWorkflowPassed, true);
      assert.equal(done.stoppedAt, null);
    }
    assert.equal(outOfCoverage({ target: 'todo', arm: 'plain', status: 'ok', run: { app: '/tmp/app' }, spec: null, workflows: null }), null);
  });

  test('a failed rule workflow carries stoppedAt and is labelled declared, failed at step <i> of <n>', async () => {
    const { outOfCoverage } = await driver();
    for (const [t, wf] of Object.entries(RULE_WORKFLOWS)) {
      const o = outOfCoverage(seeded(t, wf, verdict(11, 15, 'API: the second booking is refused')));
      assert.ok(o, `outOfCoverage should give a value for ${t}`);
      assert.deepEqual(o.stoppedAt, { step: 11, of: 15, description: 'API: the second booking is refused' }, t);
      assert.equal(o.handling, 'declared, failed at step 11 of 15', t);
      assert.equal(o.ruleWorkflowPassed, false, t);
      assert.equal(o.customWritten, true, t);
      assert.ok(!('archiveWorkflowPassed' in o), 'archiveWorkflowPassed is renamed ruleWorkflowPassed');
    }
  });

  test('a rule workflow that gave no failing step stays declared, not working', async () => {
    const { outOfCoverage } = await driver();
    const o = outOfCoverage(seeded('booking', 'booking_overlaps', 'trial/stepper.mjs printed no verdict for it; see logs/stepper.log'));
    assert.ok(o, 'outOfCoverage should give a value for booking');
    assert.equal(o.handling, 'declared, not working');
    assert.equal(o.stoppedAt, null);
  });
});

// - [ ] `report.mjs --compare <run-1 all-runs.json>`:
//       - writes the run-2 report shape (Interfaces);
//       - adds a generated comparison table for the five old targets;
//       - with `--check`, requires prose under the run-2 headings.
//
//       Without `--compare`, `report.mjs` behaves as before.
describe('report.mjs --compare', () => {
  const RUN1 = join(REPO, 'trial', 'results-phase4', 'all-runs.json');
  const TITLE = '# Phase 4 trial report, run 2: the house stack, a plain agent against the seeded generator';
  const HEADINGS = ['## Verdict', '## Fixes since run 1', '## Results', '## Compared with run 1', '## Complex targets',
    '## Out-of-coverage handling', '## Cleanup needed', '## What the numbers leave out', '## Reproduce'];
  const BEGIN = '<!-- phase4:tables:begin -->';
  const END = '<!-- phase4:tables:end -->';

  /** Run 1's results as PHASE4_RESULTS, seeded-opus-inventory's rule workflow failing at step 11 of 15. */
  function results() {
    const dir = join(tempDir('tr2-results-'), 'results');
    cpSync(join(REPO, 'trial', 'results-phase4'), dir, { recursive: true });
    const all = readJson(join(dir, 'all-runs.json'));
    const r = all.find((x) => x.cell === 'seeded-opus-inventory');
    r.outOfCoverage = {
      handling: 'declared, failed at step 11 of 15', declared: { hooks: ['beforeUpdate'], actions: ['archive'] }, archivedField: true,
      customWritten: true, ruleWorkflowPassed: false, stoppedAt: { step: 11, of: 15, description: 'API: is a conflict' },
    };
    writeFileSync(join(dir, 'all-runs.json'), JSON.stringify(all, null, 2) + '\n');
    writeFileSync(join(dir, 'runs', 'seeded-opus-inventory.json'), JSON.stringify(r, null, 2) + '\n');
    return dir;
  }
  async function write() {
    const res = results();
    const report = join(tempDir('tr2-report-'), 'REPORT.md');
    const r = await node(REPORT, ['--write', '--report', report, '--compare', RUN1], { env: { PHASE4_RESULTS: res }, timeoutMs: 5 * MIN });
    assert.ok(existsSync(report), `report.mjs --write --compare should write the report:\n${tail(r)}`);
    return { res, report, text: readFileSync(report, 'utf8') };
  }
  const block = (text) => text.slice(text.indexOf(BEGIN), text.indexOf(END));
  /** The report with prose under every heading but Results, Reproduce and those in `skip`. */
  const withProse = (text, skip = []) => lines(text).flatMap((l) => {
    const h = l.trim();
    if (!HEADINGS.includes(h) || h === '## Results' || h === '## Reproduce' || skip.includes(h)) return [l];
    const prose = h === '## Cleanup needed' ? 'The cleanup is estimated by reading the diffs.' : `Prose written for ${h.slice(3)}.`;
    return [l, '', prose, ''];
  }).join('\n');

  test('writes the run-2 title and headings, in order', { timeout: 10 * MIN }, async () => {
    const { text } = await write();
    assert.equal(lines(text)[0], TITLE);
    const outside = text.replace(block(text), '');
    assert.deepEqual(lines(outside).filter((l) => /^## /.test(l)).map((l) => l.trim()), HEADINGS);
  });

  test('adds a comparison table for the five old targets', { timeout: 10 * MIN }, async () => {
    const b = block((await write()).text);
    assert.ok(b.includes('### Compared with run 1'), 'the generated block should hold a "### Compared with run 1" table');
    const table = b.slice(b.indexOf('### Compared with run 1'));
    for (const t of ['todo', 'books', 'contacts', 'inventory', 'blog']) assert.match(table, new RegExp(`\\b${t}\\b`), `the comparison should cover ${t}`);
  });

  test('the out-of-coverage table shows the label and the failing step', { timeout: 10 * MIN }, async () => {
    const b = block((await write()).text);
    const header = lines(b).find((l) => l.startsWith('|') && /Failing step/.test(l));
    assert.ok(header, 'the out-of-coverage table should have a Failing step column');
    const row = lines(b).find((l) => l.startsWith('|') && l.includes('declared, failed at step 11 of 15'));
    assert.ok(row, 'a row should show the label declared, failed at step 11 of 15');
    assert.ok(row.includes('API: is a conflict'), 'the row should show the failing step\'s description');
  });

  test('--check requires prose under the run-2 headings', { timeout: 10 * MIN }, async () => {
    const { res, report, text } = await write();
    for (const missing of ['## Fixes since run 1', '## Compared with run 1', '## Complex targets']) {
      writeFileSync(report, withProse(text, [missing]));
      const r = await node(REPORT, ['--check', '--report', report, '--compare', RUN1], { env: { PHASE4_RESULTS: res }, timeoutMs: 5 * MIN });
      assert.notEqual(r.status, 0, `--check should fail with no prose under ${missing}`);
      assert.match(out(r), new RegExp(esc(missing.slice(3))), `--check should name ${missing}:\n${tail(r)}`);
    }
  });
});

// - [ ] The driver counts 4 cells per wired target ... `phase4: 0 of <4 × W> cells have a result` (20 with the five old
//       targets, 32 once all eight are wired).
// Not tested here: the driver at the starting commit already counts 4 cells per wired target, so a test cannot tell
// built from not built. goal_and_the_bar.test.mjs holds the 32.
