// Edge cases (spec.md § Edge cases), one or more tests per row.
// Needs network (the CLI runs `npm install`); the last two rows also need /home/claude/.stepper-venv, the
// stepper checkout and the browser. Specs and fixtures are the ones in helpers.mjs and fixtures/.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  HOOKS, KEEP, LONG, MANIFEST, REPO, readGenerated, V2_CLI_REL, assertError, baseline, browse, copyApp, copyInto, dashLines,
  deskApp, generate, generatedOnce, lines, notesApp, notesSpec, out, rendered, run, runCli, runWorkflow, shelfApp,
  sharedApp, snapshot, specFile, startApp, stepAt, stepperSandbox, stepsText, tempDir, uniq,
} from './helpers.mjs';

const item = (extra = {}) => ({
  name: 'Item', path: 'items',
  fields: [{ name: 'name', type: 'string' }, { name: 'quantity', type: 'integer', default: 0 }],
  refs: [], operations: ['create', 'list', 'get', 'update', 'delete'], filters: [],
  counters: [{ action: 'adjust', field: 'quantity', input: 'delta' }],
  ...extra,
});

/** What fixtures/book.custom.ts recorded, read through its journal action. */
async function journal(app, reader) {
  const r = await app.call('POST', `/books/${reader.id}/journal`, {});
  assert.equal(r.status, 200, `the journal action should answer 200; got ${r.status} ${r.text}`);
  assert.ok(Array.isArray(r.body?.journal), 'the journal action should return the journal');
  return r.body.journal;
}

async function invalid(resources, what) {
  const dir = join(tempDir(), 'app');
  const r = await runCli([specFile({ resources }), dir]);
  assert.equal(r.status, 2, `${what}: build.js should exit 2; got ${r.status}\n${out(r).slice(-3000)}`);
  assert.equal(existsSync(dir), false, `${what}: nothing should be written`);
  assert.doesNotMatch(r.stderr, /\n\s+at /, `${what}: no stack trace`);
  return dashLines(r);
}
const has = (ls, ...parts) => ls.some((l) => parts.every((p) => l.includes(p)));

// | Unknown hook name, duplicate hook, hook that can never run | exit 2, a `- ` line naming resource and hook |
test('edge: an unknown hook name exits 2 with a line naming resource and hook', LONG, async () => {
  const ls = await invalid([item({ hooks: ['onCreate'] })], 'unknown hook');
  assert.ok(has(ls, 'Item', 'onCreate'), ls.join('\n'));
  assert.ok(HOOKS.every((h) => has(ls, h)), `the line should list the five hooks: ${ls.join('\n')}`);
});
test('edge: a duplicate hook exits 2 with a line naming resource and hook', LONG, async () => {
  assert.ok(has(await invalid([item({ hooks: ['afterCreate', 'afterCreate'] })], 'duplicate hook'), 'Item', 'afterCreate'));
});
test('edge: a hook that can never run exits 2 with a line naming resource and hook', LONG, async () => {
  const ls = await invalid([item({ operations: ['create', 'list'], counters: [], hooks: ['afterUpdate', 'beforeDelete'] })], 'hooks that never run');
  assert.ok(has(ls, 'Item', 'afterUpdate'), ls.join('\n'));
  assert.ok(has(ls, 'Item', 'beforeDelete'), ls.join('\n'));
});

// | Action name clashes with a counter, a nestedList path, another action or a hook export | exit 2, a `- ` line naming the clash |
test('edge: an action clashing with a counter exits 2 naming the clash', LONG, async () => {
  assert.ok(has(await invalid([item({ actions: [{ name: 'adjust' }] })], 'counter clash'), 'adjust'));
});
test('edge: an action clashing with a nestedList path exits 2 naming the clash', LONG, async () => {
  const shelf = { name: 'Shelf', path: 'shelves', fields: [{ name: 'label', type: 'string' }], refs: [], operations: ['create', 'get'], filters: [], counters: [], actions: [{ name: 'books' }] };
  const book = { name: 'Book', path: 'books', fields: [{ name: 'title', type: 'string' }], refs: [{ resource: 'Shelf', field: 'shelfId', onDelete: 'restrict', nestedList: true }], operations: ['create'], filters: [], counters: [] };
  assert.ok(has(await invalid([shelf, book], 'nestedList clash'), 'books'));
});
test('edge: an action clashing with another action exits 2 naming the clash', LONG, async () => {
  assert.ok(has(await invalid([item({ actions: [{ name: 'close' }, { name: 'close' }] })], 'action clash'), 'close'));
});
test('edge: an action clashing with a hook export exits 2 naming the clash', LONG, async () => {
  assert.ok(has(await invalid([item({ actions: [{ name: 'after-update' }] })], 'hook export clash'), 'afterUpdate'));
});

