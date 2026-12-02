// Story 4: Hooks, custom actions and safe regeneration in Python
// Needs the network (pip install) and Python 3.13. fixtures/book_custom.py is the hand-written custom file of the
// shelf spec (helpers.mjs), written against spec.md § Interfaces, Custom file API.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  LAYOUT_CLI, LONG, assertError, fixtureText, generate, generatedOnce, isPythonApp, lastLine, listFiles, mutableCopy,
  nonEmptyLines, notesSpec, out, renderPy, run, sharedApp, shelfSpec, startApp, tail, uniq, venvPython,
} from './helpers.mjs';

const STUB = 'server/note_custom.py';
const wroteStub = (r) => nonEmptyLines(r.stdout).filter((l) => l.startsWith('wrote stub: '));

/** The shelf app: all five hooks and four actions, implemented by fixtures/book_custom.py. */
const shelfApp = () => sharedApp('shelf', () => generatedOnce('shelf', () => generate(shelfSpec(), { files: { 'server/book_custom.py': fixtureText('book_custom.py') } })));
const book = async (a, title, extra = {}) => {
  const r = await a.call('POST', '/books', { title, ...extra });
  assert.equal(r.status, 201, `creating the book ${JSON.stringify(title)} should answer 201; got ${r.status} ${r.text}`);
  return r.body;
};
const titles = async (a) => (await a.call('GET', '/books')).body.map((b) => b.title);

// - [ ] For a resource that declares hooks or actions, the generator writes `server/<module>_custom.py` once, as a
//   stub (`wrote stub: <path>`), and never writes it again. A stub hook does nothing; a stub action answers
//   `501 {"error": "<name> is not implemented: write it in server/<module>_custom.py"}`. Every stub passes ruff
//   and mypy as written, so a spec with hooks and actions passes the gate before anyone edits a stub.
test('the generator writes server/<module>_custom.py once, as a stub, and never writes it again', LONG, async () => {
  const g = await generate(notesSpec());
  assert.deepEqual(wroteStub(g), [`wrote stub: ${STUB}`], `only Note declares hooks or actions; got:\n${g.stdout}`);
  assert.ok(existsSync(join(g.dir, STUB)), `${STUB} should be written`);
  assert.ok(!existsSync(join(g.dir, 'server', 'tag_custom.py')), 'Tag declares neither hooks nor actions: no stub');
  const stub = readFileSync(join(g.dir, STUB), 'utf8');
  const again = await generate(notesSpec(), { dir: g.dir });
  assert.deepEqual(wroteStub(again), [], `the stub should not be written again; got:\n${again.stdout}`);
  assert.equal(readFileSync(join(g.dir, STUB), 'utf8'), stub);
  const edited = `${stub}\n\n# edited by hand: acceptance\n`;
  writeFileSync(join(g.dir, STUB), edited);
  const third = await generate(notesSpec({ field: true }), { dir: g.dir });
  assert.deepEqual(wroteStub(third), []);
  assert.equal(readFileSync(join(g.dir, STUB), 'utf8'), edited, 'a hand-edited custom file is never written over');
});

test('a stub hook does nothing; a stub action answers 501 naming the file; every stub passes ruff and mypy, so the gate passes', LONG, async () => {
  const g = await generate(shelfSpec());
  assert.deepEqual(wroteStub(g), ['wrote stub: server/book_custom.py']);
  const ruff = await venvPython(g.dir, ['-m', 'ruff', 'check', '--no-cache', 'server/book_custom.py']);
  assert.equal(ruff.status, 0, `the stub should pass ruff as written:\n${out(ruff)}`);
  const mypy = await venvPython(g.dir, ['-m', 'mypy', '--explicit-package-bases', 'server/book_custom.py']);
  assert.equal(mypy.status, 0, `the stub should pass mypy as written:\n${out(mypy)}`);
  const a = await startApp(g.dir);
  try {
    const b = await book(a, 'refuse-create');
    assert.equal(b.title, 'refuse-create', 'a stub beforeCreate changes nothing');
    const patched = await a.call('PATCH', `/books/${b.id}`, { title: 'undo-after-update' });
    assert.equal(patched.status, 200, patched.text);
    assert.equal((await a.call('POST', `/books/${b.id}/lend`, { by: 2 })).status, 200);
    for (const name of ['stamp', 'explode', 'crash', 'pass']) {
      assertError(await a.call('POST', `/books/${b.id}/${name}`, {}), 501, `${name} is not implemented: write it in server/book_custom.py`, `the stub action ${name}`);
    }
    assert.equal((await a.call('DELETE', `/books/${b.id}`)).status, 204, 'a stub beforeDelete changes nothing');
  } finally { await a.stop(); }
});

