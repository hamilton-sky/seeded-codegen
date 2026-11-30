// Story 1: Generate a whole app and open it on one port
// Needs network: the CLI runs `npm install` in every generated app.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  CLI, FIXTURES, LONG, PFU_NAME, REPO_TARBALL, RESERVED, TODOS_SPEC, assertJsonError, assertPhase1Files, generatePlain, listFiles,
  out, readJson, run, runCli, sha256, startApp, tempDir, uiApp, ENV,
} from './helpers.mjs';

const todoApp = () => uiApp(TODOS_SPEC, 'todo');

// - [ ] `node dist/backend/build.js <spec.json> <outDir> --ui <name>` exits 0 and prints a line starting
//       `ok:`; without `--ui` it behaves exactly as before (same files, same output).
test('--ui <name> exits 0, prints a line starting "ok:" and writes the backend, the UI and the stepper site', LONG, async () => {
  const g = await todoApp();
  assert.ok(g.stdout.split('\n').some((l) => l.startsWith('ok:')), `stdout should hold a line starting "ok:"; got:\n${g.stdout}`);
  for (const f of ['src/server/app.ts', 'src/shared/todo.ts', 'src/web', `vendor/${PFU_NAME}`, 'ui-pages.json', 'stepper-site']) {
    assert.ok(existsSync(join(g.dir, f)), `the --ui app should hold ${f}`);
  }
});

test('without --ui the CLI writes exactly the Phase 1 files and prints the Phase 1 ok line', LONG, async () => {
  const withUi = await todoApp();
  assert.ok(existsSync(join(withUi.dir, 'src', 'web')), 'with --ui the app should hold src/web/');
  const plain = await generatePlain(TODOS_SPEC);
  assertPhase1Files(plain.dir, 'todos');
  assert.equal(plain.stdout.trim(), `ok: 1 resources, strict tsc clean, generated tests passed -> ${plain.dir}`);
});

// - [ ] The CLI gate runs, in the app: `npm install`, drizzle-kit, strict `tsc` for the server and for the
//       web code, `vite build`, and the generated tests; any failure prints `GATE FAILED (<step>)` and exits 3.
test('the gate installed the app, wrote migrations, type-checked server and web code strictly, built the UI and ran the tests', LONG, async () => {
  const { dir } = await todoApp();
  assert.ok(existsSync(join(dir, 'node_modules', 'panel-frame-ui', 'package.json')), 'npm install should have installed panel-frame-ui');
  assert.ok(existsSync(join(dir, 'node_modules', 'react', 'package.json')), 'npm install should have installed react');
  assert.ok(existsSync(join(dir, 'drizzle')), 'drizzle-kit should have written drizzle/');
  assert.equal(readJson(join(dir, 'tsconfig.json')).compilerOptions?.strict, true, 'tsconfig.json should be strict');
  assert.ok(existsSync(join(dir, 'tsconfig.web.json')), 'the app should have tsconfig.web.json for the web code');
  const webTs = readFileSync(join(dir, 'tsconfig.web.json'), 'utf8');
  assert.match(webTs, /"strict"\s*:\s*true/, 'tsconfig.web.json should be strict');
  assert.ok(existsSync(join(dir, 'dist', 'web', 'index.html')), 'vite build should have written dist/web/index.html');
  const tc = await run('npm', ['run', 'typecheck'], { cwd: dir });
  assert.equal(tc.status, 0, `npm run typecheck (both tsconfigs) should pass in the app:\n${out(tc)}`);
  const t = await run(process.execPath, ['--test', 'test/**/*.test.ts'], { cwd: dir });
  assert.equal(t.status, 0, `the generated tests should pass in the app:\n${out(t)}`);
});

test('a failing gate step with --ui prints "GATE FAILED (<step>)" and exits 3, after the UI was written', LONG, async () => {
  const dir = join(tempDir(), 'app');
  const env = {
    ...ENV,
    npm_config_registry: 'http://127.0.0.1:9/',
    npm_config_cache: tempDir('ui-empty-cache-'),
    npm_config_offline: 'false',
    npm_config_fetch_retries: '0',
    npm_config_fetch_timeout: '3000',
  };
  const r = await runCli([TODOS_SPEC, dir, '--ui', 'todo'], { env });
  assert.ok(existsSync(join(dir, 'src', 'web')), 'the CLI should write the UI (src/web/) before it gates the app');
  assert.equal(r.status, 3, `the CLI should exit 3 when npm install fails; got ${r.status}\n${out(r)}`);
  assert.match(out(r), /GATE FAILED \(npm install\)/);
});