// | `hooks`/`actions` not an array | exit 2 from the shape check, no crash |
test('edge: hooks or actions not an array exits 2 without a crash', LONG, async () => {
  assert.ok(has(await invalid([item({ hooks: { beforeCreate: true } })], 'hooks object'), 'hooks'));
  assert.ok(has(await invalid([item({ actions: 'archive' })], 'actions string'), 'actions'));
});

// | A spec with hooks given to the v2 generator | exactly as today: `validateApiSpec` ignores the keys, the v2 output
// is unchanged; only `dist/backend/build.js` reads them |
test('edge: a spec with hooks given to the v2 generator generates exactly as today; build.js reads the hooks', LONG, async () => {
  const s = { resources: [item({ hooks: ['beforeUpdate', 'nope'], actions: [{ name: 'archive' }] })] };
  const file = specFile(s);
  const outs = [];
  for (const root of [REPO, baseline()]) {
    const dir = join(tempDir(), 'v2');
    const r = await run(process.execPath, [join(root, V2_CLI_REL), file, dir]);
    const files = {};
    for (const f of ['server.ts', 'app.test.ts', 'package.json', 'tsconfig.json']) files[f] = existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8') : null;
    outs.push({ status: r.status, text: out(r).replace(/-> \S+/g, '-> <out>'), files });
  }
  assert.deepEqual(outs[0], outs[1], 'the v2 CLI should answer and write exactly as at the start commit');
  assert.ok(has(await invalid(s.resources, 'the same spec on the house-stack path'), 'nope'), 'build.js should read the hooks');
});

// | A hook throws `HttpError(409, m)` | 409 `{"error": m}`, nothing written |
test('edge: a hook throwing HttpError(409, m) answers 409 {"error": m} and writes nothing', LONG, async () => {
  const app = await sharedApp('shelf', shelfApp);
  assertError(await app.call('POST', '/books', { title: 'zz-refuse-create', copies: 1 }), 409, 'beforeCreate refused zz-refuse-create', 'the refused create');
  assert.ok(!(await app.call('GET', '/books')).body.some((b) => b.title === 'zz-refuse-create'), 'nothing should be written');
  const b = (await app.call('POST', '/books', { title: uniq('zz-locked'), copies: 1 })).body;
  assertError(await app.call('POST', `/books/${b.id}/lend`, { by: 1 }), 409, `beforeUpdate refused ${b.title}`, 'the refused counter');
  assert.equal((await app.call('GET', `/books/${b.id}`)).body.copies, 1, 'nothing should be written');
});

// | A hook throws something else | 500 `{"error": "internal error"}`, logged |
test('edge: a hook throwing something else answers 500 {"error": "internal error"} and is logged', LONG, async () => {
  const app = await sharedApp('shelf', shelfApp);
  assertError(await app.call('POST', '/books', { title: 'zz-explode-create' }), 500, 'internal error', 'the exploding hook');
  for (let i = 0; i < 20 && !app.log().includes('secret beforeCreate failure'); i++) await new Promise((r) => setTimeout(r, 100));
  assert.ok(app.log().includes('secret beforeCreate failure'), 'the error should be logged by the server');
});

// | Action on an unknown id | 404 `{"error": "<Name> not found"}`, handler not called |
test('edge: an action on an unknown id answers 404 {"error": "Book not found"} and the handler is not called', LONG, async () => {
  const app = await sharedApp('shelf', shelfApp);
  const id = '00000000-0000-4000-8000-0000000000ee';
  assertError(await app.call('POST', `/books/${id}/echo`, {}), 404, 'Book not found', 'echo on an unknown id');
  const reader = (await app.call('POST', '/books', { title: uniq('r') })).body;
  const j = await journal(app, reader);
  assert.ok(!j.some((e) => e.action === 'echo' && e.id === id), 'the handler should not be called');
});

