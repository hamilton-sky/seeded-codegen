// Story 4: Judge any app folder the same way
// The judge runs with a fake trial/stepper.mjs (PHASE4_STEPPER_MJS) and a fake screenshot Python (STEPPER_PYTHON),
// as spec.md § Interfaces, "Tests share no repo path", asks; the app is a fake whose npm scripts append their
// names to an events file outside the app. Only the `--site` test runs the real trial/stepper.mjs, against a
// scratch folder standing in for STEPPER_DIR, under the cross-file lock the other acceptance suites use.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync as mkdir, statSync as stat } from 'node:fs';
import os from 'node:os';
import {
  LONG, REPO, STEPPER_MJS, existsSync, fakeApp, fakePython, fakeStepperMjs, join, judgeEnv, lastLine,
  listFiles, node, pngNames, readFileSync, readJson, refPages, referenceFiles, rmSync, runJudge, snapshot,
  stepperCall, tail, tempDir, workflowsOf, writeFileSync, writeJson,
} from './helpers.mjs';

const judgeJson = (outDir) => readJson(join(outDir, 'judge.json'), '<out>/judge.json');
const firstIndex = (evs, name) => evs.indexOf(name);

/** Asserts <out>/reference/ holds exactly the reference stepper-site/ and ui-pages.json for target t. */
function assertReference(outDir, t) {
  const want = referenceFiles(t);
  const ref = join(outDir, 'reference');
  assert.deepEqual(listFiles(ref), [...want.keys()].sort(), `<out>/reference/ should hold exactly the stepper site and ui-pages.json rendered from ${t}'s reference spec`);
  for (const [p, text] of want) assert.equal(readFileSync(join(ref, p), 'utf8'), text, `reference/${p} should be what renderWeb renders for ${t}`);
  assert.ok(listFiles(join(ref, 'stepper-site')).some((f) => f.startsWith(`poms/${t}/`)), `reference/stepper-site/poms/${t}/`);
  assert.ok(listFiles(join(ref, 'stepper-site')).some((f) => f.startsWith(`stepper/sites/${t}/`)), `reference/stepper-site/stepper/sites/${t}/`);
}

// - [ ] `node trial/phase4/judge.mjs --arm <plain|seeded> --target <t> --app <dir> --out <dir>` runs, in this
//       order and the same for both arms: `npm install` when `node_modules/` is missing; the app's own
//       `npm run build`, whose result is recorded as `fits.build`; the target's acceptance file over HTTP; the
//       target's workflows through `trial/stepper.mjs` with healing off; the screenshots; then the app's own
//       `npm run typecheck` and `npm test` and a dependency check. A failed build is recorded and the later
//       checks still run against whatever the app serves. So a plain app is never failed for a build the
//       seeded arm's generator ran for it. It writes `<out>/judge.json` and prints
//       `judge <arm> <target>: acceptance <p>/<t>, workflows <p>/<t>, fits <yes|no>, screenshots <n>/<m>`.
test('the judge runs npm install, build, acceptance, workflows, screenshots, typecheck and test in that order', LONG, async () => {
  const a = fakeApp({ nodeModules: false, typecheck: 1 });
  const stepper = fakeStepperMjs({ events: a.events });
  const python = fakePython({ events: a.events });
  const outDir = join(tempDir('p4-judge-'), 'out');
  const r = await runJudge({ arm: 'plain', target: 'todo', app: a.app, outDir }, judgeEnv({ stepper, python }));
  assert.equal(r.status, 0, `the judge should exit 0 when it judged:\n${tail(r)}`);
  const evs = a.readEvents();
  const order = ['install', 'build', 'start', 'workflows', 'screenshots', 'typecheck', 'test'];
  for (const e of order) assert.ok(evs.includes(e), `${e} should have run; events: ${evs.join(', ')}`);
  for (let i = 1; i < order.length; i++) {
    assert.ok(firstIndex(evs, order[i - 1]) < firstIndex(evs, order[i]), `${order[i - 1]} should come before ${order[i]}; events: ${evs.join(', ')}`);
  }
  assert.ok(evs.lastIndexOf('test') > evs.lastIndexOf('typecheck'), 'npm test after npm run typecheck');
  const wf = firstIndex(evs, 'workflows');
  assert.ok(evs.slice(wf, firstIndex(evs, 'screenshots')).includes('start'), 'the app is started fresh for the screenshots');
  assert.ok(evs.slice(0, wf).includes('start'), 'the app is started for the acceptance file before the workflows');
});