// - [ ] After `npm start` (with `PORT`), `GET /ui/` answers 200 with an HTML page, `GET /` redirects to
//       `/ui/`, and every API route answers exactly as in a backend-only app (for example `GET /todos` → 200 `[]`).
test('after npm start, GET /ui/ is an HTML page, GET / redirects to /ui/, and the API answers as before', LONG, async () => {
  const { dir } = await todoApp();
  const app = await startApp(dir);
  try {
    const ui = await app.call('GET', '/ui/');
    assert.equal(ui.status, 200, `GET /ui/ should answer 200; got ${ui.status} ${ui.text.slice(0, 200)}`);
    assert.match(ui.contentType, /text\/html/);
    assert.match(ui.text, /<html/i);
    const root = await app.call('GET', '/');
    assert.equal(root.status, 302, `GET / should redirect; got ${root.status}`);
    assert.equal(root.headers.get('location'), '/ui/');
    const list = await app.call('GET', '/todos');
    assert.equal(list.status, 200);
    assert.deepEqual(list.body, []);
    const created = await app.call('POST', '/todos', { title: 'Buy milk' });
    assert.equal(created.status, 201);
    assert.equal(created.body.title, 'Buy milk');
    assert.equal(created.body.completed, false);
    assert.equal((await app.call('GET', `/todos/${created.body.id}`)).body.title, 'Buy milk');
    assertJsonError(await app.call('POST', '/todos', { title: '' }), 400, 'POST /todos with a blank title');
    assertJsonError(await app.call('GET', '/todos/no-such-id'), 404, 'GET /todos/<unknown id>');
    assertJsonError(await app.call('GET', '/no-such-route'), 404, 'GET /no-such-route');
    assert.equal((await app.call('DELETE', `/todos/${created.body.id}`)).status, 204);
  } finally { app.stop(); }
});

// - [ ] A client route such as `GET /ui/todos/new` answers the same HTML page; a missing asset such as
//       `GET /ui/assets/nope.js` answers 404 JSON `{"error": ...}`; a path that tries to leave the build
//       folder (`/ui/..%2fpackage.json`, `/ui/%2e%2e/package.json`) never returns a file outside it.
test('client routes answer the same HTML page as /ui/', LONG, async () => {
  const { dir } = await todoApp();
  const app = await startApp(dir);
  try {
    const index = await app.call('GET', '/ui/');
    assert.equal(index.status, 200);
    for (const path of ['/ui/todos', '/ui/todos/new', '/ui/todos/some-id', '/ui/todos/some-id/edit']) {
      const r = await app.call('GET', path);
      assert.equal(r.status, 200, `GET ${path} should answer 200; got ${r.status}`);
      assert.equal(r.text, index.text, `GET ${path} should answer the same HTML page as /ui/`);
    }
  } finally { app.stop(); }
});

test('a missing asset under /ui/assets/ answers 404 JSON {"error": ...}', LONG, async () => {
  const { dir } = await todoApp();
  const app = await startApp(dir);
  try {
    assert.equal((await app.call('GET', '/ui/')).status, 200, 'GET /ui/ should answer 200');
    assertJsonError(await app.call('GET', '/ui/assets/nope.js'), 404, 'GET /ui/assets/nope.js');
  } finally { app.stop(); }
});

test('a path that tries to leave the build folder never returns a file outside it', LONG, async () => {
  const { dir } = await todoApp();
  const app = await startApp(dir);
  try {
    assert.equal((await app.call('GET', '/ui/')).status, 200, 'GET /ui/ should answer 200');
    const pkg = readFileSync(join(dir, 'package.json'), 'utf8');
    for (const path of ['/ui/..%2fpackage.json', '/ui/%2e%2e/package.json']) {
      const r = await app.rawGet(path);
      assert.notEqual(r.text, pkg, `GET ${path} must not return the app's package.json`);
      assert.ok(!r.text.includes('"dependencies"'), `GET ${path} must not return a file outside dist/web; got ${r.status} ${r.text.slice(0, 200)}`);
    }
  } finally { app.stop(); }
});