// | `beforeDelete` on an unknown id | 404, hook not called |
test('edge: DELETE of an unknown id answers 404 and beforeDelete is not called', LONG, async () => {
  const app = await sharedApp('shelf', shelfApp);
  const id = '00000000-0000-4000-8000-0000000000ef';
  assertError(await app.call('DELETE', `/books/${id}`), 404, 'Book not found', 'DELETE of an unknown id');
  const reader = (await app.call('POST', '/books', { title: uniq('r') })).body;
  const j = await journal(app, reader);
  assert.ok(!j.some((e) => e.hook === 'beforeDelete' && e.row?.id === id), 'beforeDelete should not be called');
});

// | Spec adds a hook while the custom file exists without it | file untouched; the gate's `tsc` fails naming the
// missing export (exit 3) |
test('edge: a spec adding a hook the custom file lacks leaves the file and fails tsc naming the export (exit 3)', LONG, async () => {
  const dir = copyApp((await notesApp()).dir);
  const before = readGenerated(dir, 'src/server/note.custom.ts');
  const r = await generate(notesSpec({ hooks: ['beforeCreate', 'beforeDelete'] }), { dir, expect: null });
  assert.equal(readGenerated(dir, 'src/server/note.custom.ts'), before, 'the custom file should be untouched');
  assert.equal(r.status, 3, `the gate should fail (exit 3); got ${r.status}\n${out(r).slice(-3000)}`);
  assert.match(out(r), /beforeDelete/, 'the tsc failure should name the missing export');
});

// | Custom file of a resource that no longer declares hooks or actions | left as it is, `note:` line |
test('edge: a custom file of a resource without hooks or actions now is left as it is with a note: line', LONG, async () => {
  const dir = copyApp((await notesApp()).dir);
  const before = readGenerated(dir, 'src/server/note.custom.ts');
  const r = await generate(notesSpec({ hooks: null, actions: null }), { dir, expect: null });
  assert.equal(readGenerated(dir, 'src/server/note.custom.ts'), before);
  assert.ok(lines(r.stdout).some((l) => l.startsWith('note:') && l.includes('src/server/note.custom.ts')), out(r).slice(-3000));
});

// | Generated file edited since the last run | exit 4 listing it, nothing written; `--force` overwrites it |
test('edge: an edited generated file is refused (exit 4) and --force overwrites it', LONG, async () => {
  const dir = copyApp((await notesApp()).dir);
  const p = 'src/server/app.ts';
  writeFileSync(join(dir, p), readFileSync(join(dir, p), 'utf8') + '\n// mine\n');
  const before = snapshot(dir);
  const r = await generate(notesSpec({ field: true }), { dir, expect: 4 });
  assert.ok(dashLines(r).some((l) => l.includes(p)), out(r));
  assert.deepEqual(snapshot(dir), before, 'nothing should be written');
  await generate(notesSpec({ field: true }), { dir, force: true, expect: 0 });
  assert.equal(readFileSync(join(dir, p), 'utf8'), rendered(notesSpec({ field: true })).get(p), '--force should overwrite it');
});

// | No manifest, and a file exists at a generated path (first run into a used folder, or an app from before this
// feature) | exit 4 listing every such path, nothing written, even with `--force` |
test('edge: no manifest and files at generated paths: exit 4 listing every one, even with --force', LONG, async () => {
  const dir = join(tempDir(), 'app');
  const used = { 'package.json': '{"name": "mine"}\n', 'src/server/app.ts': '// mine\n', 'test/app.test.ts': '// mine\n' };
  for (const [p, t] of Object.entries(used)) { mkdirSync(join(dir, p, '..'), { recursive: true }); writeFileSync(join(dir, p), t); }
  const before = snapshot(dir);
  for (const force of [false, true]) {
    const r = await generate(notesSpec(), { dir, force, expect: null });
    assert.equal(r.status, 4, `exit 4 expected${force ? ' with --force' : ''}; got ${r.status}\n${out(r).slice(-2000)}`);
    for (const p of Object.keys(used)) assert.ok(dashLines(r).some((l) => l.includes(p)), `${p} should be listed`);
    assert.deepEqual(snapshot(dir), before, 'nothing should be written');
  }
});