test('the judge writes judge.json and prints "judge <arm> <target>: acceptance <p>/<t>, workflows <p>/<t>, fits <yes|no>, screenshots <n>/<m>"', LONG, async () => {
  const a = fakeApp({ typecheck: 1 });
  const stepper = fakeStepperMjs();
  const python = fakePython();
  const outDir = join(tempDir('p4-judge-'), 'out');
  const r = await runJudge({ arm: 'plain', target: 'todo', app: a.app, outDir }, judgeEnv({ stepper, python }));
  assert.equal(r.status, 0, tail(r));
  const j = judgeJson(outDir);
  const n = refPages('todo').length * 2;
  assert.equal(j.arm, 'plain');
  assert.equal(j.target, 'todo');
  assert.equal(j.app, a.app);
  assert.equal(j.infra, false);
  assert.equal(typeof j.judgeSeconds, 'number');
  assert.equal(j.acceptance.ran, true);
  assert.equal(j.acceptance.ok, false, 'a fake app answering {} fails the acceptance file');
  assert.ok(j.acceptance.fail > 0);
  assert.deepEqual({ ok: j.workflows.ok, ran: j.workflows.ran, passed: j.workflows.passed, failed: j.workflows.failed }, { ok: true, ran: true, passed: 1, failed: 0 });
  assert.deepEqual(j.workflows.results, [{ workflow: 'todo_lifecycle', passed: true, reason: '' }]);
  assert.equal(j.fits.build.ok, true, 'the build passed');
  assert.equal(j.fits.typecheck.ok, false, 'typecheck exited 1');
  assert.ok(j.fits.typecheck.reason, 'a failed sub-step says why');
  assert.equal(j.fits.test.ok, true);
  assert.equal(j.fits.ok, false);
  for (const dep of ['express', 'zod', 'drizzle-orm', '@electric-sql/pglite', 'react', 'panel-frame-ui']) {
    assert.ok(j.fits.missingDeps.includes(dep), `${dep} should be in fits.missingDeps`);
  }
  assert.equal(j.screenshots.expected, n, 'expected is 2 x the pages in <out>/reference/ui-pages.json');
  assert.equal(j.screenshots.taken, n);
  assert.equal(j.screenshots.ok, true);
  assert.equal(j.screenshots.files.length, n);
  for (const f of j.screenshots.files) assert.ok(existsSync(f), `${f} should exist`);
  assert.equal(j.reason, j.acceptance.reason, 'the top-level reason is the first failing check\'s, in the order acceptance, workflows, fits, screenshots');
  assert.equal(lastLine(r.stdout), `judge plain todo: acceptance ${j.acceptance.pass}/${j.acceptance.pass + j.acceptance.fail}, workflows 1/1, fits no, screenshots ${n}/${n}`);
});

test('a failed build is recorded as fits.build and the later checks still run', LONG, async () => {
  const a = fakeApp({ build: 1, typecheck: 0 });
  const stepper = fakeStepperMjs({ events: a.events });
  const python = fakePython({ events: a.events });
  const outDir = join(tempDir('p4-judge-'), 'out');
  const r = await runJudge({ arm: 'seeded', target: 'todo', app: a.app, outDir }, judgeEnv({ stepper, python }));
  assert.equal(r.status, 0, tail(r));
  const j = judgeJson(outDir);
  assert.equal(j.fits.build.ok, false, 'fits.build records the failed build');
  assert.ok(j.fits.build.reason);
  assert.equal(j.fits.ok, false);
  for (const e of ['start', 'workflows', 'screenshots', 'typecheck', 'test']) assert.ok(a.readEvents().includes(e), `${e} should still run after a failed build`);
  assert.equal(j.acceptance.ran, true);
  assert.equal(j.workflows.ran, true);
  assert.equal(j.screenshots.ran, true);
});

