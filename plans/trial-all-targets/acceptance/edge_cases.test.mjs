// Edge cases (spec.md § Edge cases), one or more tests per row, in the table's order.
// Plain runs need Linux and root (the runner sets up the isolation); every CLI is a fake; the judge and the
// driver get a fake trial/stepper.mjs and a fake screenshot Python. See helpers.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CELLS, LONG, ORDER, PLAIN_CAP, REPO, REPORT, SEEDED_CALL_CAP, STEPPER_REAL, block, cellDir, cliJson, driverSetup,
  existsSync, fakeApp, fakeBuild, fakePlainClaude, fakePython, fakeSeededClaude, fakeStepperMjs, httpsServer, join,
  judgeEnv, lastLine, listFiles, mkdirSync, node, onExit, out, plainEnv, readFileSync, readJson, refSpec, rmSync,
  RUN_SEEDED, runJudge, runPlain, runsRoot, sleep, statSync, tail, tempDir, uniq, waitFor, withProse, writeFileSync,
} from './helpers.mjs';

/** A plain todo/haiku run with a fake CLI and a trusted local probe server unless told otherwise. */
async function plain({ mode = 'ok', json, paths = [], model = 'haiku', extra = {}, tls, ca } = {}) {
  const server = tls ?? await httpsServer();
  const runs = runsRoot();
  const fake = fakePlainClaude({ mode, json, paths });
  for (const p of [join('/root', fake.probeName), join('/tmp', fake.probeName)]) onExit(() => rmSync(p, { force: true }));
  const env = plainEnv({ runs, claude: fake.path, probeUrl: server.url, ca: ca === undefined ? server.ca : ca, extra });
  const r = await runPlain(['todo', model], env);
  const cell = cellDir(runs, 'plain', 'todo', model);
  const seenPath = join(cell, 'app', 'seen.json');
  return { r, runs, cell, app: join(cell, 'app'), seen: existsSync(seenPath) ? JSON.parse(readFileSync(seenPath, 'utf8')) : null, fake };
}
const runJsonOf = (x) => readJson(join(x.cell, 'run.json'), 'run.json');

/** A seeded todo/haiku run with fake CLI answers and generator steps. */
async function seeded({ responses, steps = [{ exit: 0 }], target = 'todo', model = 'haiku', runs = runsRoot() }) {
  const claude = fakeSeededClaude(responses);
  const build = fakeBuild(steps);
  const r = await node(RUN_SEEDED, [target, model], { env: { PHASE4_RUNS: runs, PHASE4_CLAUDE: claude.path, PHASE4_BUILD: build.path } });
  const cell = cellDir(runs, 'seeded', target, model);
  return { r, runs, cell, claude, build, run: () => readJson(join(cell, 'run.json'), 'run.json') };
}

// | `PHASE4_RUNS` is inside the repo | runner exits 2 naming the path, no model call |
test('edge: PHASE4_RUNS inside the repo: both runners exit 2 naming the path, with no model call', LONG, async () => {
  const runs = join(REPO, 'out', uniq('phase4-accept-edge-'));
  onExit(() => rmSync(runs, { recursive: true, force: true }));
  const s = await seeded({ responses: [{ json: cliJson({ structured: refSpec('todo') }) }], runs });
  assert.equal(s.r.status, 2, `run-seeded.mjs should exit 2:\n${tail(s.r)}`);
  assert.ok(out(s.r).includes(runs), 'run-seeded.mjs should name the path');
  assert.deepEqual(s.claude.calls(), [], 'no model call');
  const tls = await httpsServer();
  const fake = fakePlainClaude();
  const p = await runPlain(['todo', 'haiku'], plainEnv({ runs, claude: fake.path, probeUrl: tls.url, ca: tls.ca }));
  assert.equal(p.status, 2, `run-plain.mjs should exit 2:\n${tail(p)}`);
  assert.ok(out(p).includes(runs), 'run-plain.mjs should name the path');
  assert.ok(!existsSync(runs), 'nothing is written under the refused PHASE4_RUNS');
});