// | No manifest, folder empty or holding only custom files / `.codegen-keep` / unrelated files | writes, then
// writes the manifest |
test('edge: no manifest and an empty folder, or one with only custom/keep/unrelated files: writes and adds the manifest', LONG, async () => {
  const empty = join(tempDir(), 'app');
  mkdirSync(empty, { recursive: true });
  const stubbed = (await notesApp()).dir;
  const custom = readGenerated(stubbed, 'src/server/note.custom.ts');
  for (const [label, files, dir] of [['empty', {}, empty], ['custom/keep/unrelated', { 'src/server/note.custom.ts': custom, [KEEP]: '# none\n', 'notes/todo.txt': 'x\n' }, undefined]]) {
    const g = await generate(notesSpec(), { dir, files, expect: 0 });
    assert.ok(existsSync(join(g.dir, MANIFEST)), `${label}: the manifest should be written`);
    for (const [p, t] of Object.entries(files)) assert.equal(readFileSync(join(g.dir, p), 'utf8'), t, `${label}: ${p} untouched`);
  }
});

// | Manifest exists, a file at a generated path is not listed in it | exit 4 listing it, nothing written, even with `--force` |
test('edge: a file at a generated path the manifest does not list: exit 4 listing it, even with --force', LONG, async () => {
  const dir = copyApp((await notesApp()).dir);
  const p = 'src/server/tag-router.ts';
  const m = JSON.parse(readGenerated(dir, MANIFEST));
  delete m.files[p];
  writeFileSync(join(dir, MANIFEST), `${JSON.stringify(m, null, 2)}\n`);
  const before = snapshot(dir);
  for (const force of [false, true]) {
    const r = await generate(notesSpec({ field: true }), { dir, force, expect: 4 });
    assert.ok(dashLines(r).some((l) => l.includes(p)), out(r));
    assert.deepEqual(snapshot(dir), before, 'nothing should be written');
  }
});

// | Spec drops a resource | its unedited generated files are deleted; edited ones refused unless `--force` |
test('edge: a spec dropping a resource deletes its unedited files; an edited one is refused unless --force', LONG, async () => {
  const stale = [...rendered(notesSpec()).keys()].filter((p) => !rendered(notesSpec({ tag: false })).has(p));
  const clean = copyApp((await notesApp()).dir);
  await generate(notesSpec({ tag: false }), { dir: clean, expect: 0 });
  for (const p of stale) assert.ok(!existsSync(join(clean, p)), `${p} should be deleted`);
  const edited = copyApp((await notesApp()).dir);
  const p = 'src/shared/tag.ts';
  writeFileSync(join(edited, p), readFileSync(join(edited, p), 'utf8') + '\n// mine\n');
  const before = snapshot(edited);
  const r = await generate(notesSpec({ tag: false }), { dir: edited, expect: 4 });
  assert.ok(dashLines(r).some((l) => l.includes(p)), out(r));
  assert.deepEqual(snapshot(edited), before, 'nothing should be written or deleted');
  await generate(notesSpec({ tag: false }), { dir: edited, force: true, expect: 0 });
  for (const s of stale) assert.ok(!existsSync(join(edited, s)), `${s} should be deleted with --force`);
});

// | Path listed in `.codegen-keep` | never written or deleted, even with `--force` |
test('edge: a path in .codegen-keep is never written or deleted, even with --force', LONG, async () => {
  const dir = copyApp((await notesApp()).dir);
  const keptWritten = 'src/server/note-router.ts';
  const keptStale = 'src/shared/tag.ts';
  writeFileSync(join(dir, keptWritten), readFileSync(join(dir, keptWritten), 'utf8') + '\n// kept\n');
  writeFileSync(join(dir, KEEP), `# my files\n${keptWritten}\n${keptStale}\n`);
  const before = snapshot(dir);
  const stale = [...rendered(notesSpec()).keys()].filter((p) => !rendered(notesSpec({ tag: false })).has(p));
  await generate(notesSpec({ field: true, tag: false }), { dir, force: true, expect: null });
  for (const p of [keptWritten, keptStale]) assert.equal(snapshot(dir)[p], before[p], `${p} should be untouched`);
  for (const p of stale.filter((x) => x !== keptStale)) assert.ok(!existsSync(join(dir, p)), `the run should have gone ahead: ${p} deleted`);
});

