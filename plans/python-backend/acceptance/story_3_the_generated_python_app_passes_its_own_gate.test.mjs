// Story 3: The generated Python app passes its own gate
// Needs the network (pip install) and Python 3.13.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ENV, LONG, PINS, assertSameMultiset, generate, kitchenPy, kitchenSpec, lastLine, notesSpec, out, pyTestFunctions,
  pytest, python, readIn, renderPy, renderTs, shellScript, tail, tempDir, testTitles, venvPython,
} from './helpers.mjs';

/** The revision files in migrations/versions/ (Alembic's tool output). */
const revisions = (dir) => {
  const d = join(dir, 'migrations', 'versions');
  return existsSync(d) ? readdirSync(d).filter((f) => f.endsWith('.py')).sort() : [];
};

const normalise = (name) => name.toLowerCase().replace(/[-_.]+/g, '-');

// - [ ] The gate creates `<outDir>/.venv` with `CODEGEN_PYTHON` (default `python3.13`), installs the pinned
//   `requirements.txt`, and runs: Alembic (bring a scratch database to head, `alembic check`, and
//   `alembic revision --autogenerate` only when the schema changed), `ruff check`, `mypy` (strict, as
//   `pyproject.toml` configures it), and `pytest`.
test('the gate creates <outDir>/.venv with python3.13 by default and installs the pinned requirements.txt', LONG, async () => {
  const g = await kitchenPy();
  const v = await venvPython(g.dir, ['-c', 'import sys; print("%d.%d" % sys.version_info[:2])']);
  assert.equal(v.status, 0, `<outDir>/.venv/bin/python should run: ${out(v)}`);
  assert.equal(v.stdout.trim(), '3.13', 'the venv should be Python 3.13');
  const req = readIn(g.dir, 'requirements.txt');
  const pins = req.split('\n').map((l) => l.replace(/#.*/, '').trim()).filter(Boolean);
  for (const p of pins) assert.match(p, /^[A-Za-z0-9._-]+(\[[^\]]+\])?==[^=<>~!,;\s]+$/, `every requirement should be pinned with ==; got ${p}`);
  const pinned = new Set(pins.map((p) => normalise(p.replace(/\[[^\]]+\]/, ''))));
  for (const p of PINS) assert.ok(pinned.has(normalise(p)), `requirements.txt should pin ${p}; it holds:\n${req}`);
  const freeze = await venvPython(g.dir, ['-m', 'pip', 'freeze']);
  assert.equal(freeze.status, 0, out(freeze));
  const installed = new Set(freeze.stdout.split('\n').map((l) => normalise(l.trim())));
  for (const p of pins) assert.ok(installed.has(normalise(p.replace(/\[[^\]]+\]/, ''))), `the venv should have ${p} installed; pip freeze:\n${freeze.stdout}`);
});

test('the gate makes the venv with CODEGEN_PYTHON', LONG, async () => {
  const log = join(tempDir('pb-codegen-python-'), 'calls.log');
  const wrapper = shellScript('python-wrapper', `echo "$@" >> "${log}"\nexec python3.13 "$@"`);
  const g = await generate(notesSpec({ tag: false, hooks: null, actions: null }), { env: { ...ENV, CODEGEN_PYTHON: wrapper } });
  assert.ok(existsSync(log) && readFileSync(log, 'utf8').trim() !== '', `the gate should run CODEGEN_PYTHON (${wrapper}) to make the venv`);
  assert.ok(existsSync(join(g.dir, '.venv', 'bin', 'python')), 'the venv should be in <outDir>/.venv');
});

test('Alembic: the first gate writes a revision; the same spec writes none; a changed schema writes one more', LONG, async () => {
  const dir = join(tempDir('pb-alembic-'), 'app');
  const spec = notesSpec({ tag: false, hooks: null, actions: null });
  await generate(spec, { dir });
  const first = revisions(dir);
  assert.ok(first.length >= 1, 'the first gate should autogenerate a revision into migrations/versions/');
  const again = await generate(spec, { dir });
  assert.deepEqual(revisions(dir), first, `regenerating the same spec should not write a revision (alembic check finds no change)\n${tail(out(again))}`);
  const changed = notesSpec({ tag: false, hooks: null, actions: null, field: true });
  await generate(changed, { dir });
  const after = revisions(dir);
  assert.equal(after.length, first.length + 1, `a changed schema should add exactly one revision; before ${first.join(', ')}, after ${after.join(', ')}`);
  const added = after.find((f) => !first.includes(f));
  assert.ok(added && readFileSync(join(dir, 'migrations', 'versions', added), 'utf8').includes('color'), `the new revision should add the new column color; got ${added}`);
});