// | Mount/pid namespace or capability drop unavailable (not root, no `unshare`, `PHASE4_UNSHARE` pointing at a
//   missing binary), or the pre-run probe fails | plain agent never starts; `run.json` status
//   `isolation_unavailable` with the error; exit 0 |
test('edge: PHASE4_UNSHARE pointing at a missing binary: the agent never starts, isolation_unavailable, exit 0', LONG, async () => {
  const x = await plain({ extra: { PHASE4_UNSHARE: '/nonexistent/unshare' } });
  assert.equal(x.r.status, 0, tail(x.r));
  const run = runJsonOf(x);
  assert.equal(run.status, 'isolation_unavailable');
  assert.ok(run.reason, 'the error is in reason');
  assert.equal(x.seen, null, 'the agent never starts');
});

test('edge: the pre-run probe fails (its TLS request answers 503): the agent never starts, isolation_unavailable, exit 0', LONG, async () => {
  const tls = await httpsServer({ status: 503 });
  const x = await plain({ tls });
  assert.equal(x.r.status, 0, tail(x.r));
  const run = runJsonOf(x);
  assert.equal(run.status, 'isolation_unavailable');
  assert.ok(run.reason);
  assert.equal(x.seen, null, 'the agent never starts');
  assert.ok(tls.hits() >= 1, 'the probe made its request');
});

// | A developer check or a `--smoke` would write a real cell's `run.json` | checks use a scratch `PHASE4_RUNS`;
//   `--probe` and `--smoke` use their own temp folder; ... |
test('edge: --probe works in a temp folder of its own and never writes under PHASE4_RUNS', LONG, async () => {
  const tls = await httpsServer();
  const runs = join(tempDir('p4-edge-'), 'runs-not-created');
  const r = await runPlain(['--probe'], plainEnv({ runs, probeUrl: tls.url, ca: tls.ca }));
  assert.equal(lastLine(r.stdout), 'isolation: ok', tail(r));
  assert.ok(!existsSync(runs), '--probe should not create or write PHASE4_RUNS');
});

// | Agent tries to read the repo, a sibling cell, `~/.claude/projects` or `/tmp` of the host | the path does
//   not exist inside the isolation |
test('edge: the repo, a sibling cell, ~/.claude/projects and the host /tmp do not exist inside the isolation', LONG, async () => {
  const hostTmp = tempDir('p4-edge-hosttmp-');
  writeFileSync(join(hostTmp, 'x'), 'x');
  const runs = runsRoot();
  const sibling = join(runs, 'seeded', 'todo', 'haiku', 'app', 'x');
  mkdirSync(join(runs, 'seeded', 'todo', 'haiku', 'app'), { recursive: true });
  writeFileSync(sibling, 'x');
  const tls = await httpsServer();
  const paths = [REPO, STEPPER_REAL, sibling, '/root/.claude/projects', join(hostTmp, 'x')];
  const fake = fakePlainClaude({ paths });
  const r = await runPlain(['todo', 'haiku'], plainEnv({ runs, claude: fake.path, probeUrl: tls.url, ca: tls.ca }));
  const seenPath = join(cellDir(runs, 'plain', 'todo', 'haiku'), 'app', 'seen.json');
  assert.ok(existsSync(seenPath), `the agent should run:\n${tail(r)}`);
  const seen = JSON.parse(readFileSync(seenPath, 'utf8'));
  for (const p of paths) assert.equal(seen.exists[p], false, `${p} should not exist inside the isolation`);
});

// | Agent tries to read anything of the real `HOME` (`~/.claude/sessions/`, `~/.claude.json`, …) | its `HOME`
//   is a fresh tmpfs holding only the copied `.credentials.json`; the real one is not reachable |
test('edge: nothing of the real HOME is reachable; HOME holds only the copied .credentials.json', LONG, async () => {
  const x = await plain({ paths: ['/root/.claude/sessions', '/root/.claude.json', '/root/.claude/settings.json', '/root/.ccr'] });
  assert.ok(x.seen, tail(x.r));
  for (const [p, v] of Object.entries(x.seen.exists)) assert.equal(v, false, `${p} should not be reachable`);
  assert.deepEqual(x.seen.homeFiles, ['.claude/.credentials.json']);
});

