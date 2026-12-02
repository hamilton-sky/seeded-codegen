// Story 1: Generate a Python backend with one flag
// Needs the network (pip install, npm install) and Python 3.13 (python3.12 for the older-interpreter case).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ENV, LONG, REPO, USAGE, addTarget, appsFor, baselineDist, changedSinceStart, generate, isPythonApp, isTsApp, kitchenPy,
  kitchenSpec, listFiles, mutableCopy, nonEmptyLines, notesSpec, out, run, runCli, specFile, startAndWaitForExit,
  startApp, targetLine, tempDir, dashLines, tail,
} from './helpers.mjs';

const TOOL_OUTPUT = ['node_modules', 'package-lock.json', 'drizzle', '.venv', '__pycache__', '.mypy_cache', '.ruff_cache', '.pytest_cache'];

// - [ ] `node dist/backend/build.js <spec.json> <outDir> --backend python` writes the Python app, gates it and
//   prints one line starting `ok: ` that names the resource count and says `Python`, then exits 0.
test('--backend python writes the Python app, gates it, prints one "ok: " line naming the resource count and Python, exits 0', LONG, async () => {
  const g = await kitchenPy();
  assert.equal(g.status, 0);
  const oks = nonEmptyLines(g.stdout).filter((l) => l.startsWith('ok: '));
  assert.equal(oks.length, 1, `exactly one line should start with "ok: "; got:\n${g.stdout}`);
  assert.match(oks[0], /^ok: 5 resources\b/, `the ok line should name the 5 resources; got: ${oks[0]}`);
  assert.ok(oks[0].includes('Python'), `the ok line should say Python; got: ${oks[0]}`);
  assert.ok(isPythonApp(g.dir), `a Python app (requirements.txt, server/app.py, package.json, no drizzle.config.ts) should be written in ${g.dir}`);
  for (const f of ['pyproject.toml', 'alembic.ini', 'migrations/env.py', 'server/__init__.py', 'server/main.py', 'tests/test_app.py']) {
    assert.ok(existsSync(join(g.dir, f)), `the Python app should hold ${f}`);
  }
  assert.ok(existsSync(join(g.dir, '.venv', 'bin', 'python')), 'the gate should have made the app its .venv');
});

// - [ ] `--backend typescript` and no `--backend` at all both write exactly what `build` writes today
//   (`src/render-golden.test.ts` still passes unchanged).
test('--backend typescript and no --backend both write exactly what build writes today', LONG, async () => {
  const spec = kitchenSpec();
  const explicit = await generate(spec, { backend: 'typescript' });
  const implicit = await generate(spec, { backend: null });
  assert.ok(isTsApp(explicit.dir), '--backend typescript should write the TypeScript app');
  const files = listFiles(implicit.dir, TOOL_OUTPUT);
  assert.deepEqual(listFiles(explicit.dir, TOOL_OUTPUT), files, '--backend typescript and no --backend should write the same files');
  for (const f of files) {
    assert.equal(readFileSync(join(explicit.dir, f), 'utf8'), readFileSync(join(implicit.dir, f), 'utf8'), `${f} should be the same either way`);
  }
  // What build wrote before this feature: the start commit's renderBackend.
  const before = baselineDist('backend/render.js').renderBackend(baselineDist('http/generate.js').buildApiModel(spec));
  const generated = files.filter((f) => f !== '.codegen-manifest.json');
  assert.deepEqual(generated, [...before.keys()].sort(), 'the TypeScript app should hold exactly the files build wrote at the start commit');
  for (const [p, text] of before) assert.equal(readFileSync(join(explicit.dir, p), 'utf8'), text, `${p} should be byte-equal to what build wrote at the start commit`);
  assert.deepEqual(changedSinceStart('src/render-golden.test.ts', 'src/render-golden.test.json'), [], 'src/render-golden.test.ts and its golden file should be unchanged');
});