test('mypy is strict, as pyproject.toml configures it', LONG, async () => {
  const g = await kitchenPy();
  const conf = python('import json, sys, tomllib\nargs = json.load(sys.stdin)\nprint(json.dumps(tomllib.load(open(args["f"], "rb")).get("tool", {})))', { f: join(g.dir, 'pyproject.toml') });
  assert.equal(conf.mypy?.strict, true, `pyproject.toml should configure [tool.mypy] strict = true; got ${JSON.stringify(conf.mypy)}`);
  assert.ok(conf.ruff !== undefined, 'pyproject.toml should configure ruff');
});

// - [ ] `tests/test_app.py` is generated from the same model as the TypeScript `test/app.test.ts`, one pytest test
//   per TypeScript test: for any spec without hooks or actions, the set of docstrings of the `test_*` functions in
//   the Python app's `tests/test_app.py` equals, word for word, the set of titles of the `test(...)` calls in the
//   TypeScript app's `test/app.test.ts` generated from the same spec, both without `--ui`. Each of those pytest tests
//   passes in the gate (`pytest` reports no failure and no skip).
const noHookSpecs = () => [
  ['kitchen', kitchenSpec()],
  ['notes', notesSpec({ hooks: null, actions: null })],
  ['todos', JSON.parse(readFileSync(new URL('../../../examples/http/todos.spec.json', import.meta.url), 'utf8'))],
  ['blog', JSON.parse(readFileSync(new URL('../../../examples/http/blog.spec.json', import.meta.url), 'utf8'))],
];

test('tests/test_app.py has one test per TypeScript test, its docstring the TypeScript title word for word', LONG, async () => {
  const g = await kitchenPy();
  const titles = testTitles(renderTs(kitchenSpec()).get('test/app.test.ts'));
  const fns = pyTestFunctions(join(g.dir, 'tests', 'test_app.py'));
  assert.ok(fns.every(([, doc]) => typeof doc === 'string'), `every test_* function should have a docstring; missing on: ${fns.filter(([, d]) => typeof d !== 'string').map(([n]) => n).join(', ')}`);
  assertSameMultiset(fns.map(([, doc]) => doc), titles, 'the docstrings of tests/test_app.py should be the titles of test/app.test.ts');
  // The same holds for every spec without hooks or actions, as rendered.
  for (const [name, spec] of noHookSpecs()) {
    const py = renderPy(spec).get('tests/test_app.py');
    assert.equal(typeof py, 'string', `renderPythonBackend should render tests/test_app.py for ${name}`);
    const f = join(tempDir('pb-render-'), 'test_app.py');
    writeFileSync(f, py);
    assertSameMultiset(pyTestFunctions(f).map(([, doc]) => doc), testTitles(renderTs(spec).get('test/app.test.ts')), `${name}: the docstrings should be the TypeScript titles`);
  }
});

test('each of those pytest tests passes in the gate: no failure and no skip', LONG, async () => {
  const g = await kitchenPy();
  const count = pyTestFunctions(join(g.dir, 'tests', 'test_app.py')).length;
  const r = await pytest(g.dir, 'tests/test_app.py');
  assert.equal(r.status, 0, `pytest should pass:\n${tail(out(r))}`);
  assert.equal(r.passed, count, `every one of the ${count} tests should pass; summary: ${r.summary}`);
  assert.deepEqual([r.failed, r.errors, r.skipped, r.xfailed, r.xpassed], [0, 0, 0, 0, 0], `no failure and no skip; summary: ${r.summary}`);
});

// - [ ] Every generated Python file and every runtime file passes ruff and mypy as generated (the `*_custom.py`
//   stubs are Story 4).
test('every generated Python file and every runtime file passes ruff and mypy as generated', LONG, async () => {
  const g = await kitchenPy();
  const files = [...renderPy(kitchenSpec()).keys()].filter((p) => p.endsWith('.py')).sort();
  for (const f of ['server/main.py', 'server/db.py', 'server/http.py', 'server/listing.py', 'server/app.py', 'tests/test_app.py', 'migrations/env.py']) {
    assert.ok(files.includes(f), `the rendered app should hold ${f}`);
  }
  for (const f of files) assert.ok(existsSync(join(g.dir, f)), `${f} should be written`);
  const ruff = await venvPython(g.dir, ['-m', 'ruff', 'check', '--no-cache', ...files]);
  assert.equal(ruff.status, 0, `ruff check should pass on every generated file:\n${tail(out(ruff))}`);
  const mypy = await venvPython(g.dir, ['-m', 'mypy', '--explicit-package-bases', ...files]);
  assert.equal(mypy.status, 0, `mypy (strict) should pass on every generated file:\n${tail(out(mypy))}`);
  assert.match(lastLine(mypy.stdout), /^Success: no issues found/, mypy.stdout);
});