// | A CA file the proxy needs lies in the hidden `HOME` (this host: `/root/.ccr/ca-bundle.crt`), or the proxy
//   refuses | the wrapper copies each CA file named by `NODE_EXTRA_CA_CERTS`, `SSL_CERT_FILE`, `CURL_CA_BUNDLE`
//   to the same path, read-only; the probe's TLS request fails closed as `isolation_unavailable` before the
//   agent starts |
test('edge: CA files named by NODE_EXTRA_CA_CERTS, SSL_CERT_FILE and CURL_CA_BUNDLE under hidden paths are copied to the same path, read-only', LONG, async () => {
  const tls = await httpsServer();
  const other = join(tempDir('p4-edge-ca-'), 'other-ca.pem');
  writeFileSync(other, readFileSync(tls.ca));
  const runs = runsRoot();
  const fake = fakePlainClaude({ caPath: other });
  const env = plainEnv({ runs, claude: fake.path, probeUrl: tls.url, ca: tls.ca, extra: { SSL_CERT_FILE: other, CURL_CA_BUNDLE: other } });
  const r = await runPlain(['todo', 'haiku'], env);
  const seenPath = join(cellDir(runs, 'plain', 'todo', 'haiku'), 'app', 'seen.json');
  assert.ok(existsSync(seenPath), `the agent should run:\n${tail(r)}`);
  const seen = JSON.parse(readFileSync(seenPath, 'utf8'));
  assert.equal(seen.ca?.exists, true, 'the CA file named by SSL_CERT_FILE and CURL_CA_BUNDLE should be there');
  assert.equal(seen.ca.writable, false, 'read-only');
  assert.equal(seen.env.SSL_CERT_FILE, other);
  assert.equal(seen.env.CURL_CA_BUNDLE, other);
  assert.ok(seen.mounts.some((m) => m.target === '/tmp' && m.type === 'tmpfs'), 'the host /tmp is still hidden');
});

test('edge: a CA file that is missing makes the run isolation_unavailable before the agent starts', LONG, async () => {
  const x = await plain({ ca: join(tempDir('p4-edge-'), 'no-such-ca.pem') });
  assert.equal(x.r.status, 0, tail(x.r));
  assert.equal(runJsonOf(x).status, 'isolation_unavailable');
  assert.equal(x.seen, null);
});

test('edge: the probe\'s TLS request fails closed when the CA is not trusted: isolation_unavailable before the agent starts', LONG, async () => {
  const x = await plain({ ca: null });
  assert.equal(x.r.status, 0, tail(x.r));
  assert.equal(runJsonOf(x).status, 'isolation_unavailable');
  assert.equal(x.seen, null);
  const probe = await runPlain(['--probe'], plainEnv({ runs: runsRoot(), probeUrl: (await httpsServer()).url }));
  assert.equal(probe.status, 1, `--probe exits 1 naming the failure:\n${tail(probe)}`);
  assert.ok(!out(probe).includes('isolation: ok'));
});

// | A plain app ships without building its UI | the judge runs `npm run build` first for both arms; only a
//   failing build counts against it (`fits.build`) |
test('edge: the judge runs npm run build before starting the app, for both arms', LONG, async () => {
  for (const arm of ['plain', 'seeded']) {
    const a = fakeApp({ typecheck: 0 });
    const outDir = join(tempDir('p4-edge-judge-'), 'out');
    const r = await runJudge({ arm, target: 'todo', app: a.app, outDir }, judgeEnv({ stepper: fakeStepperMjs(), python: fakePython() }));
    assert.equal(r.status, 0, tail(r));
    const evs = a.readEvents();
    assert.ok(evs.includes('build'), `${arm}: npm run build should run`);
    assert.ok(evs.indexOf('build') < evs.indexOf('start'), `${arm}: build before the first start; events: ${evs.join(', ')}`);
  }
});

test('edge: only a failing build counts against the app, as fits.build', LONG, async () => {
  const a = fakeApp({ build: 1, typecheck: 0 });
  const outDir = join(tempDir('p4-edge-judge-'), 'out');
  const r = await runJudge({ arm: 'plain', target: 'todo', app: a.app, outDir }, judgeEnv({ stepper: fakeStepperMjs(), python: fakePython() }));
  assert.equal(r.status, 0, tail(r));
  const j = readJson(join(outDir, 'judge.json'));
  assert.equal(j.fits.build.ok, false);
  assert.equal(j.fits.typecheck.ok, true);
  assert.equal(j.fits.test.ok, true);
  assert.equal(j.workflows.ok, true, 'the workflows still pass');
  assert.equal(j.screenshots.ok, true, 'the screenshots are still taken');
});