// - [ ] `--backend` with any other value, or given twice, exits 1 with the usage line, which now reads
//   `usage: build <spec.json> <outDir> [--ui <name>] [--backend typescript|python] [--force]`.
test('--backend with any other value, or given twice, exits 1 with the new usage line', LONG, async () => {
  const spec = specFile(kitchenSpec());
  const cases = [
    ['--backend', 'ruby'],
    ['--backend', 'Python'],
    ['--backend', ''],
    ['--backend'],
    ['--backend', 'python', '--backend', 'python'],
    ['--backend', 'typescript', '--backend', 'python'],
  ];
  for (const extra of cases) {
    const dir = join(tempDir(), 'app');
    const r = await runCli([spec, dir, ...extra]);
    assert.equal(r.status, 1, `build ${extra.join(' ')} should exit 1; got ${r.status}\n${tail(out(r))}`);
    assert.ok(nonEmptyLines(out(r)).includes(USAGE), `build ${extra.join(' ')} should print the usage line\n${USAGE}\ngot:\n${out(r)}`);
    assert.equal(existsSync(dir), false, `build ${extra.join(' ')} should write nothing`);
  }
  const none = await runCli([]);
  assert.equal(none.status, 1);
  assert.ok(nonEmptyLines(out(none)).includes(USAGE), `with no arguments the usage line should read\n${USAGE}\ngot:\n${out(none)}`);
});

// - [ ] An invalid spec exits 2 with the same `- ` lines as today and writes nothing, whatever the backend.
test('an invalid spec exits 2 with the same "- " lines as today and writes nothing, whatever the backend', LONG, async () => {
  const invalid = specFile({ resources: [{ name: 'Thing', path: 'things', fields: [], refs: [], operations: ['list'], filters: [], counters: [] }] });
  const notJson = join(tempDir(), 'broken.spec.json');
  writeFileSync(notJson, '{ "resources": [');
  for (const spec of [invalid, notJson]) {
    const today = await runCli([spec, join(tempDir(), 'app')]);
    assert.equal(today.status, 2, `fixture sanity: build without --backend should exit 2 today\n${out(today)}`);
    assert.ok(dashLines(today).length >= 1);
    for (const backend of ['python', 'typescript']) {
      const dir = join(tempDir(), 'app');
      const r = await runCli([spec, dir, '--backend', backend]);
      assert.equal(r.status, 2, `--backend ${backend} with an invalid spec should exit 2; got ${r.status}\n${out(r)}`);
      assert.deepEqual(dashLines(r), dashLines(today), `--backend ${backend} should print the same "- " lines as today`);
      assert.ok(!existsSync(dir) || listFiles(dir).length === 0, `--backend ${backend} should write nothing for an invalid spec`);
    }
  }
});

// - [ ] A failing gate step prints `GATE FAILED (<step>):` with the step's output and exits 3; the Python steps are
//   `python venv`, `pip install`, `alembic`, `ruff`, `mypy` and `pytest` (the `--ui` steps are Story 6).
const hookSpec = () => notesSpec({ tag: false, actions: null });
const NOTE_HEADER = '"""Hooks for Note, written by hand for the acceptance tests."""\n\n';
const noteCustom = (body, { os = false, httpError = false } = {}) => `${NOTE_HEADER}${os ? 'import os\n\n' : ''}from server.hooks import HookContext
${httpError ? 'from server.http import HttpError\n' : ''}from server.models.note import CreateNote


def before_create(input: CreateNote, ctx: HookContext) -> CreateNote:
    """Before the insert."""
    _ = ctx
${body}
`;

async function gateFails(step, opts, mustMention = []) {
  const g = await generate(opts.spec ?? kitchenSpec(), { expect: null, files: opts.files, env: opts.env });
  assert.equal(g.status, 3, `a failing ${step} step should exit 3; got ${g.status}\n${tail(out(g))}`);
  assert.ok(g.stderr.includes(`GATE FAILED (${step}):`), `stderr should hold "GATE FAILED (${step}):"; got:\n${tail(g.stderr)}`);
  const after = g.stderr.slice(g.stderr.indexOf(`GATE FAILED (${step}):`));
  for (const m of mustMention) assert.ok(after.includes(m), `the ${step} failure should carry the step's output, mentioning ${JSON.stringify(m)}; got:\n${tail(after)}`);
  assert.ok(!nonEmptyLines(g.stdout).some((l) => l.startsWith('ok: ')), 'no ok: line should be printed when the gate fails');
  return g;
}

test('a failing python venv step prints GATE FAILED (python venv): and exits 3', LONG, async () => {
  await gateFails('python venv', { env: { ...ENV, CODEGEN_PYTHON: '/nonexistent/acceptance/python3.13' } }, ['/nonexistent/acceptance/python3.13']);
});