// - [ ] The router calls each declared hook where the TypeScript router does (§ Interfaces), and adds
//   `POST /<path>/:id/<action>` per action (404 before the handler for an unknown id). The hook or action and its
//   write run in one transaction whose connection is `ctx.db`; an `HttpError` raised anywhere in it, an after-hook
//   included, answers that status and undoes every write of the request.
test('before_create runs before the insert and may change the input or refuse it', LONG, async () => {
  const a = await shelfApp();
  const marked = await book(a, 'mark-one');
  assert.equal(marked.title, 'mark-one (checked)');
  assert.equal((await a.call('GET', `/books/${marked.id}`)).body.title, 'mark-one (checked)');
  assertError(await a.call('POST', '/books', { title: 'refuse-create' }), 422, 'refused by before_create');
  assert.ok(!(await titles(a)).includes('refuse-create'));
});

test('after_create runs after the insert; its HttpError answers that status and undoes the insert', LONG, async () => {
  const a = await shelfApp();
  assertError(await a.call('POST', '/books', { title: 'undo-after-create' }), 409, 'refused by after_create');
  assert.ok(!(await titles(a)).includes('undo-after-create'), 'the insert should be undone');
});

test('before_update runs for PUT, PATCH and counters, before the write', LONG, async () => {
  const a = await shelfApp();
  const b = await book(a, 'locked', { copies: 3 });
  assertError(await a.call('PUT', `/books/${b.id}`, { title: 'free', copies: 1 }), 409, 'the row is locked', 'PUT');
  assertError(await a.call('PATCH', `/books/${b.id}`, { copies: 1 }), 409, 'the row is locked', 'PATCH');
  assertError(await a.call('POST', `/books/${b.id}/lend`, { by: 1 }), 409, 'the row is locked', 'the counter');
  assert.deepEqual((await a.call('GET', `/books/${b.id}`)).body, b, 'nothing should be written');
});

test('after_update runs after the write; its HttpError undoes the write', LONG, async () => {
  const a = await shelfApp();
  const b = await book(a, `start-${uniq()}`, { copies: 2 });
  assertError(await a.call('PATCH', `/books/${b.id}`, { title: 'undo-after-update' }), 409, 'refused by after_update', 'PATCH');
  assertError(await a.call('PUT', `/books/${b.id}`, { title: 'undo-after-update', copies: 5 }), 409, 'refused by after_update', 'PUT');
  assert.deepEqual((await a.call('GET', `/books/${b.id}`)).body, b, 'the write should be undone');
  const ok = await a.call('PATCH', `/books/${b.id}`, { copies: 4 });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.body.copies, 4);
});

test('before_delete runs before the delete and may refuse it', LONG, async () => {
  const a = await shelfApp();
  const keep = await book(a, 'keep-me');
  assertError(await a.call('DELETE', `/books/${keep.id}`), 409, 'refused by before_delete');
  assert.equal((await a.call('GET', `/books/${keep.id}`)).status, 200, 'the row should still be there');
  const gone = await book(a, `gone-${uniq()}`);
  assert.equal((await a.call('DELETE', `/books/${gone.id}`)).status, 204);
  assertError(await a.call('GET', `/books/${gone.id}`), 404, 'Book not found');
});

test('POST /<path>/:id/<action> runs the action on ctx.db: its answer is the row, its HttpError undoes its write; an unknown id is 404 first', LONG, async () => {
  const a = await shelfApp();
  const title = `act-${uniq()}`;
  const b = await book(a, title);
  const stamped = await a.call('POST', `/books/${b.id}/stamp`, {});
  assert.equal(stamped.status, 200, stamped.text);
  assert.deepEqual(stamped.body, { ...b, title: `${title} stamped` });
  assert.equal((await a.call('GET', `/books/${b.id}`)).body.title, `${title} stamped`, 'the action\'s write should be stored');
  assertError(await a.call('POST', `/books/${b.id}/explode`, {}), 409, 'explode refused after writing');
  assert.equal((await a.call('GET', `/books/${b.id}`)).body.title, `${title} stamped`, 'the action\'s write should be undone');
  for (const name of ['stamp', 'explode', 'crash', 'pass']) {
    assertError(await a.call('POST', `/books/nope/${name}`, {}), 404, 'Book not found', `${name} on an unknown id`);
  }
});

// - [ ] Two requests that each check and write (two overlapping bookings, two orders placed at once for stock that
//   covers one) never both succeed.
test('two requests that each check and write never both succeed', LONG, async () => {
  const a = await shelfApp();
  for (let round = 0; round < 3; round++) {
    const title = `solo-${uniq()}`;
    const answers = await Promise.all([1, 2, 3].map(() => a.call('POST', '/books', { title })));
    assert.deepEqual(answers.map((r) => r.status).sort(), [201, 409, 409], `exactly one should succeed; got ${answers.map((r) => `${r.status} ${r.text}`).join(' | ')}`);
    for (const r of answers.filter((x) => x.status === 409)) assertError(r, 409, 'that title is taken');
    assert.equal((await titles(a)).filter((t) => t === title).length, 1, 'one row should be stored');
  }
});