// - [ ] The app installs panel-frame-ui from a tarball inside the app
//       (`<outDir>/vendor/panel-frame-ui-0.2.5-e7c7820.tgz`, `package.json` dependency
//       `file:vendor/panel-frame-ui-0.2.5-e7c7820.tgz`), not from a registry or a git URL. The CLI reads the
//       tarball from `vendor/panel-frame-ui/panel-frame-ui-0.2.5-e7c7820.tgz` in this repo, or from the file
//       named by the env var `PFU_TARBALL` when it is set, and refuses one whose sha256 is not the pinned one
//       (exit 2, a `- ` line naming the expected and the actual sha256, nothing written).
test('the app installs panel-frame-ui from the tarball the CLI copied into <outDir>/vendor/', LONG, async () => {
  const { dir } = await todoApp();
  assert.ok(existsSync(REPO_TARBALL), `the repo should hold ${REPO_TARBALL}`);
  const appTarball = join(dir, 'vendor', PFU_NAME);
  assert.ok(existsSync(appTarball), `the app should hold vendor/${PFU_NAME}`);
  assert.equal(sha256(readFileSync(appTarball)), sha256(readFileSync(REPO_TARBALL)), 'the app tarball should be the repo tarball');
  const pkg = readJson(join(dir, 'package.json'));
  assert.equal(pkg.dependencies?.['panel-frame-ui'], `file:vendor/${PFU_NAME}`);
  const lock = readFileSync(join(dir, 'package-lock.json'), 'utf8');
  const entry = readJson(join(dir, 'package-lock.json')).packages?.['node_modules/panel-frame-ui'];
  assert.ok(entry, 'package-lock.json should list node_modules/panel-frame-ui');
  assert.ok(!/^(https?:|git)/.test(entry.resolved ?? ''), `panel-frame-ui should not resolve to a registry or git URL; got ${entry.resolved}`);
  assert.ok(!/panel-frame-ui[^"]*\.git/.test(lock), 'panel-frame-ui should not come from a git URL');
});

test('PFU_TARBALL pointing at a changed copy: exit 2, a "- " line naming the expected and actual sha256, nothing written', LONG, async () => {
  assert.ok(existsSync(REPO_TARBALL), `the repo should hold ${REPO_TARBALL}`);
  const bytes = readFileSync(REPO_TARBALL);
  const pinned = sha256(bytes);
  bytes[Math.floor(bytes.length / 2)] ^= 0xff;
  const changed = join(tempDir(), PFU_NAME);
  writeFileSync(changed, bytes);
  const actual = sha256(bytes);
  const dir = join(tempDir(), 'app');
  const r = await runCli([TODOS_SPEC, dir, '--ui', 'todo'], { env: { ...ENV, PFU_TARBALL: changed } });
  assert.equal(r.status, 2, `the CLI should exit 2 for a changed tarball; got ${r.status}\n${out(r)}`);
  const line = out(r).split('\n').find((l) => l.startsWith('- ') && l.includes(pinned) && l.includes(actual));
  assert.ok(line, `a "- " line should name the expected (${pinned}) and the actual (${actual}) sha256; got:\n${out(r)}`);
  assert.equal(listFiles(dir).length, 0, 'nothing should be written for a changed tarball');
});

// - [ ] `--ui` with a name that is not `^[a-z][a-z0-9]*$`, or is a reserved stepper name (`shared`, `http`,
//       `db`, `mac`, `ti`, `pathly`, `openlibrary`, `saucedemo`, `phptravels`), exits 2 with a message; so does
//       a spec with a resource whose `path` is `ui`.
test('--ui with a name that is not ^[a-z][a-z0-9]*$ exits 2 with a message', LONG, async () => {
  assert.ok(existsSync(CLI));
  const bad = ['Todo', '1todo', 'to-do', 'to_do', 'todo app'];
  const results = await Promise.all(bad.map(async (name) => {
    const dir = join(tempDir(), 'app');
    return { name, dir, r: await runCli([TODOS_SPEC, dir, '--ui', name]) };
  }));
  for (const { name, dir, r } of results) {
    assert.equal(r.status, 2, `--ui ${JSON.stringify(name)} should exit 2; got ${r.status}\n${out(r).slice(-1000)}`);
    assert.ok(out(r).trim().length > 0, `--ui ${JSON.stringify(name)} should print a message`);
    assert.equal(listFiles(dir).length, 0, `--ui ${JSON.stringify(name)} should write nothing`);
  }
});

test('--ui with a reserved stepper name exits 2 with a message', LONG, async () => {
  const results = await Promise.all(RESERVED.map(async (name) => {
    const dir = join(tempDir(), 'app');
    return { name, dir, r: await runCli([TODOS_SPEC, dir, '--ui', name]) };
  }));
  for (const { name, dir, r } of results) {
    assert.equal(r.status, 2, `--ui ${name} should exit 2; got ${r.status}\n${out(r).slice(-1000)}`);
    assert.ok(out(r).includes(name), `the message should name ${name}; got:\n${out(r).slice(-1000)}`);
    assert.equal(listFiles(dir).length, 0, `--ui ${name} should write nothing`);
  }
});

test('--ui with a spec that has a resource whose path is "ui" exits 2 with a message', LONG, async () => {
  const dir = join(tempDir(), 'app');
  const r = await runCli([join(FIXTURES, 'ui-path.spec.json'), dir, '--ui', 'pages']);
  assert.equal(r.status, 2, `the CLI should exit 2; got ${r.status}\n${out(r).slice(-1000)}`);
  assert.match(out(r), /^- .*\bui\b/m, `a "- " line should name the path ui; got:\n${out(r)}`);
  assert.equal(listFiles(dir).length, 0, 'nothing should be written');
});