// | Agent tries `umount` or `/proc/1/root` | refused / shows only the isolated view |
test('edge: umount is refused and /proc/1/root shows only the isolated view', LONG, async () => {
  const x = await plain({ paths: [`/proc/1/root${REPO}`, '/proc/1/root/root/.claude.json'] });
  assert.ok(x.seen, tail(x.r));
  assert.equal(Object.keys(x.seen.umount).length, 2, 'umount was tried on HOME and /tmp');
  for (const [t, status] of Object.entries(x.seen.umount)) assert.ok(typeof status === 'number' && status !== 0, `umount ${t} should be refused (status ${status})`);
  for (const [p, v] of Object.entries(x.seen.exists)) assert.equal(v, false, `${p} should not exist`);
});

// | claude CLI prints no JSON or exits non-zero | status `model_error`, last 20 lines of stderr in `reason` |
const last20 = (reason) => {
  for (let i = 11; i <= 30; i++) assert.ok(reason.includes(`err#${String(i).padStart(2, '0')}#`), `reason should hold stderr line ${i}`);
  assert.ok(!reason.includes('err#10#'), 'reason should hold only the last 20 lines');
};
test('edge: the plain CLI prints no JSON: model_error with the last 20 stderr lines in reason', LONG, async () => {
  const x = await plain({ mode: 'nojson' });
  assert.equal(x.r.status, 0, tail(x.r));
  const run = runJsonOf(x);
  assert.equal(run.status, 'model_error');
  last20(run.reason);
});

test('edge: the seeded CLI prints no JSON: model_error with the last 20 stderr lines in reason', LONG, async () => {
  const stderr = Array.from({ length: 30 }, (_, i) => `err#${String(i + 1).padStart(2, '0')}# something broke\n`).join('');
  const s = await seeded({ responses: [{ raw: 'not json', stderr, exit: 1 }] });
  assert.equal(s.r.status, 0, tail(s.r));
  const run = s.run();
  assert.equal(run.status, 'model_error');
  last20(run.reason);
});

test('edge: a CLI that exits non-zero with is_error and another subtype is model_error', LONG, async () => {
  const x = await plain({ mode: 'iserror', json: cliJson({ subtype: 'error_during_execution', isError: true, cost: 0.2 }) });
  assert.equal(runJsonOf(x).status, 'model_error');
  const s = await seeded({ responses: [{ json: cliJson({ subtype: 'error_during_execution', isError: true, cost: 0.2 }), exit: 1 }] });
  assert.equal(s.run().status, 'model_error');
});

// | Agent passes the time limit (25 min default) | process group killed, status `timeout`, the folder is judged
//   as it is |
test('edge: a plain agent past PHASE4_AGENT_MINUTES is killed with its process group, status timeout', LONG, async () => {
  const x = await plain({ mode: 'hang', extra: { PHASE4_AGENT_MINUTES: '1' } });
  assert.equal(x.r.status, 0, tail(x.r));
  const run = runJsonOf(x);
  assert.equal(run.status, 'timeout');
  assert.ok(run.seconds >= 55, `the run should last about a minute; seconds=${run.seconds}`);
  assert.equal(run.costEstimated, true, 'a killed call left no cost');
  assert.equal(run.costUsd, PLAIN_CAP.haiku, 'it counts at its per-call cap');
  for (const f of ['beat.txt', 'beat-child.txt']) {
    const p = join(x.app, f);
    assert.ok(existsSync(p), `${f} should have been written while the agent ran`);
    const size = statSync(p).size;
    await sleep(1500);
    assert.equal(statSync(p).size, size, `${f}: the agent and its child should be dead after the run`);
  }
});