// - [ ] Regeneration keeps `*_custom.py` files and `.codegen-keep` paths, refuses (exit 4) to overwrite a generated
//   file edited by hand unless `--force`, deletes generated files the new spec no longer produces, and prints
//   `note:` for a `server/*_custom.py` no resource uses any more, as for the TypeScript app.
test('regeneration keeps *_custom.py files and .codegen-keep paths', LONG, async () => {
  const g = await generate(notesSpec(), { files: { [STUB]: fixtureNote() } });
  writeFileSync(join(g.dir, '.codegen-keep'), 'requirements.txt\n');
  appendFileSync(join(g.dir, 'requirements.txt'), '# kept by hand: acceptance\n');
  const kept = readFileSync(join(g.dir, 'requirements.txt'), 'utf8');
  const r = await generate(notesSpec({ field: true }), { dir: g.dir });
  assert.equal(readFileSync(join(g.dir, STUB), 'utf8'), fixtureNote(), 'the custom file should be kept');
  assert.equal(readFileSync(join(g.dir, 'requirements.txt'), 'utf8'), kept, 'a .codegen-keep path should be kept');
  const a = await startApp(g.dir);
  try {
    const n = await a.call('POST', '/notes', { text: 'hi', stars: 1, color: 'red' });
    assert.equal(n.status, 201, `${n.text}\n${tail(out(r))}`);
    assert.equal(n.body.text, 'hi (custom)', 'the kept custom hook should still run');
    assert.equal(n.body.color, 'red', 'the regenerated app should have the new field');
  } finally { await a.stop(); }
});

test('regeneration refuses (exit 4) to overwrite a generated file edited by hand unless --force', LONG, async () => {
  const g = await generate(notesSpec());
  appendFileSync(join(g.dir, 'requirements.txt'), '# edited by hand: acceptance\n');
  const edited = readFileSync(join(g.dir, 'requirements.txt'), 'utf8');
  const manifest = readFileSync(join(g.dir, '.codegen-manifest.json'), 'utf8');
  const refused = await generate(notesSpec({ field: true }), { dir: g.dir, expect: 4 });
  assert.ok(nonEmptyLines(refused.stdout).some((l) => l.startsWith('- ') && l.includes('requirements.txt')), `a "- " line should name requirements.txt; got:\n${refused.stdout}`);
  assert.equal(readFileSync(join(g.dir, 'requirements.txt'), 'utf8'), edited, 'the edit should be left as it is');
  assert.equal(readFileSync(join(g.dir, '.codegen-manifest.json'), 'utf8'), manifest, 'a refused run writes nothing');
  await generate(notesSpec({ field: true }), { dir: g.dir, force: true });
  assert.equal(readFileSync(join(g.dir, 'requirements.txt'), 'utf8'), renderPy(notesSpec({ field: true })).get('requirements.txt'), '--force should write the generated file over the edit');
});

test('regeneration deletes generated files the new spec no longer produces', LONG, async () => {
  const g = await generate(notesSpec());
  const before = renderPy(notesSpec());
  const after = renderPy(notesSpec({ tag: false }));
  const gone = [...before.keys()].filter((p) => !after.has(p));
  assert.ok(gone.length >= 1, 'removing Tag should leave some files unproduced');
  for (const p of gone) assert.ok(existsSync(join(g.dir, p)), `${p} should be there after the first generation`);
  await generate(notesSpec({ tag: false }), { dir: g.dir });
  for (const p of gone) assert.ok(!existsSync(join(g.dir, p)), `${p} is no longer produced and should be deleted`);
  for (const [p, text] of after) assert.equal(readFileSync(join(g.dir, p), 'utf8'), text, `${p} should hold the new render`);
});

test('regeneration prints note: for a server/*_custom.py no resource uses any more, and leaves it', LONG, async () => {
  const g = await generate(notesSpec());
  const stub = readFileSync(join(g.dir, STUB), 'utf8');
  const r = await generate(notesSpec({ hooks: null, actions: null }), { dir: g.dir });
  assert.ok(nonEmptyLines(r.stdout).some((l) => l.startsWith(`note: ${STUB}`)), `a note: line should name ${STUB}; got:\n${r.stdout}`);
  assert.equal(readFileSync(join(g.dir, STUB), 'utf8'), stub, 'the file should be left as it is');
});