// | Manifest unreadable, not valid JSON or not the expected shape | exit 4 with a `- ` line naming it and why;
// nothing written, even with `--force` |
test('edge: a broken manifest exits 4 with a line naming it, nothing written, even with --force', LONG, async () => {
  for (const [why, text] of [['not JSON', 'nope'], ['wrong shape', '{"generator": 1}\n'], ['unreadable', null]]) {
    const dir = copyApp((await notesApp()).dir);
    if (text === null) { rmSync(join(dir, MANIFEST), { force: true }); mkdirSync(join(dir, MANIFEST)); }
    else writeFileSync(join(dir, MANIFEST), text);
    const before = snapshot(dir);
    for (const force of [false, true]) {
      const r = await generate(notesSpec({ field: true }), { dir, force, expect: 4 });
      assert.ok(dashLines(r).some((l) => l.includes(MANIFEST)), `${why}: a line should name ${MANIFEST}: ${out(r)}`);
      assert.deepEqual(snapshot(dir), before, `${why}: nothing should be written`);
    }
  }
});

// | `--force` with a custom file that differs from its stub | custom file untouched |
test('edge: --force leaves a custom file that differs from its stub untouched', LONG, async () => {
  const dir = copyApp((await notesApp()).dir);
  const p = 'src/server/note.custom.ts';
  writeFileSync(join(dir, p), readGenerated(dir, p).replace(/HttpError\(\s*501/, 'HttpError(409') + '\n// mine\n');
  const before = readFileSync(join(dir, p), 'utf8');
  await generate(notesSpec({ field: true }), { dir, force: true, expect: 0 });
  assert.equal(readFileSync(join(dir, p), 'utf8'), before);
});

// | Action refused by the server | detail page shows `<p>-alert` with the message, row unchanged |
test('edge: an action refused by the server shows <p>-alert with the message and leaves the row', LONG, async () => {
  const { dir } = await deskApp();
  const app = await startApp(dir);
  try {
    const t = (await app.call('POST', '/tasks', { title: uniq('Task') })).body;
    await browse(app.base, `
      go('/ui/tasks/${t.id}')
      tid('tasks-action-reopen').click()
      expect(tid('tasks-alert')).to_contain_text('${t.title} is already open')
    `);
    assert.deepEqual((await app.call('GET', `/tasks/${t.id}`)).body, t);
  } finally { app.stop(); }
});

// | `<app>_action` on a resource without that action | step fails listing the known actions |
test('edge: <app>_action on a resource without that action fails listing the known actions', LONG, async () => {
  const { dir } = await deskApp();
  const sandbox = await generatedOnce('sandbox', async () => { const s = stepperSandbox(); copyInto(s, join(dir, 'stepper-site')); return s; });
  const app = await startApp(dir);
  try {
    const memo = (await app.call('POST', '/memos', { body: 'hi' })).body;
    const task = (await app.call('POST', '/tasks', { title: uniq('Task') })).body;
    const res = await runWorkflow(sandbox, { name: 'edge', steps: [
      { action: 'desk_action', description: 'memo has no actions', continue_on_failure: true, extra: { resource: 'memos', id: memo.id, action: 'mark-done', values: { Body: 'hi' } } },
      { action: 'desk_action', description: 'task has no such action', continue_on_failure: true, extra: { resource: 'tasks', id: task.id, action: 'archive', values: { Done: true } } },
    ] }, { DESK_BASE_URL: `${app.base}/ui` });
    const memoStep = stepAt(res, 0);
    assert.equal(memoStep.status, 'failed', stepsText(res));
    assert.match(memoStep.error ?? '', /desk_action/, stepsText(res));
    const taskStep = stepAt(res, 1);
    assert.equal(taskStep.status, 'failed', stepsText(res));
    for (const a of ['desk_action', 'mark-done', 'reopen', 'slow-touch']) assert.ok((taskStep.error ?? '').includes(a), `the error should list ${a}: ${taskStep.error}`);
  } finally { app.stop(); }
});
