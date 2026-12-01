// Happy path (spec.md § Happy path), end to end without a model: every cell already has a run.json (as the arm
// runners write it), so the driver judges all 20. plain-haiku-todo is a fake app the judge can build, start and
// screenshot (fake screenshot Python); seeded-haiku-todo has a spec and a custom file; the other apps have no
// package.json. Then the owner writes the report and checks it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CELLS, LONG, REPORT, cliJson, driverSetup, existsSync, fakeApp, join, lastLine, lines, listFiles, mkdirSync, node,
  pngNames, readFileSync, refPages, refSpec, tail, withProse, writeFileSync, writeJson,
} from './helpers.mjs';

let once;
function happy() {
  once ??= (async () => {
    const s = driverSetup({ responses: [{ json: cliJson({ structured: refSpec('todo') }) }] });
    // plain-haiku-todo: an app with source, node_modules/, dist/ and vendor/.
    const a = fakeApp({ typecheck: 0, extra: {
      'src/server/main.ts': '// the plain app\n', 'dist/web/index.html': '<html></html>\n', 'vendor/panel-frame-ui-0.2.5-e7c7820.tgz': 'tgz',
      'node_modules/express/index.js': '// dep\n',
    } });
    s.writeRun('plain-haiku-todo', { app: a.app });
    // seeded-haiku-todo: its spec and a custom file the model wrote.
    const specPath = join(s.root, 'seeded-haiku-todo.spec.json');
    const spec = { resources: [{ ...refSpec('todo').resources[0], hooks: ['beforeCreate'] }] };
    writeJson(specPath, spec);
    const w = s.writeRun('seeded-haiku-todo', { spec: specPath, custom: [{ path: 'src/server/todo.custom.ts', written: true }] });
    mkdirSync(join(w.app, 'src', 'server'), { recursive: true });
    writeFileSync(join(w.app, 'src', 'server', 'todo.custom.ts'), '// the model\'s hook\n');
    for (const cell of CELLS) if (!['plain-haiku-todo', 'seeded-haiku-todo'].includes(cell)) s.writeRun(cell);
    const r = await s.driver();
    return { s, r, spec };
  })();
  return once;
}

// 1. Trial owner runs `node trial/phase4/driver.mjs` → for each cell the arm runner builds an app under
//    `PHASE4_RUNS` (...) and writes `run.json` → the driver queues the cell for the judge.
// 2. The judge runs the app's `npm run build` first, then starts the app fresh for each check and runs
//    acceptance, workflows and screenshots, then typecheck and test → writes `judge.json` → the driver merges both
//    into `trial/results-phase4/runs/<cell>.json`, copies screenshots and artifacts into `trial/results-phase4/`
//    and rewrites `all-runs.json`.
test('happy path 1-2: the driver merges run.json and judge.json into runs/<cell>.json and rewrites all-runs.json', LONG, async () => {
  const { s, r } = await happy();
  assert.equal(r.status, 0, tail(r));
  const res = s.result('plain-haiku-todo');
  assert.equal(res.costUsd, 0.1, 'from run.json');
  assert.equal(res.fits.build.ok, true, 'from judge.json');
  assert.equal(res.workflows.passed, 1);
  assert.deepEqual(s.allRuns().map((x) => x.cell), CELLS);
});

test('happy path 2: screenshots are copied to <PHASE4_RESULTS>/screenshots/<cell>/ and listed relative to PHASE4_RESULTS', LONG, async () => {
  const { s } = await happy();
  const res = s.result('plain-haiku-todo');
  const want = pngNames(refPages('todo'));
  assert.equal(res.screenshots.taken, want.length);
  assert.deepEqual([...res.screenshots.files].sort(), want.map((n) => `screenshots/plain-haiku-todo/${n}`));
  for (const f of res.screenshots.files) assert.ok(existsSync(join(s.results, f)), `${f} should exist under PHASE4_RESULTS`);
  assert.deepEqual(listFiles(join(s.results, 'screenshots')).map((f) => f.split('/')[0]).filter((v, i, a) => a.indexOf(v) === i), ['plain-haiku-todo'],
    'only the cell with screenshots gets a screenshots/<cell>/ folder');
});

test('happy path 2: artifacts are copied to <PHASE4_RESULTS>/artifacts/<cell>/: plain source without node_modules, dist or vendor; seeded spec and custom files', LONG, async () => {
  const { s, spec } = await happy();
  const plain = listFiles(join(s.results, 'artifacts', 'plain-haiku-todo'));
  assert.ok(plain.some((f) => f.endsWith('src/server/main.ts')), `the plain app's source should be kept; got ${plain.join(', ')}`);
  for (const bad of ['node_modules', 'dist', 'vendor']) assert.ok(!plain.some((f) => f.split('/').includes(bad)), `no ${bad}/ in the plain artifacts`);
  const seededDir = join(s.results, 'artifacts', 'seeded-haiku-todo');
  const seeded = listFiles(seededDir);
  assert.ok(seeded.some((f) => { try { return JSON.stringify(JSON.parse(readFileSync(join(seededDir, f), 'utf8'))) === JSON.stringify(spec); } catch { return false; } }),
    `the seeded spec should be kept; got ${seeded.join(', ')}`);
  assert.ok(seeded.some((f) => f.endsWith('todo.custom.ts') && readFileSync(join(seededDir, f), 'utf8') === '// the model\'s hook\n'), 'the seeded custom file should be kept');
});

// 3. The driver prints `<cell>: <reason>` per cell and `phase4: 20 of 20 cells have a result` last.
test('happy path 3: the driver prints "<cell>: <reason>" per cell and "phase4: 20 of 20 cells have a result" last', LONG, async () => {
  const { s, r } = await happy();
  assert.equal(lastLine(r.stdout), 'phase4: 20 of 20 cells have a result', tail(r));
  const ls = lines(r.stdout);
  for (const cell of CELLS) assert.ok(ls.includes(`${cell}: ${s.result(cell).reason}`), `the driver should print "${cell}: ${s.result(cell).reason}"`);
});

// 4. Owner runs `node trial/phase4/report.mjs --write`, writes the verdict, cleanup and out-of-coverage
//    prose, and `--check` confirms every metric is filled.
test('happy path 4: report.mjs --write, prose by hand, then --check confirms every metric is filled', LONG, async () => {
  const { s } = await happy();
  const reportPath = join(s.root, 'report', 'REPORT-phase4.md');
  const env = { PHASE4_RESULTS: s.results };
  const w = await node(REPORT, ['--write', '--report', reportPath], { env });
  assert.equal(w.status, 0, tail(w));
  writeFileSync(reportPath, withProse(readFileSync(reportPath, 'utf8')));
  const c = await node(REPORT, ['--check', '--report', reportPath], { env });
  assert.equal(lastLine(c.stdout), 'report: 20 cells, every metric filled', tail(c));
  assert.equal(c.status, 0);
  assert.ok(readFileSync(reportPath, 'utf8').includes('(../results/screenshots/plain-haiku-todo/)'), 'the screenshot link is relative to the report\'s folder');
});