// - [ ] Every app, plain or seeded, is driven with the stepper site and page list rendered from the target's
//       reference spec (`targets/<t>/spec.json` when present, else `target.json`'s `spec`), written to
//       `<out>/reference/stepper-site/` (holding `poms/<t>/` and `stepper/sites/<t>/`) and
//       `<out>/reference/ui-pages.json`, with no network and nothing else written there. The workflows run
//       with `--site <out>/reference/stepper-site`, and the screenshots read `<out>/reference/ui-pages.json`.
//       A seeded app's own `stepper-site/` and `ui-pages.json` are never used for judging: when its spec names
//       resources or fields differently from the reference, its workflows fail as a plain app's would. `--arm`
//       only labels the output; it changes nothing the judge does.
test('a seeded app is judged with <out>/reference/, never its own stepper-site/ or ui-pages.json', LONG, async () => {
  const own = {
    'stepper-site/poms/other/pages/base_page.py': '# the app\'s own\n',
    'stepper-site/stepper/sites/other/register.py': '# the app\'s own\n',
    'ui-pages.json': JSON.stringify({ pages: [{ resource: 'tasks', page: 'list', url: '/ui/tasks' }], samples: [] }),
  };
  const a = fakeApp({ typecheck: 0, extra: own });
  const stepper = fakeStepperMjs();
  const python = fakePython();
  const outDir = join(tempDir('p4-judge-'), 'out');
  const r = await runJudge({ arm: 'seeded', target: 'todo', app: a.app, outDir }, judgeEnv({ stepper, python }));
  assert.equal(r.status, 0, tail(r));
  assertReference(outDir, 'todo');
  const calls = stepper.calls();
  assert.equal(calls.length, 1, 'trial/stepper.mjs should be run once');
  const c = stepperCall(calls[0]);
  assert.equal(c.cmd, 'run');
  assert.equal(c.site, join(outDir, 'reference', 'stepper-site'), 'the workflows run with --site <out>/reference/stepper-site');
  assert.deepEqual(c.workflows.map((w) => w.split('/').pop()).sort(), workflowsOf('todo').map((w) => `${w}.json`), 'the target\'s workflows');
  for (const w of c.workflows) assert.ok(existsSync(w.startsWith('/') ? w : join(REPO, w)), `${w} should be a workflow file`);
  const j = judgeJson(outDir);
  const want = pngNames(refPages('todo'));
  assert.deepEqual(j.screenshots.files.map((f) => f.split('/').pop()).sort(), want, 'the screenshots follow <out>/reference/ui-pages.json');
  assert.equal(j.screenshots.expected, want.length);
});

test('--arm only labels the output: the same app judged as plain and as seeded gives the same judgement', LONG, async () => {
  const a = fakeApp({ typecheck: 0, extra: { 'ui-pages.json': JSON.stringify({ pages: [], samples: [] }) } });
  const results = {};
  for (const arm of ['plain', 'seeded']) {
    const stepper = fakeStepperMjs({ fail: ['todo_lifecycle'] });
    const python = fakePython();
    const outDir = join(tempDir(`p4-judge-${arm}-`), 'out');
    const r = await runJudge({ arm, target: 'todo', app: a.app, outDir }, judgeEnv({ stepper, python }));
    assert.equal(r.status, 0, tail(r));
    const j = judgeJson(outDir);
    assert.equal(j.arm, arm);
    const site = stepperCall(stepper.calls()[0] ?? { argv: [] }).site;
    assert.equal(site, join(outDir, 'reference', 'stepper-site'), `${arm}: --site <out>/reference/stepper-site`);
    const strip = (x) => JSON.parse(JSON.stringify(x).split(outDir).join('<out>'));
    const { arm: _a, judgeSeconds: _s, reason: _r, ...rest } = strip(j);
    if (rest.acceptance) delete rest.acceptance.reason; // may name a port
    results[arm] = { rest, line: lastLine(r.stdout).replace(/^judge \w+ /, 'judge <arm> ') };
  }
  assert.deepEqual(results.seeded, results.plain, 'only the arm label may differ');
  assert.equal(results.plain.rest.workflows.failed, 1, 'a failing workflow fails for both arms');
});