test('a failing pip install step prints GATE FAILED (pip install): and exits 3', LONG, async () => {
  const env = {
    ...ENV,
    PIP_INDEX_URL: 'http://127.0.0.1:9/simple', PIP_EXTRA_INDEX_URL: '', PIP_FIND_LINKS: '',
    PIP_NO_CACHE_DIR: '1', PIP_RETRIES: '0', PIP_TIMEOUT: '3', PIP_CONFIG_FILE: '/dev/null',
    UV_INDEX_URL: 'http://127.0.0.1:9/simple', UV_NO_CACHE: '1', UV_OFFLINE: '1',
  };
  await gateFails('pip install', { env });
});

test('a failing alembic step prints GATE FAILED (alembic): and exits 3', LONG, async () => {
  // A revision file the person (or a broken tool run) left in migrations/versions/, the gate's tool output folder.
  await gateFails('alembic', { files: { 'migrations/versions/zz_acceptance_broken.py': 'raise RuntimeError("acceptance: a broken revision")\n' } });
});

test('a failing ruff step prints GATE FAILED (ruff): and exits 3', LONG, async () => {
  await gateFails('ruff', { spec: hookSpec(), files: { 'server/note_custom.py': noteCustom('    return input', { os: true }) } }, ['note_custom.py']);
});

test('a failing mypy step prints GATE FAILED (mypy): and exits 3', LONG, async () => {
  const body = '    wrong: int = input.text  # a str where an int is declared\n    return CreateNote.model_validate({"text": str(wrong), "stars": 0})';
  await gateFails('mypy', { spec: hookSpec(), files: { 'server/note_custom.py': noteCustom(body) } }, ['note_custom.py']);
});

test('a failing pytest step prints GATE FAILED (pytest): and exits 3', LONG, async () => {
  const body = '    raise HttpError(409, f"refused by the acceptance tests: {input.text}")';
  await gateFails('pytest', { spec: hookSpec(), files: { 'server/note_custom.py': noteCustom(body, { httpError: true }) } });
});

// - [ ] The app starts with `npm start` in its folder (...), listening on `PORT`; a `PORT` that is not a whole
//   number from 0 to 65535 makes it exit 1 with the message the TypeScript app prints.
test('the app starts with npm start, listening on PORT', LONG, async () => {
  const g = await kitchenPy();
  const app = await startApp(g.dir);
  try {
    const r = await app.call('GET', '/teams');
    assert.equal(r.status, 200, `GET /teams on PORT ${app.port} should answer 200; got ${r.status} ${r.text}`);
    assert.deepEqual(r.body, []);
  } finally { await app.stop(); }
});

test('a PORT that is not a whole number from 0 to 65535 makes it exit 1 with the TypeScript app\'s message', LONG, async () => {
  const g = await kitchenPy();
  for (const port of ['abc', '65536', '-1', '1.5', '0x10', '80a']) {
    const r = await startAndWaitForExit(g.dir, { PORT: port });
    assert.equal(r.timedOut, false, `PORT=${port}: the app should exit, not listen\n${r.log}`);
    assert.equal(r.status, 1, `PORT=${port}: npm start should exit 1; got ${r.status}\n${r.log}`);
    // backend-runtime/main.ts: console.error(`PORT must be a whole number from 0 to 65535; got "${rawPort}"`)
    assert.ok(r.log.includes(`PORT must be a whole number from 0 to 65535; got "${port}"`), `PORT=${port}: the message should be the TypeScript app's; got:\n${r.log}`);
  }
});

// - [ ] A `target.json` may hold `"backend": "python"` or `"backend": "typescript"`; `trial/accept-backend.mjs`
//   builds that target with it unless `--backend` is given, which wins for every target. A target with no `backend`
//   key is TypeScript, so every shipped target behaves as today. Any other value is that target's error line
//   (`<file>: "backend" must be "typescript" or "python"`), counted as failed, and the other targets still run.
const todoTarget = (backend) => ({ spec: 'examples/http/todos.spec.json', acceptance: 'trial/acceptance/01-todos.test.mjs', ...(backend ? { backend } : {}) });