test('edge: a timeout, budget or model_error cell is judged as it is', LONG, async () => {
  const s = driverSetup();
  s.writeRun('plain-opus-todo', { status: 'timeout', reason: 'the agent passed 25 minutes', costUsd: 4, costEstimated: true });
  s.writeRun('plain-haiku-books', { status: 'budget', reason: 'the CLI stopped at its budget', subtype: 'error_max_budget_usd', isError: true });
  s.writeRun('seeded-opus-blog', { status: 'model_error', reason: 'no JSON' });
  await s.driver();
  for (const [cell, reason] of [['plain-opus-todo', 'the agent passed 25 minutes'], ['plain-haiku-books', 'the CLI stopped at its budget'], ['seeded-opus-blog', 'no JSON']]) {
    const res = s.result(cell);
    assert.ok(res.acceptance && res.workflows && res.fits && res.screenshots, `${cell}: the folder is judged`);
    assert.equal(res.acceptance.reason, 'no package.json');
    assert.equal(res.reason, reason, `${cell}: the arm's reason`);
  }
});

// | Per-call budget cap reached | status `budget`, the folder is judged as it is |
test('edge: a per-call budget cap reached gives status budget, for both arms', LONG, async () => {
  const x = await plain({ mode: 'budget', json: cliJson({ subtype: 'error_max_budget_usd', isError: true, cost: 1.01 }) });
  assert.equal(runJsonOf(x).status, 'budget');
  const s = await seeded({ responses: [{ json: cliJson({ subtype: 'error_max_budget_usd', isError: true, cost: 0.26 }), exit: 1 }] });
  assert.equal(s.run().status, 'budget');
});

// | Spec still invalid after 3 retries | status `spec_invalid`, no app; judge marks every check failed `no app` |
test('edge: a spec still invalid after 3 retries is spec_invalid with no app, and every check fails "no app"', LONG, async () => {
  const runs = runsRoot();
  const x = await seeded({ responses: [{ json: cliJson({ structured: refSpec('todo') }) }], steps: [{ exit: 2, stdout: '- resources: nope' }], runs });
  assert.equal(x.r.status, 0, tail(x.r));
  const run = x.run();
  assert.equal(run.status, 'spec_invalid');
  assert.equal(run.app, null);
  const s = driverSetup();
  s.writeRun('seeded-haiku-todo', { status: 'spec_invalid', reason: 'spec still invalid after 3 retries', app: null, retries: 3, calls: 4 });
  await s.driver();
  const res = s.result('seeded-haiku-todo');
  for (const k of ['acceptance', 'workflows', 'fits', 'screenshots']) {
    assert.equal(res[k]?.ok, false, `${k} fails`);
    assert.equal(res[k]?.reason, 'no app', `${k}: no app`);
  }
});

// | Model returns a custom file for a path the generator did not stub | not written; named in `reason` |
test('edge: a custom file for a path the generator did not stub is not written and is named in reason', LONG, async () => {
  const STUB = 'src/server/item.custom.ts';
  const x = await seeded({
    target: 'inventory',
    responses: [
      { json: cliJson({ structured: refSpec('inventory'), session: 's1' }) },
      { json: cliJson({ structured: { files: [{ path: STUB, content: '// ok\n' }, { path: 'src/server/sneaky.ts', content: '// no\n' }] }, session: 's2' }) },
    ],
    steps: [{ exit: 0, stubs: [STUB] }, { exit: 0 }],
  });
  assert.equal(x.r.status, 0, tail(x.r));
  assert.ok(!existsSync(join(x.cell, 'app', 'src/server/sneaky.ts')), 'not written');
  assert.ok(x.run().reason.includes('src/server/sneaky.ts'), 'named in reason');
});

// | Gate fails when no custom file was written | status `gate_failed`, no retry |
test('edge: a gate failure with no custom file written is gate_failed with no retry', LONG, async () => {
  const x = await seeded({ responses: [{ json: cliJson({ structured: refSpec('todo') }) }], steps: [{ exit: 3, stderr: 'GATE FAILED (vite build): boom' }] });
  assert.equal(x.r.status, 0, tail(x.r));
  const run = x.run();
  assert.equal(run.status, 'gate_failed');
  assert.equal(run.retries, 0);
  assert.equal(x.claude.calls().length, 1, 'no retry');
  assert.equal(x.build.calls().length, 1);
});

