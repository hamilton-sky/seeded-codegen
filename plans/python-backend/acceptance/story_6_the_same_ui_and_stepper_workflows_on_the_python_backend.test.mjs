// Story 6: The same UI and stepper workflows on the Python backend
// The kitchen spec (helpers.mjs, no hooks or actions) generated with --backend python --ui kitchen, once per file.
// Needs the network (pip install, npm install), Python 3.13, and for the accept-ui runs the stepper checkout and the
// browser (they take the cross-file stepper lock).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, posix } from 'node:path';
import {
  ENV, LONG, REPO, addTarget, appsFor, assertSameMultiset, dist, generate, generatedOnce, isPythonApp, kitchenSpec,
  lastLine, listFiles, mutableCopy, nonEmptyLines, out, pyTestFunctions, pytest, readJson, renderTs, run, sharedApp,
  startApp, tail, tempDir, testTitles, withStepperLock,
} from './helpers.mjs';

const UI = 'kitchen';
const uiApp = () => generatedOnce('ui-py', () => generate(kitchenSpec(), { ui: UI }));
const app = () => sharedApp('ui-py', uiApp);

/** The UI files a TypeScript --ui app has, as build writes them: path -> bytes. */
function tsUiFiles(spec, ui) {
  const files = renderTs(spec, ui);
  const pick = new Map();
  for (const [p, text] of files) {
    if (p.startsWith('src/web/') || p.startsWith('stepper-site/')) pick.set(p, Buffer.from(text));
  }
  for (const p of ['ui-pages.json', 'vite.config.ts', 'tsconfig.web.json', 'test/ui-components.test.ts', 'test/web-api.test.ts', 'test/web-cache.test.ts', 'test/web-form.test.ts', 'test/web-router.test.ts', 'test/web-store.test.ts']) {
    assert.ok(files.has(p), `fixture sanity: the TypeScript --ui app has ${p}`);
    pick.set(p, Buffer.from(files.get(p)));
  }
  const { PFU_TARBALL_NAME, REPO_PFU_TARBALL } = dist('web/vendor.js');
  pick.set(`vendor/${PFU_TARBALL_NAME}`, readFileSync(REPO_PFU_TARBALL));
  // The src/shared/*.ts and src/db/*.ts files the pages import their types and schemas from (and what those import).
  const queue = [...files.keys()].filter((p) => p.startsWith('src/web/'));
  const seen = new Set(queue);
  while (queue.length) {
    const p = queue.shift();
    for (const m of (files.get(p) ?? '').matchAll(/^\s*import\s[^'"]*?["'](\.{1,2}\/[^"']+)["']/gm)) {
      const target = posix.normalize(posix.join(posix.dirname(p), m[1]));
      if (!/^src\/(shared|db)\//.test(target) || seen.has(target)) continue;
      assert.ok(files.has(target), `fixture sanity: ${p} imports ${target}`);
      seen.add(target);
      queue.push(target);
      pick.set(target, Buffer.from(files.get(target)));
    }
  }
  return pick;
}

// - [ ] With `--backend python --ui <name>`, every UI file the TypeScript `--ui` app has under `src/web/`,
//   `stepper-site/` and `vendor/`, plus `ui-pages.json`, `vite.config.ts`, `tsconfig.web.json`,
//   `test/ui-components.test.ts`, `test/web-api.test.ts`, `test/web-cache.test.ts`, `test/web-form.test.ts`,
//   `test/web-router.test.ts` and `test/web-store.test.ts` (the last two came with main's PR #13), is
//   byte-equal to it, and so are the `src/shared/*.ts` and `src/db/*.ts` files the pages import their types and
//   schemas from. `test/app.test.ts` and `test/web-serve.test.ts` test the Express server and are not in the Python
//   app; two pytest files take their place.
test('every UI file of the TypeScript --ui app is byte-equal in the Python --ui app', LONG, async () => {
  const g = await uiApp();
  const want = tsUiFiles(kitchenSpec(), UI);
  assert.ok([...want.keys()].some((p) => p.startsWith('src/shared/')) && [...want.keys()].some((p) => p.startsWith('src/db/')), 'fixture sanity: the pages import src/shared and src/db files');
  for (const [p, bytes] of want) {
    assert.ok(existsSync(join(g.dir, p)), `${p} should be in the Python --ui app`);
    assert.ok(readFileSync(join(g.dir, p)).equals(bytes), `${p} should be byte-equal to the TypeScript --ui app's`);
  }
  const extraWeb = listFiles(join(g.dir, 'src', 'web')).map((p) => `src/web/${p}`).filter((p) => !want.has(p));
  assert.deepEqual(extraWeb, [], 'src/web/ should hold exactly the TypeScript --ui app\'s files');
  const extraSite = listFiles(join(g.dir, 'stepper-site'), ['__pycache__']).map((p) => `stepper-site/${p}`).filter((p) => !want.has(p));
  assert.deepEqual(extraSite, [], 'stepper-site/ should hold exactly the TypeScript --ui app\'s files');
  for (const p of ['test/app.test.ts', 'test/web-serve.test.ts']) {
    assert.ok(!existsSync(join(g.dir, p)), `${p} tests or serves the Express server and should not be in the Python app`);
  }
  for (const p of ['tests/test_app.py', 'tests/test_web.py']) assert.ok(existsSync(join(g.dir, p)), `${p} should take the Express tests' place`);
  assert.ok(isPythonApp(g.dir));
});

// - [ ] With `--ui`, the gate adds `npm install`, `tsc (web)`, `vite build` and `web tests` (the `node --test` run of
//   the app's `test/*.test.ts`) before `pytest`, each named in `GATE FAILED (<step>):` when it fails, and the `ok:`
//   line names the UI as the TypeScript one does (`UI "<name>" built`).
test('with --ui the ok: line names the UI: UI "<name>" built; the UI is built and its web tests pass', LONG, async () => {
  const g = await uiApp();
  const oks = nonEmptyLines(g.stdout).filter((l) => l.startsWith('ok: '));
  assert.equal(oks.length, 1, g.stdout);
  assert.ok(oks[0].includes(`UI "${UI}" built`), `the ok line should name the UI; got: ${oks[0]}`);
  assert.ok(oks[0].includes('Python'), `the ok line should say Python; got: ${oks[0]}`);
  assert.ok(existsSync(join(g.dir, 'node_modules')), 'npm install should have run');
  assert.ok(existsSync(join(g.dir, 'dist', 'web', 'index.html')), 'vite build should have written dist/web/index.html');
  const { NODE_TEST_CONTEXT: _c, ...env } = ENV;
  const web = await run(process.execPath, ['--test', 'test/ui-components.test.ts', 'test/web-api.test.ts', 'test/web-cache.test.ts', 'test/web-form.test.ts', 'test/web-router.test.ts', 'test/web-store.test.ts'], { cwd: g.dir, env });
  assert.equal(web.status, 0, `the app's web tests should pass:\n${tail(out(web))}`);
});

async function uiGateFails(step, { files = {}, env } = {}) {
  const g = await generate(kitchenSpec(), { ui: UI, files, env, expect: null });
  assert.equal(g.status, 3, `a failing ${step} step should exit 3; got ${g.status}\n${tail(out(g))}`);
  assert.ok(g.stderr.includes(`GATE FAILED (${step}):`), `stderr should hold "GATE FAILED (${step}):"; got:\n${tail(g.stderr)}`);
  return g;
}

test('a failing npm install is GATE FAILED (npm install):', LONG, async () => {
  await uiGateFails('npm install', {
    env: { ...ENV, npm_config_registry: 'http://127.0.0.1:9/', npm_config_cache: tempDir('pb-empty-npm-cache-'), npm_config_fetch_retries: '0', npm_config_fetch_timeout: '3000', npm_config_offline: 'false' },
  });
});

test('a failing tsc (web) is GATE FAILED (tsc (web)):', LONG, async () => {
  await uiGateFails('tsc (web)', { files: { 'src/web/zz-acceptance-broken.ts': 'export const broken: number = "not a number";\n' } });
});

test('a failing vite build is GATE FAILED (vite build):', LONG, async () => {
  // vite.config.ts is the person's (.codegen-keep), and theirs does not load.
  await uiGateFails('vite build', { files: { '.codegen-keep': 'vite.config.ts\n', 'vite.config.ts': 'throw new Error("acceptance: this vite config is broken on purpose");\nexport default {};\n' } });
});

test('a failing web test is GATE FAILED (web tests):', LONG, async () => {
  await uiGateFails('web tests', { files: { 'test/zz-acceptance-fails.test.ts': 'import { test } from "node:test";\n\ntest("fails on purpose", () => {\n  throw new Error("acceptance: this web test fails on purpose");\n});\n' } });
});

// - [ ] With `--ui` on both backends and a spec without hooks or actions: the set of docstrings of the `test_*`
//   functions in the Python app's `tests/test_app.py` equals, word for word, the set of `test(...)` titles in the
//   TypeScript app's `test/app.test.ts`; and the Python app's `tests/test_web.py` (only in a `--ui` app) has one
//   `test_*` function per `test(...)` title in `web-runtime/test/web-serve.test.ts`, its docstring that title word
//   for word. All of them pass in the gate.
test('with --ui, tests/test_app.py docstrings are the TypeScript --ui app.test.ts titles, word for word', LONG, async () => {
  const g = await uiApp();
  const titles = testTitles(renderTs(kitchenSpec(), UI).get('test/app.test.ts'));
  const fns = pyTestFunctions(join(g.dir, 'tests', 'test_app.py'));
  assertSameMultiset(fns.map(([, d]) => d), titles, 'tests/test_app.py docstrings should be the titles of the TypeScript --ui test/app.test.ts');
});

test('tests/test_web.py has one test per web-serve.test.ts title, its docstring that title; only in a --ui app', LONG, async () => {
  const g = await uiApp();
  const titles = testTitles(readFileSync(join(REPO, 'web-runtime', 'test', 'web-serve.test.ts'), 'utf8'));
  const fns = pyTestFunctions(join(g.dir, 'tests', 'test_web.py'));
  assertSameMultiset(fns.map(([, d]) => d), titles, 'tests/test_web.py docstrings should be the titles of web-runtime/test/web-serve.test.ts');
  const plain = await generate(kitchenSpec());
  assert.ok(!existsSync(join(plain.dir, 'tests', 'test_web.py')), 'an app without --ui has no tests/test_web.py');
});

test('all of them pass: pytest reports no failure and no skip for tests/test_app.py and tests/test_web.py', LONG, async () => {
  const g = await uiApp();
  for (const f of ['tests/test_app.py', 'tests/test_web.py']) {
    const count = pyTestFunctions(join(g.dir, f)).length;
    const r = await pytest(g.dir, f);
    assert.equal(r.status, 0, `${f} should pass:\n${tail(out(r))}`);
    assert.equal(r.passed, count, `${f}: all ${count} should pass; summary: ${r.summary}`);
    assert.deepEqual([r.failed, r.errors, r.skipped, r.xfailed, r.xpassed], [0, 0, 0, 0, 0], `${f}: no failure and no skip; summary: ${r.summary}`);
  }
});

// - [ ] `GET /` redirects to `/ui/`; `/ui/` serves the built UI (`dist/web`); a GET for a client route with no file
//   extension gets `index.html`; a missing asset, a path that tries to leave `dist/web`, and everything when the UI
//   is not built are the JSON 404.
test('GET / redirects to /ui/; /ui/ serves dist/web; a client route gets index.html', LONG, async () => {
  const g = await uiApp();
  const a = await app();
  const root = await a.raw('GET', '/');
  assert.ok(root.status >= 300 && root.status < 400, `GET / should redirect; got ${root.status}`);
  assert.equal(new URL(root.headers.location, a.base).pathname, '/ui/', `GET / should redirect to /ui/; got ${root.headers.location}`);
  const index = readFileSync(join(g.dir, 'dist', 'web', 'index.html'), 'utf8');
  const ui = await a.raw('GET', '/ui/');
  assert.equal(ui.status, 200);
  assert.match(ui.contentType, /text\/html/);
  assert.equal(ui.text, index, '/ui/ should be dist/web/index.html');
  for (const route of ['/ui/teams', '/ui/teams/new', '/ui/players/some-id']) {
    const r = await a.raw('GET', route);
    assert.equal(r.status, 200, `${route}: ${r.status}`);
    assert.equal(r.text, index, `${route} is a client route and should get index.html`);
  }
  const assets = readdirSync(join(g.dir, 'dist', 'web', 'assets'));
  assert.ok(assets.length >= 1);
  const asset = await a.raw('GET', `/ui/assets/${assets[0]}`);
  assert.equal(asset.status, 200);
  assert.equal(asset.text, readFileSync(join(g.dir, 'dist', 'web', 'assets', assets[0]), 'utf8'), 'a built asset is served as is');
  const api = await a.call('GET', '/teams');
  assert.equal(api.status, 200);
  assert.ok(Array.isArray(api.body), 'the API still answers JSON beside the UI');
});

test('a missing asset and a path that tries to leave dist/web are the JSON 404', LONG, async () => {
  const a = await app();
  for (const path of ['/ui/assets/zz-missing.js', '/ui/zz-missing.css', '/ui/../package.json', '/ui/%2e%2e/package.json', '/ui/..%2fpackage.json',
    '/ui/%2e%2e%2fpackage.json', '/ui/assets/../../package.json', '/ui/..%2f..%2fserver%2fapp.py', '/ui/%2e%2e/%2e%2e/requirements.txt']) {
    const r = await a.raw('GET', path);
    assert.equal(r.status, 404, `GET ${path} should be 404; got ${r.status} ${r.text.slice(0, 200)}`);
    assert.deepEqual(r.body, { error: 'not found' }, `GET ${path} should be the JSON 404; got ${r.text.slice(0, 200)}`);
  }
});

test('everything under /ui is the JSON 404 when the UI is not built', LONG, async () => {
  const g = await uiApp();
  const copy = join(tempDir('pb-unbuilt-'), 'app');
  const cp = spawnSync('cp', ['-a', g.dir, copy]);
  assert.equal(cp.status, 0, String(cp.stderr));
  rmSync(join(copy, 'dist', 'web'), { recursive: true, force: true });
  const a = await startApp(copy);
  try {
    for (const path of ['/ui/', '/ui/teams', '/ui/index.html', '/ui/assets/x.js']) {
      const r = await a.raw('GET', path);
      assert.equal(r.status, 404, `GET ${path} with no build should be 404; got ${r.status}`);
      assert.deepEqual(r.body, { error: 'not found' }, `GET ${path} should be the JSON 404`);
    }
    assert.equal((await a.call('GET', '/teams')).status, 200, 'the API still works');
  } finally { await a.stop(); }
});

// - [ ] `node trial/accept-ui.mjs --backend python [<target> ...]` builds each target with `--backend python --ui
//   <t>` into `out/accept-ui-python/<t>/app/` (copying `custom-python/` first), runs `targets/<t>/workflows/*.json`
//   and takes the screenshots into `out/screenshots-python/<t>/`; it prints the same lines as today and the last
//   line starts `accept:ui: 9 workflows passed, 0 failed`. Without `--backend`, a target's `target.json` `backend`
//   decides, as for `accept-backend.mjs` (Story 1), and any other value is that target's error line;
//   `--backend <other>` exits 1 naming the two backends before anything is built.
const workflowCount = (t) => readdirSync(join(REPO, 'targets', t, 'workflows')).filter((f) => f.endsWith('.json')).length;

test('accept-ui --backend python <target> builds into out/accept-ui-python/<t>/app/, runs the workflows and screenshots into out/screenshots-python/<t>/', LONG, async () => {
  const root = mutableCopy();
  const r = await withStepperLock(() => run(process.execPath, ['trial/accept-ui.mjs', '--backend', 'python', 'booking'], { cwd: root }));
  const n = workflowCount('booking');
  assert.ok(lastLine(r.stdout).startsWith(`accept:ui: ${n} workflows passed, 0 failed`), `the last line should start "accept:ui: ${n} workflows passed, 0 failed"; got:\n${tail(out(r))}`);
  assert.ok(nonEmptyLines(r.stdout).some((l) => l.startsWith(`booking: ${n} workflows passed, 0 failed`)), `the target line should be printed as today:\n${tail(out(r))}`);
  assert.equal(r.status, 0);
  const app = join(root, 'out', 'accept-ui-python', 'booking', 'app');
  assert.ok(isPythonApp(app), 'out/accept-ui-python/booking/app/ should be a Python app');
  assert.equal(readFileSync(join(app, 'server', 'booking_custom.py'), 'utf8'), readFileSync(join(root, 'targets', 'booking', 'custom-python', 'server', 'booking_custom.py'), 'utf8'),
    'custom-python/ should be copied in first');
  const shots = join(root, 'out', 'screenshots-python', 'booking');
  const pages = readJson(join(app, 'ui-pages.json')).pages;
  const want = pages.flatMap((p) => ['light', 'dark'].map((theme) => `${p.resource}-${p.page}-${theme}.png`)).sort();
  assert.deepEqual(readdirSync(shots).filter((f) => f.endsWith('.png')).sort(), want, 'every page should be screenshot in light and dark into out/screenshots-python/booking/');
});

test('accept-ui without --backend lets target.json "backend" decide; any other value is that target\'s error line', LONG, async () => {
  const root = mutableCopy();
  const todo = readJson(join(root, 'targets', 'todo', 'target.json'));
  addTarget(root, 'todo', { ...todo, backend: 'python' });
  const r = await withStepperLock(() => run(process.execPath, ['trial/accept-ui.mjs', 'todo'], { cwd: root }));
  const n = workflowCount('todo');
  assert.ok(lastLine(r.stdout).startsWith(`accept:ui: ${n} workflows passed, 0 failed`), tail(out(r)));
  const apps = appsFor(root, 'accept-ui', 'todo');
  assert.ok(apps.length === 1 && isPythonApp(apps[0]), `"backend": "python" should build todo as a Python app; found: ${apps.join(', ')}`);

  const bad = mutableCopy();
  addTarget(bad, 'todo', { ...todo, backend: 'ruby' });
  const b = await withStepperLock(() => run(process.execPath, ['trial/accept-ui.mjs', 'todo'], { cwd: bad }));
  assert.ok(nonEmptyLines(b.stdout).some((l) => l.endsWith('todo/target.json: "backend" must be "typescript" or "python"')),
    `the error line should read <file>: "backend" must be "typescript" or "python"; got:\n${tail(out(b))}`);
  assert.ok(lastLine(b.stdout).startsWith(`accept:ui: 0 workflows passed, ${n} failed`), `the target should be counted as failed; got:\n${tail(out(b))}`);
  assert.notEqual(b.status, 0);
});

test('accept-ui --backend <other> exits 1 naming the two backends before anything is built', LONG, async () => {
  const root = mutableCopy();
  const r = await withStepperLock(() => run(process.execPath, ['trial/accept-ui.mjs', '--backend', 'ruby', 'todo'], { cwd: root }));
  assert.equal(r.status, 1, tail(out(r)));
  assert.ok(out(r).includes('typescript') && out(r).includes('python'), `the message should name the two backends; got:\n${out(r)}`);
  assert.ok(!existsSync(join(root, 'out')) || listFiles(join(root, 'out')).length === 0, 'nothing should be built');
});