test('target.json "backend" decides the backend; a target without it is TypeScript', LONG, async () => {
  const root = mutableCopy();
  addTarget(root, 'zz-py', todoTarget('python'));
  addTarget(root, 'zz-ts', todoTarget('typescript'));
  const r = await run(process.execPath, ['trial/accept-backend.mjs', 'zz-py', 'zz-ts', 'todo'], { cwd: root });
  for (const t of ['zz-py', 'zz-ts', 'todo']) {
    const l = targetLine(r.stdout, t);
    assert.ok(l, `a line for ${t} should be printed; got:\n${tail(out(r))}`);
    assert.deepEqual([l.pass, l.fail], [6, 0], `${t} should pass the todo acceptance file; got: ${l.line}\n${tail(out(r))}`);
  }
  assert.equal(r.status, 0, tail(out(r)));
  const py = appsFor(root, 'accept-backend', 'zz-py');
  assert.ok(py.length === 1 && isPythonApp(py[0]), `zz-py ("backend": "python") should be built as a Python app; found: ${py.join(', ')}`);
  for (const t of ['zz-ts', 'todo']) {
    const ts = appsFor(root, 'accept-backend', t);
    assert.ok(ts.length === 1 && isTsApp(ts[0]), `${t} should be built as a TypeScript app; found: ${ts.join(', ')}`);
  }
});

test('--backend given to accept-backend wins over target.json for every target', LONG, async () => {
  const root = mutableCopy();
  addTarget(root, 'zz-py', todoTarget('python'));
  const r = await run(process.execPath, ['trial/accept-backend.mjs', '--backend', 'typescript', 'zz-py'], { cwd: root });
  assert.deepEqual([targetLine(r.stdout, 'zz-py')?.pass, targetLine(r.stdout, 'zz-py')?.fail], [6, 0], tail(out(r)));
  const apps = appsFor(root, 'accept-backend', 'zz-py');
  assert.ok(apps.length === 1 && isTsApp(apps[0]), `--backend typescript should build zz-py as a TypeScript app; found: ${apps.join(', ')}`);
});

test('any other target.json "backend" is that target\'s error line, counted as failed; the other targets still run', LONG, async () => {
  const root = mutableCopy();
  addTarget(root, 'zz-bad', todoTarget('ruby'));
  const r = await run(process.execPath, ['trial/accept-backend.mjs', 'zz-bad', 'todo'], { cwd: root });
  const file = join(root, 'targets', 'zz-bad', 'target.json');
  assert.ok(nonEmptyLines(r.stdout).some((l) => l === `${file}: "backend" must be "typescript" or "python"` || (l.endsWith('zz-bad/target.json: "backend" must be "typescript" or "python"'))),
    `the error line should read <file>: "backend" must be "typescript" or "python"; got:\n${tail(out(r))}`);
  const bad = targetLine(r.stdout, 'zz-bad');
  assert.ok(bad && bad.pass === 0 && bad.fail >= 1, `zz-bad should be counted as failed; got: ${bad?.line}\n${tail(out(r))}`);
  assert.deepEqual([targetLine(r.stdout, 'todo')?.pass, targetLine(r.stdout, 'todo')?.fail], [6, 0], `todo should still run and pass\n${tail(out(r))}`);
  assert.equal(r.status, 1);
  assert.deepEqual(appsFor(root, 'accept-backend', 'zz-bad'), [], 'nothing should be generated for zz-bad');
});

// - [ ] `node trial/accept-backend.mjs --backend <other>` exits 1 naming the two backends, before it generates
//   anything.
test('accept-backend --backend <other> exits 1 naming the two backends, before it generates anything', LONG, async () => {
  const root = mutableCopy();
  for (const args of [['--backend', 'ruby'], ['--backend', 'ruby', 'todo']]) {
    const r = await run(process.execPath, ['trial/accept-backend.mjs', ...args], { cwd: root });
    assert.equal(r.status, 1, `accept-backend ${args.join(' ')} should exit 1; got ${r.status}\n${tail(out(r))}`);
    assert.ok(out(r).includes('typescript') && out(r).includes('python'), `the message should name the two backends; got:\n${out(r)}`);
    assert.equal(targetLine(r.stdout, 'todo'), undefined, 'no target should run');
    assert.ok(!existsSync(join(root, 'out')) || listFiles(join(root, 'out')).length === 0, 'nothing should be generated under out/');
  }
  assert.ok(existsSync(join(REPO, 'trial', 'accept-backend.mjs')));
});