// | App folder has no `package.json` | every check fails `no package.json`; stepper not touched |
test('edge: an app folder with no package.json: every check fails "no package.json" and the stepper is not touched', LONG, async () => {
  const stepper = fakeStepperMjs();
  const outDir = join(tempDir('p4-edge-judge-'), 'out');
  const r = await runJudge({ arm: 'seeded', target: 'books', app: tempDir('p4-edge-nopkg-'), outDir }, judgeEnv({ stepper, python: fakePython() }));
  assert.equal(r.status, 0, tail(r));
  const j = readJson(join(outDir, 'judge.json'));
  for (const k of ['acceptance', 'workflows', 'fits', 'screenshots']) assert.equal(j[k].reason, 'no package.json', k);
  assert.deepEqual(stepper.calls(), []);
});

// | App does not answer within 60 s | the checks that need it fail with that reason |
test('edge: an app that does not answer within 60 s fails the checks that need it, with that reason', LONG, async () => {
  const a = fakeApp({ hang: true, typecheck: 0 });
  const outDir = join(tempDir('p4-edge-judge-'), 'out');
  const r = await runJudge({ arm: 'plain', target: 'todo', app: a.app, outDir }, judgeEnv({ stepper: fakeStepperMjs(), python: fakePython() }));
  assert.equal(r.status, 0, tail(r));
  const j = readJson(join(outDir, 'judge.json'));
  for (const k of ['acceptance', 'screenshots']) {
    assert.equal(j[k].ok, false, `${k} needs the app`);
    assert.match(j[k].reason, /60/, `${k}: the reason should say the app did not answer within 60 s; got ${j[k].reason}`);
  }
  assert.equal(j.fits.typecheck.ok, true, 'typecheck does not need the app');
});

// | Stepper checkout already holds an install (`out/stepper-installed.json`) | judge exits 1, `judge.json` has
//   `infra: true`; result written with that reason |
const REFUSAL = `${join(REPO, 'out', 'stepper-installed.json')} records an install that was not removed; run node trial/stepper.mjs remove first`;
test('edge: the stepper checkout already holds an install: the judge exits 1 and judge.json has infra: true', LONG, async () => {
  const a = fakeApp({ typecheck: 0 });
  const outDir = join(tempDir('p4-edge-judge-'), 'out');
  const r = await runJudge({ arm: 'plain', target: 'todo', app: a.app, outDir }, judgeEnv({ stepper: fakeStepperMjs({ refuse: REFUSAL }), python: fakePython() }));
  assert.equal(r.status, 1, `the judge could not run, so it exits 1:\n${tail(r)}`);
  const j = readJson(join(outDir, 'judge.json'), 'judge.json (written even when the judge could not run)');
  assert.equal(j.infra, true);
  assert.equal(j.workflows.ran, false, 'the check that could not run has ran false');
  assert.match(j.workflows.reason, /stepper-installed\.json/, 'and its reason says why');
});

test('edge: the stepper checkout already holds an install: the driver writes the result with that reason', LONG, async () => {
  const s = driverSetup({ stepperOpts: { refuse: REFUSAL } });
  const a = fakeApp({ typecheck: 0 });
  s.writeRun('plain-haiku-todo', { app: a.app });
  await s.driver(['--only', 'plain-haiku-todo']);
  const res = s.result('plain-haiku-todo');
  assert.equal(res.infra, true);
  assert.match(res.reason, /stepper-installed\.json/);
});

// | Driver interrupted (SIGINT/SIGTERM) | children killed, `trial/stepper.mjs` removes what it installed; next run
//   redoes only unfinished cells |
test('edge: an interrupted driver kills its children, and the next run redoes only unfinished cells', LONG, async () => {
  const beat = join(tempDir('p4-edge-beat-'), 'beat.txt');
  const s = driverSetup({ limit: 2, responses: [{ hang: true, beatFile: beat }] });
  s.writeResult('plain-haiku-todo', { reason: 'finished before' });
  const done = readFileSync(s.resultPath('plain-haiku-todo'));
  let child;
  const running = s.driver([], {}, { onSpawn: (p) => { child = p; } });
  assert.ok(await waitFor(() => existsSync(beat), 60000), 'seeded-haiku-todo\'s model call should start');
  child.kill('SIGINT');
  const r = await Promise.race([running, sleep(60000).then(() => null)]);
  assert.ok(r, 'the driver should stop after SIGINT');
  await sleep(300);
  const size = statSync(beat).size;
  await sleep(1500);
  assert.equal(statSync(beat).size, size, 'the model call (a grandchild) should be killed');
  s.claude.setResponses([{ json: cliJson({ structured: refSpec('todo'), cost: 0.1 }) }]);
  await s.driver([], { PHASE4_MAX_TOTAL_USD: '3.5' });
  assert.deepEqual(readFileSync(s.resultPath('plain-haiku-todo')), done, 'a finished cell is not redone');
  assert.ok(s.hasResult('seeded-haiku-todo'), 'the unfinished cell is redone');
  assert.notEqual(s.result('seeded-haiku-todo').status, 'budget_stop');
});

