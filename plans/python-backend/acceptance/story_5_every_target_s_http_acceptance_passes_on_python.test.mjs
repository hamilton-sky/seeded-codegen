// Story 5: Every target's HTTP acceptance passes on Python
// The runner is run in a copy of this checkout (helpers.mjs repoCopy), so its out/ folders are the copy's.
// Needs the network (pip install) and Python 3.13.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  LAYOUT_CLI, LONG, REPO, TARGET_COUNTS, isPythonApp, lastLine, listFiles, mutableCopy, out, readJson, run, snake, tail,
  targetLine,
} from './helpers.mjs';

/** The targets that hold the named folder: targets/<t>/<folder>/. */
const targetsWith = (folder) => readdirSync(join(REPO, 'targets')).filter((t) => existsSync(join(REPO, 'targets', t, folder))).sort();

const declaresCustom = (specPath) => (readJson(specPath).resources ?? []).some((r) => (r.hooks?.length ?? 0) > 0 || (r.actions?.length ?? 0) > 0);

// - [ ] `targets/<t>/custom-python/` exists for exactly the targets that have `targets/<t>/custom/` (booking, orders
//   and inventory since main's PR #14 moved projects' rules into its spec), and holds the Python counterparts of
//   `targets/<t>/custom/` (the same rules, laid out as in the Python app: `server/<module>_custom.py`).
test('the targets with custom-python/ are the targets with custom/, and each custom-python/ holds server/<module>_custom.py for each custom file', () => {
  const tsTargets = targetsWith('custom');
  const pyTargets = targetsWith('custom-python');
  assert.ok(tsTargets.length >= 1, 'fixture sanity: at least one target has custom/');
  assert.deepEqual(pyTargets, tsTargets, 'targets/<t>/custom-python/ should exist for exactly the targets that have targets/<t>/custom/');
  for (const t of tsTargets) {
    const ts = listFiles(join(REPO, 'targets', t, 'custom'));
    assert.ok(ts.length >= 1, `fixture sanity: targets/${t}/custom/ has files`);
    const dir = join(REPO, 'targets', t, 'custom-python');
    assert.ok(existsSync(dir), `targets/${t}/custom-python/ should exist`);
    const py = listFiles(dir, ['__pycache__']);
    for (const f of py) assert.match(f, /^server\/[a-z][a-z0-9_]*_custom\.py$/, `targets/${t}/custom-python/ should hold only server/<module>_custom.py; found ${f}`);
    const want = ts.map((f) => {
      const m = /^src\/server\/([a-z0-9-]+)\.custom\.ts$/.exec(f);
      assert.ok(m, `fixture sanity: ${f}`);
      return `server/${snake(m[1])}_custom.py`;
    }).sort();
    assert.deepEqual(py, want, `targets/${t}/custom-python/ should hold the Python counterpart of each file in targets/${t}/custom/`);
    for (const f of py) assert.ok(readFileSync(join(dir, f), 'utf8').trim().length > 0, `${t}/${f} should not be empty`);
  }
});

// - [ ] `node trial/accept-backend.mjs --backend python [<target> ...]` generates each target with
//   `--backend python` into `out/accept-backend-python/<t>/app/` (copying `custom-python/` first when the spec
//   declares hooks or actions), runs the layout check and the target's acceptance file, and prints the same
//   per-target and total lines as today; all 8 targets give `66 passed, 0 failed`.
test('accept-backend --backend python generates all 8 targets into out/accept-backend-python/<t>/app/ and they give 66 passed, 0 failed', LONG, async () => {
  const root = mutableCopy();
  const r = await run(process.execPath, ['trial/accept-backend.mjs', '--backend', 'python'], { cwd: root });
  for (const [t, n] of Object.entries(TARGET_COUNTS)) {
    const l = targetLine(r.stdout, t);
    assert.ok(l, `a line "${t}: <N> passed, <M> failed" should be printed; got:\n${tail(out(r))}`);
    assert.deepEqual([l.pass, l.fail], [n, 0], `${t} should give ${n} passed, 0 failed; got: ${l.line}`);
  }
  assert.equal(lastLine(r.stdout), '66 passed, 0 failed', `the last line should be the total; got:\n${tail(out(r))}`);
  assert.equal(r.status, 0);
  for (const t of Object.keys(TARGET_COUNTS)) {
    const app = join(root, 'out', 'accept-backend-python', t, 'app');
    assert.ok(isPythonApp(app), `out/accept-backend-python/${t}/app/ should be a Python app`);
    const lay = await run(process.execPath, [LAYOUT_CLI, app], { cwd: root });
    assert.equal(lay.status, 0, `${t}: the layout check should pass:\n${out(lay)}`);
    const target = readJson(join(root, 'targets', t, 'target.json'));
    const custom = join(root, 'targets', t, 'custom-python');
    if (existsSync(custom) && declaresCustom(join(root, target.spec))) {
      for (const f of listFiles(custom, ['__pycache__'])) {
        assert.equal(readFileSync(join(app, f), 'utf8'), readFileSync(join(custom, f), 'utf8'), `${t}: ${f} should be copied from custom-python/`);
      }
    }
  }
  assert.ok(!existsSync(join(root, 'out', 'accept-backend')) || readdirSync(join(root, 'out', 'accept-backend')).length === 0,
    'a python run should not build into the TypeScript run\'s out/accept-backend/');
});

test('accept-backend --backend python <target> runs only the named targets', LONG, async () => {
  const root = mutableCopy();
  const r = await run(process.execPath, ['trial/accept-backend.mjs', '--backend', 'python', 'booking'], { cwd: root });
  const l = targetLine(r.stdout, 'booking');
  assert.ok(l && l.pass === 11 && l.fail === 0, `booking should give 11 passed, 0 failed; got:\n${tail(out(r))}`);
  for (const t of Object.keys(TARGET_COUNTS).filter((x) => x !== 'booking')) assert.equal(targetLine(r.stdout, t), undefined, `${t} should not run`);
  assert.equal(lastLine(r.stdout), '11 passed, 0 failed');
  assert.equal(r.status, 0);
  assert.deepEqual(readdirSync(join(root, 'out', 'accept-backend-python')), ['booking']);
  const app = join(root, 'out', 'accept-backend-python', 'booking', 'app');
  assert.ok(isPythonApp(app));
  assert.equal(readFileSync(join(app, 'server', 'booking_custom.py'), 'utf8'), readFileSync(join(root, 'targets', 'booking', 'custom-python', 'server', 'booking_custom.py'), 'utf8'),
    'custom-python/ should be copied in first');
});