// - [ ] `node dist/backend/check-layout.js <appDir>` passes on a fresh Python app, treats `*_custom.py` as custom
//   and the Python tool output (`.venv/`, `migrations/versions/`, `__pycache__/` and `*.pyc` at any depth,
//   `.mypy_cache/`, `.ruff_cache/`, `.pytest_cache/`) as ignored, and fails (exit 5) on an edited generated file or a
//   stray file, as today.
test('check-layout passes on a fresh Python app, ignores its tool output, treats *_custom.py as custom, and fails on an edit or a stray file', LONG, async () => {
  const g = await generate(notesSpec());
  const layout = () => run(process.execPath, [LAYOUT_CLI, g.dir]);
  const fresh = await layout();
  assert.equal(fresh.status, 0, `check-layout should pass on a fresh Python app:\n${out(fresh)}`);
  assert.ok(existsSync(join(g.dir, '.venv')), 'the fresh app has its .venv');
  const added = [
    '.venv/zz-acceptance', 'migrations/versions/zz_acceptance_extra.py', 'server/__pycache__/zz.cpython-313.pyc',
    'tests/__pycache__/zz.cpython-313.pyc', 'server/models/__pycache__/deep.cpython-313.pyc', 'server/zz_loose.pyc',
    'deep/er/still/__pycache__/x.pyc', 'deep/er/x.pyc', '.mypy_cache/zz.json', '.ruff_cache/zz', '.pytest_cache/zz',
    'server/extra_custom.py', 'server/models/deeper_custom.py',
  ];
  for (const p of added) { mkdirSync(dirname(join(g.dir, p)), { recursive: true }); writeFileSync(join(g.dir, p), '# acceptance\n'); }
  const withTools = await layout();
  assert.equal(withTools.status, 0, `tool output and *_custom.py should not be problems:\n${out(withTools)}`);
  assert.match(lastLine(withTools.stdout), /^ok: /);

  const app = join(g.dir, 'server', 'app.py');
  const original = readFileSync(app, 'utf8');
  appendFileSync(app, '\n# edited by hand\n');
  const edited = await layout();
  assert.equal(edited.status, 5, `an edited generated file should fail with exit 5:\n${out(edited)}`);
  assert.ok(edited.stdout.includes('server/app.py'), `the problem should name server/app.py:\n${edited.stdout}`);
  writeFileSync(app, original);

  writeFileSync(join(g.dir, 'server', 'zz_stray.py'), '"""A stray file."""\n');
  const stray = await layout();
  assert.equal(stray.status, 5, `a stray file should fail with exit 5:\n${out(stray)}`);
  assert.ok(stray.stdout.includes('server/zz_stray.py'), `the problem should name server/zz_stray.py:\n${stray.stdout}`);
  rmSync(join(g.dir, 'server', 'zz_stray.py'));
  assert.equal((await layout()).status, 0, 'with the edit undone and the stray file gone, the layout is clean again');
});

// - [ ] `node trial/accept-regen.mjs --backend python` prints `accept:regen: ok — ...`.
test('node trial/accept-regen.mjs --backend python prints accept:regen: ok — ...', LONG, async () => {
  const root = mutableCopy();
  const r = await run(process.execPath, ['trial/accept-regen.mjs', '--backend', 'python'], { cwd: root });
  assert.ok(lastLine(r.stdout).startsWith('accept:regen: ok — '), `the last line should start "accept:regen: ok — "; got:\n${tail(out(r))}`);
  assert.equal(r.status, 0);
  const o = join(root, 'out', 'accept-regen-python');
  assert.ok(existsSync(o), 'it should work in out/accept-regen-python/');
  const customs = listFiles(o, ['.venv', 'node_modules']).filter((p) => /(^|\/)server\/[a-z0-9_]+_custom\.py$/.test(p));
  assert.ok(customs.length >= 1, `the regenerated app should be a Python app with its server/*_custom.py; found: ${listFiles(o, ['.venv', 'node_modules']).slice(0, 40).join(', ')}`);
  const appDir = join(o, dirname(dirname(customs[0])));
  assert.ok(isPythonApp(appDir), `${appDir} should be a Python app`);
});

/** A hand-written server/note_custom.py for notesSpec(): beforeCreate marks the text, archive answers the row. */
function fixtureNote() {
  return `"""Hooks and actions for Note, written by hand for the acceptance tests."""

from server.hooks import HookContext
from server.models.note import CreateNote, Note


def before_create(input: CreateNote, ctx: HookContext) -> CreateNote:
    """Mark the text."""
    _ = ctx
    return input.model_copy(update={"text": input.text + " (custom)"})


def archive(row: Note, body: object, ctx: HookContext) -> Note:
    """Answer the row unchanged."""
    _ = (body, ctx)
    return row
`;
}