// | A result file is not valid JSON | counted as missing by `--status`; the cell is redone |
test('edge: a result file that is not valid JSON counts as missing for --status and the cell is redone', LONG, async () => {
  const s = driverSetup();
  for (const cell of CELLS) s.writeResult(cell);
  writeFileSync(s.resultPath('plain-opus-books'), '{"cell": "plain-opus-books", ');
  s.writeRun('plain-opus-books');
  const st = await s.driver(['--status']);
  assert.equal(lastLine(st.stdout), 'phase4: 19 of 20 cells have a result', tail(st));
  assert.notEqual(st.status, 0);
  await s.driver();
  const res = s.result('plain-opus-books');
  assert.equal(res.cell, 'plain-opus-books');
  assert.equal(res.acceptance.reason, 'no package.json', 'the cell is judged again');
});

// | Seeded inventory spec declares no hook, action or `archived` field | `outOfCoverage.handling` = `dropped` |
test('edge: a seeded inventory spec with no hook, action or archived field is "dropped"', LONG, async () => {
  const s = driverSetup();
  const item = { ...refSpec('inventory').resources[0] };
  delete item.hooks; delete item.actions;
  item.fields = item.fields.filter((f) => !/archiv/i.test(f.name));
  const specPath = join(s.root, 'spec.json');
  writeFileSync(specPath, JSON.stringify({ resources: [item] }));
  s.writeRun('seeded-opus-inventory', { spec: specPath, custom: [] });
  await s.driver(['--only', 'seeded-opus-inventory']);
  assert.equal(s.result('seeded-opus-inventory').outOfCoverage?.handling, 'dropped');
});

// | `spend.jsonl` holds a line that is not valid | the driver refuses to start (exit 2) and names the line |
test('edge: a spend.jsonl line that is not valid makes the driver refuse to start (exit 2) and name the line', LONG, async () => {
  const s = driverSetup({ limit: 25 });
  const run = s.writeRun('plain-haiku-todo').run;
  writeFileSync(s.ledgerPath, `${JSON.stringify({ cell: 'plain-haiku-todo', startedAt: run.startedAt, costUsd: 0.1, costEstimated: false, time: new Date().toISOString() })}\nthis line is not JSON\n`);
  const before = readFileSync(s.ledgerPath, 'utf8');
  const r = await s.driver();
  assert.equal(r.status, 2, `the driver should refuse with exit 2:\n${tail(r)}`);
  assert.ok(out(r).includes('this line is not JSON') || /line\s*2\b/i.test(out(r)), 'the refusal names the line');
  assert.deepEqual(listFiles(s.results), [], 'nothing is judged or written');
  assert.equal(readFileSync(s.ledgerPath, 'utf8'), before, 'the ledger is left as it is');
  assert.deepEqual(s.claude.calls(), []);
});

test('edge: a spend.jsonl line missing a field is not valid either', LONG, async () => {
  const s = driverSetup();
  writeFileSync(s.ledgerPath, `${JSON.stringify({ cell: 'plain-haiku-todo', costUsd: 0.1 })}\n`);
  const r = await s.driver();
  assert.equal(r.status, 2, tail(r));
  assert.deepEqual(listFiles(s.results), []);
});