test('the reference of a target with its own spec.json (inventory) is rendered from targets/inventory/spec.json', LONG, async () => {
  const app = tempDir('p4-empty-app-');
  const stepper = fakeStepperMjs();
  const python = fakePython();
  const outDir = join(tempDir('p4-judge-'), 'out');
  const r = await runJudge({ arm: 'plain', target: 'inventory', app, outDir }, judgeEnv({ stepper, python }));
  assert.equal(r.status, 0, tail(r));
  assertReference(outDir, 'inventory');
});

// - [ ] `node trial/stepper.mjs run [--sandbox] [--site <dir>] <appDir> <workflow.json>...` installs the stepper
//       site from `<dir>` instead of `<appDir>/stepper-site/`; without `--site` it behaves as before.
/** Cross-file lock (shared with the other plans' acceptance suites) around anything that runs the real trial/stepper.mjs. */
async function withStepperLock(fn) {
  const lock = join(os.tmpdir(), 'ui-generator-acceptance-stepper.lock');
  const deadline = Date.now() + 2 * 60 * 60 * 1000;
  for (;;) {
    try { mkdir(lock); break; } catch {
      try { if (Date.now() - stat(lock).mtimeMs > 3 * 60 * 60 * 1000) rmSync(lock, { recursive: true, force: true }); } catch {}
      if (Date.now() > deadline) assert.fail('waited too long for the stepper lock');
      await new Promise((res) => setTimeout(res, 1000));
    }
  }
  try { return await fn(); } finally { rmSync(lock, { recursive: true, force: true }); }
}