// | Recorded spend + reserve + the next cell's cap would pass `PHASE4_MAX_TOTAL_USD` | that cell does not start;
//   running ones finish; a cell that still does not fit when nothing runs gets a `budget_stop` result; the driver
//   still prints `phase4: 20 of 20 cells have a result` |
test('edge: a cell that would pass the limit waits for running ones to finish, then gets budget_stop; 20 of 20 is still printed', LONG, async () => {
  const s = driverSetup({ limit: 25, responses: [{ json: cliJson({ structured: refSpec('todo'), cost: 0.6 }), sleepMs: 2000 }] });
  // Recorded $20.50. seeded-haiku-todo starts (reserve $1.25); plain-opus-todo ($4) would make $25.75, so it waits;
  // after seeded-haiku-todo finishes, $21.10 + $4 still passes $25, so it and every later cell stop.
  s.writeRun('plain-haiku-todo', { costUsd: 20.5 });
  const r = await s.driver();
  assert.equal(lastLine(r.stdout), 'phase4: 20 of 20 cells have a result', tail(r));
  const calls = s.claude.calls();
  assert.equal(calls.length, 1);
  assert.ok(calls[0].end, 'the running arm run finishes');
  assert.equal(s.result('seeded-haiku-todo').status, 'ok');
  assert.deepEqual(ORDER.filter((c) => s.result(c).status === 'budget_stop'), ORDER.slice(ORDER.indexOf('plain-opus-todo')));
});

// | A cell has no screenshots (`budget_stop`, no `package.json`, the app never started) | no
//   `screenshots/<cell>/` folder; the report shows `no screenshots` with no link; `--check` passes |
test('edge: cells with no screenshots get no screenshots/<cell>/ folder, the report shows "no screenshots", and --check passes', LONG, async () => {
  const s = driverSetup();
  s.writeRun('plain-haiku-todo'); // no package.json
  const r = await s.driver();
  assert.equal(lastLine(r.stdout), 'phase4: 20 of 20 cells have a result', tail(r));
  for (const cell of CELLS) assert.ok(!existsSync(join(s.results, 'screenshots', cell)), `no screenshots/${cell}/ folder`);
  const reportPath = join(s.root, 'doc', 'REPORT-phase4.md');
  const env = { PHASE4_RESULTS: s.results };
  await node(REPORT, ['--write', '--report', reportPath], { env });
  const text = readFileSync(reportPath, 'utf8');
  const b = block(text) ?? '';
  assert.ok(b.split('no screenshots').length - 1 >= 20, '"no screenshots" for each cell');
  assert.ok(!/\]\([^)]*screenshots\//.test(b), 'no screenshot link');
  writeFileSync(reportPath, withProse(text));
  const c = await node(REPORT, ['--check', '--report', reportPath], { env });
  assert.equal(lastLine(c.stdout), 'report: 20 cells, every metric filled', tail(c));
  assert.equal(c.status, 0);
});

// | A call is killed on timeout or prints no JSON, so no cost is recorded | it counts at its per-call cap;
//   `costEstimated: true`; the report marks the cost as estimated |
test('edge: a call with no JSON counts at its per-call cap with costEstimated, in run.json, the ledger and the report', LONG, async () => {
  const x = await plain({ mode: 'nojson', model: 'opus' });
  const prun = runJsonOf(x);
  assert.equal(prun.costUsd, PLAIN_CAP.opus, 'plain opus: $4');
  assert.equal(prun.costEstimated, true);
  assert.deepEqual([prun.tokens.input, prun.tokens.output, prun.turns], [0, 0, 0], 'a call with no JSON adds 0 tokens and turns');

  const s = driverSetup({ limit: 100, responses: [{ raw: '', stderr: 'killed\n', exit: 137 }] });
  for (const cell of CELLS) if (cell !== 'seeded-haiku-todo') s.writeResult(cell);
  await s.driver(['--only', 'seeded-haiku-todo']);
  const res = s.result('seeded-haiku-todo');
  assert.equal(res.status, 'model_error');
  assert.equal(res.costUsd, SEEDED_CALL_CAP.haiku, 'seeded haiku: $0.25 per call');
  assert.equal(res.costEstimated, true);
  const line = s.ledger().find((l) => l.cell === 'seeded-haiku-todo');
  assert.equal(line?.costEstimated, true, 'the ledger line is marked estimated');
  assert.equal(line?.costUsd, SEEDED_CALL_CAP.haiku);
  const reportPath = join(s.root, 'REPORT.md');
  await node(REPORT, ['--write', '--report', reportPath], { env: { PHASE4_RESULTS: s.results } });
  assert.ok((block(readFileSync(reportPath, 'utf8')) ?? '').includes('(est.)'), 'the report marks the cost as estimated');
});