test('trial/stepper.mjs run --site <dir> installs the stepper site from <dir>; without --site, from <appDir>/stepper-site/', LONG, async () => {
  const root = tempDir('p4-site-');
  // A scratch folder shaped like a stepper checkout with its http domain.
  const stepperDir = join(root, 'stepper-checkout');
  for (const d of ['stepper/sites/http', 'stepper/tests/unit', 'poms/shared']) mkdir(join(stepperDir, d), { recursive: true });
  writeFileSync(join(stepperDir, 'stepper/sites/http/register.py'), '# http domain\n');
  writeFileSync(join(stepperDir, 'poms/shared/config.py'), '# config\n');
  const before = listFiles(stepperDir);
  // Two sites: one given with --site, one in the app's own stepper-site/.
  const site = (dir, name) => {
    mkdir(join(dir, 'poms', name, 'pages'), { recursive: true });
    mkdir(join(dir, 'stepper', 'sites', name), { recursive: true });
    writeFileSync(join(dir, 'poms', name, 'pages', 'base_page.py'), `# ${name}\n`);
    writeFileSync(join(dir, 'stepper', 'sites', name, 'register.py'), `# ${name}\n`);
  };
  const given = join(root, 'given-site');
  site(given, 'given');
  const a = fakeApp({ typecheck: 0 });
  site(join(a.app, 'stepper-site'), 'own');
  // A fake stepper Python: records which sites are installed and the base-URL variables, writes a passing CI summary.
  const record = join(root, 'record.jsonl');
  const py = join(root, 'python');
  writeFileSync(py, `#!${process.execPath}
const fs = require('node:fs');
const args = process.argv.slice(2);
const sites = fs.readdirSync('stepper/sites').sort();
fs.appendFileSync(${JSON.stringify(record)}, JSON.stringify({ sites, given: process.env.GIVEN_BASE_URL ?? null, own: process.env.OWN_BASE_URL ?? null }) + '\\n');
fs.writeFileSync(args[args.indexOf('--ci-output') + 1], JSON.stringify({ total_steps: 1, passed: 1, failed: 0, healed: 0, skipped: 0, steps: [{ action: 'probe', status: 'passed' }] }));
`);
  chmodSync(py, 0o755);
  const wf = join(root, 'probe_flow.json');
  writeJson(wf, { name: 'probe_flow', steps: [] });
  const env = { STEPPER_DIR: stepperDir, STEPPER_PYTHON: py };
  const records = () => (existsSync(record) ? readFileSync(record, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  await withStepperLock(async () => {
    assert.ok(!existsSync(join(REPO, 'out', 'stepper-installed.json')), 'out/stepper-installed.json records an install; run node trial/stepper.mjs remove first');
    const withSite = await node(STEPPER_MJS, ['run', '--site', given, a.app, wf], { env });
    assert.equal(withSite.status, 0, `run --site should pass:\n${tail(withSite)}`);
    assert.match(lastLine(withSite.stdout), /^1 passed, 0 failed$/);
    assert.equal(records().length, 1, 'the workflow should run once');
    assert.ok(records()[0].sites.includes('given'), 'the site from --site <dir> should be installed');
    assert.ok(!records()[0].sites.includes('own'), 'the app\'s own stepper-site/ should not be installed');
    assert.ok(records()[0].given?.endsWith('/ui'), 'GIVEN_BASE_URL should be <base>/ui');
    assert.deepEqual(listFiles(stepperDir), before, 'what was installed is removed');

    const without = await node(STEPPER_MJS, ['run', a.app, wf], { env });
    assert.equal(without.status, 0, `run without --site should behave as before:\n${tail(without)}`);
    assert.ok(records()[1]?.sites.includes('own'), 'without --site, <appDir>/stepper-site/ is installed');
    assert.ok(!records()[1]?.sites.includes('given'));
    assert.deepEqual(listFiles(stepperDir), before);
  });
});

// - [ ] A folder with no `package.json` is judged without starting anything: every check fails with the reason
//       `no package.json`, and the stepper checkout is not touched.
test('a folder with no package.json: every check fails with "no package.json" and the stepper is not touched', LONG, async () => {
  const app = tempDir('p4-nopkg-');
  writeFileSync(join(app, 'README.md'), 'not an app\n');
  const stepper = fakeStepperMjs();
  const python = fakePython();
  const outDir = join(tempDir('p4-judge-'), 'out');
  const r = await runJudge({ arm: 'plain', target: 'todo', app, outDir }, judgeEnv({ stepper, python }));
  assert.equal(r.status, 0, `the judge judged, so it exits 0:\n${tail(r)}`);
  const j = judgeJson(outDir);
  const n = refPages('todo').length * 2;
  for (const k of ['acceptance', 'workflows', 'fits', 'screenshots']) {
    assert.equal(j[k].ok, false, `${k}.ok`);
    assert.equal(j[k].ran, false, `${k}.ran`);
    assert.equal(j[k].reason, 'no package.json', `${k}.reason`);
  }
  assert.equal(j.reason, 'no package.json');
  assert.equal(j.acceptance.pass, 0);
  assert.equal(j.acceptance.fail, 0);
  assert.equal(j.workflows.failed, workflowsOf('todo').length);
  assert.deepEqual(j.workflows.results, workflowsOf('todo').map((w) => ({ workflow: w, passed: false, reason: 'no package.json' })));
  for (const s of ['typecheck', 'test', 'build']) {
    assert.equal(j.fits[s].ok, false, `fits.${s}.ok`);
    assert.equal(j.fits[s].reason, 'no package.json', `fits.${s}.reason`);
  }
  assert.equal(j.screenshots.taken, 0);
  assert.equal(j.screenshots.expected, n);
  assert.deepEqual(stepper.calls(), [], 'the stepper is not touched');
  assert.deepEqual(python.calls(), [], 'no screenshots are taken');
  assert.equal(lastLine(r.stdout), `judge plain todo: acceptance 0/0, workflows 0/1, fits no, screenshots 0/${n}`);
});

// - [ ] The judge never edits the app (it may run `npm install` when `node_modules/` is missing).
test('the judge never edits the app', LONG, async () => {
  const a = fakeApp({ typecheck: 0 });
  writeFileSync(join(a.app, 'notes.txt'), 'keep me\n');
  const before = snapshot(a.app);
  const stepper = fakeStepperMjs();
  const python = fakePython();
  const outDir = join(tempDir('p4-judge-'), 'out');
  const r = await runJudge({ arm: 'plain', target: 'todo', app: a.app, outDir }, judgeEnv({ stepper, python }));
  assert.equal(r.status, 0, tail(r));
  assert.ok(existsSync(join(outDir, 'judge.json')), 'judge.json should be written');
  assert.deepEqual(snapshot(a.app), before, 'no file of the app is added, changed or removed');
});
