// Story 3: Regenerate without losing hand-written code
// Needs network (the CLI runs `npm install`). The notes spec (helpers.mjs: Note with a beforeCreate hook and an
// `archive` action, Tag with neither) is generated once into a template folder; each test regenerates a copy.
// "Nothing written" is checked as: every file outside node_modules/ has the same bytes, none added or removed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  KEEP, LONG, MANIFEST, copyApp, dashLines, dist, generate, lines, listFiles, notesApp, notesSpec, out, readJson,
  readGenerated, rendered, sha256, snapshot, startApp,
} from './helpers.mjs';

const STUB = 'src/server/note.custom.ts';
const ROUTER = 'src/server/note-router.ts';
const SHARED = 'src/shared/note.ts';

/** A copy of the once-generated notes app. */
async function notes() {
  const { dir } = await notesApp();
  return copyApp(dir);
}
const read = readGenerated;
const append = (dir, p, text) => writeFileSync(join(dir, p), read(dir, p) + text);
const manifestFiles = (dir) => JSON.parse(readGenerated(dir, MANIFEST)).files;

/** Asserts a run refused: exit 4, a `- ` line naming each path, and nothing written or deleted. */
function assertRefused(r, dir, before, paths, what) {
  assert.equal(r.status, 4, `${what}: the CLI should refuse with exit 4; got ${r.status}\n${out(r).slice(-3000)}`);
  for (const p of paths) {
    assert.ok(dashLines(r).some((l) => l.includes(p)), `${what}: a "- " line should name ${p}; got:\n${dashLines(r).join('\n')}`);
  }
  assert.deepEqual(snapshot(dir), before, `${what}: a refused run should write and delete nothing`);
}
const lineFor = (r, p) => dashLines(r).find((l) => l.includes(p)) ?? '';

// - [ ] The first generation writes a typed stub `src/server/<kebab>.custom.ts` for each resource with hooks or
//       actions that has no such file yet and prints `wrote stub: <path>`. A stub hook does nothing and says in a
//       comment when it runs and what it is for; a stub action throws `HttpError(501, ...)` naming the action and
//       the file, so a request to it answers 501. Stubs compile under the app's strict `tsc` and the generated
//       tests pass. An existing custom file is never written, whatever its content.
test('the first generation writes a stub per resource with hooks or actions and prints "wrote stub: <path>"', LONG, async () => {
  const g = await notesApp();
  assert.ok(lines(g.stdout).includes(`wrote stub: ${STUB}`), `the CLI should print "wrote stub: ${STUB}"; got:\n${g.stdout}`);
  assert.ok(existsSync(join(g.dir, STUB)), `${STUB} should be written`);
  assert.ok(!existsSync(join(g.dir, 'src/server/tag.custom.ts')), 'Tag declares no hooks or actions: no stub');
  assert.ok(!lines(g.stdout).some((l) => l.startsWith('wrote stub:') && l.includes('tag')), 'no stub line for Tag');
  const { renderCustomStubs } = dist('backend/render-custom.js');
  const stubs = renderCustomStubs(dist('http/generate.js').buildApiModel(notesSpec()));
  assert.deepEqual([...stubs.keys()], [STUB], 'renderCustomStubs should return the one stub');
  assert.equal(read(g.dir, STUB), stubs.get(STUB), 'the stub written should be renderCustomStubs\' text');
  assert.match(g.stdout, /^ok: /m, 'the stub should compile under strict tsc and the generated tests should pass');
});

test('a stub hook is a commented no-op and a stub action answers 501 naming the action and the file', LONG, async () => {
  const g = await notesApp();
  const stub = read(g.dir, STUB);
  assert.match(stub, /export async function beforeCreate\b/, 'the stub should export beforeCreate');
  assert.match(stub, /export async function archive\b/, 'the stub should export archive');
  assert.match(stub, /\/\/[^\n]*beforeCreate|\/\*[\s\S]*beforeCreate[\s\S]*\*\//, 'a comment should say when beforeCreate runs');
  assert.match(stub, /HttpError\(\s*501/, 'the stub action should throw HttpError(501, ...)');
  const app = await startApp(g.dir);
  try {
    const created = await app.call('POST', '/notes', { text: 'hello' });
    assert.equal(created.status, 201, `the no-op beforeCreate should let a create through; got ${created.status} ${created.text}`);
    assert.equal(created.body.text, 'hello', 'the no-op beforeCreate should not change the input');
    const r = await app.call('POST', `/notes/${created.body.id}/archive`, {});
    assert.equal(r.status, 501, `the stub action should answer 501; got ${r.status} ${r.text}`);
    assert.match(r.body?.error ?? '', /archive/, 'the 501 message should name the action');
    assert.ok((r.body?.error ?? '').includes(STUB), 'the 501 message should name the file');
  } finally { app.stop(); }
});

test('an existing custom file is never written, whatever its content', LONG, async () => {
  const mine = '// mine, not a stub\nexport const nothing = 1;\n';
  const g = await generate(notesSpec(), { files: { [STUB]: mine }, expect: null });
  assert.equal(read(g.dir, STUB), mine, 'a custom file present before the first generation should be left as it is');
  assert.ok(!g.stdout.includes(`wrote stub: ${STUB}`), 'no stub line for a file that exists');
  const dir = await notes();
  append(dir, STUB, '\n// edited by hand\n');
  const before = read(dir, STUB);
  const r = await generate(notesSpec({ field: true }), { dir, force: true, expect: 0 });
  assert.equal(read(dir, STUB), before, 'a regeneration, even with --force, should leave the custom file as it is');
  assert.ok(!r.stdout.includes('wrote stub:'), 'no stub line on a regeneration');
});

// - [ ] Every successful generation writes the manifest listing each generated file it wrote with its sha256.
//       It never lists a custom file, a kept path, `.codegen-keep` or itself.
test('the manifest lists each generated file with its sha256, in the § Interfaces format', LONG, async () => {
  const { dir } = await notesApp();
  const text = read(dir, MANIFEST);
  const m = JSON.parse(text);
  assert.deepEqual(Object.keys(m), ['generator', 'files'], 'the manifest should be {"generator", "files"}');
  assert.equal(m.generator, 'seeded-codegen');
  const sorted = Object.fromEntries(Object.entries(m.files).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  assert.equal(text, `${JSON.stringify({ generator: 'seeded-codegen', files: sorted }, null, 2)}\n`, 'keys sorted, two-space JSON, trailing newline');
  assert.deepEqual(Object.keys(m.files).sort(), [...rendered(notesSpec()).keys()].sort(), 'the manifest should list exactly the generated files');
  for (const [p, hash] of Object.entries(m.files)) assert.equal(hash, sha256(readFileSync(join(dir, p))), `${p}: the sha256 should match the file`);
  for (const p of [STUB, KEEP, MANIFEST]) assert.ok(!(p in m.files), `the manifest should not list ${p}`);
  assert.ok(!Object.keys(m.files).some((p) => p.startsWith('drizzle/')), 'the manifest should not list drizzle/');
});

test('a kept path is not listed in the manifest and is not written', LONG, async () => {
  const dir = await notes();
  const kept = 'test/app.test.ts';
  append(dir, kept, '\n// my own test notes\n');
  const mine = read(dir, kept);
  writeFileSync(join(dir, KEEP), `# mine\n${kept}\n`);
  await generate(notesSpec({ field: true }), { dir, expect: 0 });
  assert.equal(read(dir, kept), mine, 'a kept path should not be written');
  const files = manifestFiles(dir);
  for (const p of [kept, KEEP, STUB, MANIFEST]) assert.ok(!(p in files), `the manifest should not list ${p}`);
});

// - [ ] No generation, with or without `--force`, ever writes, overwrites or deletes a custom file, a kept path,
//       or any existing file the manifest does not list. A generated path that is not on disk is created.
test('a regeneration with --force leaves custom files, kept paths and unlisted files alone', LONG, async () => {
  const dir = await notes();
  append(dir, STUB, '\n// mine\n');
  append(dir, 'src/server/tag-router.ts', '\n// kept edit\n');
  writeFileSync(join(dir, KEEP), 'src/server/tag-router.ts\n');
  writeFileSync(join(dir, 'NOTES.md'), 'my notes\n');
  mkdirSync(join(dir, 'src', 'extra'), { recursive: true });
  writeFileSync(join(dir, 'src', 'extra', 'mine.ts'), 'export const mine = 1;\n');
  const before = snapshot(dir);
  await generate(notesSpec({ field: true }), { dir, force: true, expect: 0 });
  for (const p of [STUB, 'src/server/tag-router.ts', KEEP, 'NOTES.md', 'src/extra/mine.ts']) {
    assert.ok(existsSync(join(dir, p)), `${p} should still exist`);
    assert.equal(sha256(readFileSync(join(dir, p))), before[p], `${p} should be untouched`);
  }
  assert.equal(read(dir, SHARED), rendered(notesSpec({ field: true })).get(SHARED), 'the unedited generated file should be overwritten');
});

test('a generated path that is not on disk is created', LONG, async () => {
  const dir = await notes();
  rmSync(join(dir, SHARED));
  await generate(notesSpec(), { dir, expect: 0 });
  assert.equal(read(dir, SHARED), rendered(notesSpec()).get(SHARED), `${SHARED} should be written again`);
  assert.ok(SHARED in manifestFiles(dir));
});

// - [ ] **No manifest** (first run): if no file exists at any generated path (an empty folder, or one holding only
//       custom files, `.codegen-keep` or unrelated files), the run writes. Otherwise it refuses, listing every
//       such path, with or without `--force` (the message says to remove or rename them, or generate into a new
//       folder).
test('no manifest, a folder holding only custom files, .codegen-keep and unrelated files: the run writes', LONG, async () => {
  const files = { [STUB]: '// my rules\nimport { HttpError } from "./http.ts";\nexport async function beforeCreate(input: any): Promise<any> { return input; }\nexport async function archive(): Promise<any> { throw new HttpError(409, "no"); }\n', [KEEP]: '# nothing yet\n', 'README.txt': 'hello\n' };
  const g = await generate(notesSpec(), { files, expect: 0 });
  for (const [p, text] of Object.entries(files)) assert.equal(read(g.dir, p), text, `${p} should be left as it was`);
  assert.deepEqual(Object.keys(manifestFiles(g.dir)).sort(), [...rendered(notesSpec()).keys()].sort(), 'the manifest should be written');
});

test('no manifest and files at generated paths: refused listing every such path, even with --force', LONG, async () => {
  const dir = await notes();
  rmSync(join(dir, MANIFEST), { force: true });
  const existing = [...rendered(notesSpec({ field: true })).keys()].filter((p) => existsSync(join(dir, p)));
  const before = snapshot(dir);
  for (const force of [false, true]) {
    const r = await generate(notesSpec({ field: true }), { dir, force, expect: null });
    assertRefused(r, dir, before, existing, `no manifest${force ? ' with --force' : ''}`);
    assert.match(dashLines(r).join('\n'), /remove/i, 'the message should say to remove them');
    assert.match(dashLines(r).join('\n'), /rename/i, 'the message should say to rename them');
    assert.match(dashLines(r).join('\n'), /new folder/i, 'the message should say to generate into a new folder');
  }
});

// - [ ] **A manifest that cannot be used** (unreadable, not valid JSON, or not the § Interfaces shape): the run
//       refuses with a line naming the manifest and why, with or without `--force`. It is never treated as absent.
test('a manifest that is not valid JSON, not the shape, or unreadable is refused, even with --force', LONG, async () => {
  const broken = {
    'not valid JSON': (d) => writeFileSync(join(d, MANIFEST), '{"generator": "seeded-codegen", "files": {'),
    'not the shape': (d) => writeFileSync(join(d, MANIFEST), '{"generator": "seeded-codegen", "files": ["src/server/app.ts"]}\n'),
    'unreadable': (d) => { rmSync(join(d, MANIFEST), { force: true }); mkdirSync(join(d, MANIFEST)); },
  };
  for (const [why, breakIt] of Object.entries(broken)) {
    const dir = await notes();
    breakIt(dir);
    const before = snapshot(dir);
    for (const force of [false, true]) {
      const r = await generate(notesSpec({ field: true }), { dir, force, expect: null });
      assertRefused(r, dir, before, [MANIFEST], `a manifest ${why}${force ? ' with --force' : ''}`);
    }
  }
});

// - [ ] **With a manifest**, per generated path that exists on disk: listed with the same sha256 as on disk
//       (unedited) → overwritten; listed but edited since the last run ... → refused, listing it and naming
//       `--force` and `.codegen-keep` as the ways on; not listed → refused, listing it, **even with `--force`**
//       (the message says to remove or rename it, or list it in `.codegen-keep`). A listed file whose on-disk bytes
//       differ from the manifest but already equal the new output is not refused: it is left as it is and listed
//       in the new manifest. An unlisted file is refused even when its bytes equal the new output.
test('an unedited listed file is overwritten with the new output', LONG, async () => {
  const dir = await notes();
  const next = rendered(notesSpec({ field: true }));
  assert.notEqual(read(dir, SHARED), next.get(SHARED), 'test setup: the field should change the shared file');
  await generate(notesSpec({ field: true }), { dir, expect: 0 });
  assert.equal(read(dir, SHARED), next.get(SHARED), `${SHARED} should be overwritten`);
  assert.equal(manifestFiles(dir)[SHARED], sha256(next.get(SHARED)), 'the manifest should hold the new hash');
});

test('a listed file edited since the last run is refused, naming --force and .codegen-keep', LONG, async () => {
  const dir = await notes();
  append(dir, ROUTER, '\n// my edit\n');
  const before = snapshot(dir);
  const r = await generate(notesSpec({ field: true }), { dir, expect: null });
  assertRefused(r, dir, before, [ROUTER], 'an edited generated file');
  assert.ok(lineFor(r, ROUTER).includes('--force') || dashLines(r).join('\n').includes('--force'), 'the message should name --force');
  assert.ok(dashLines(r).join('\n').includes(KEEP), 'the message should name .codegen-keep');
});

test('a file at a generated path the manifest does not list is refused, even with --force and equal bytes', LONG, async () => {
  const next = rendered(notesSpec({ field: true }));
  for (const [label, bytes] of [['different bytes', '// mine\n'], ['the new output\'s bytes', null]]) {
    const dir = await notes();
    // Unlist the Tag router from the manifest, then put a file there.
    const m = JSON.parse(readGenerated(dir, MANIFEST));
    const target = 'src/server/tag-router.ts';
    delete m.files[target];
    const sorted = Object.fromEntries(Object.entries(m.files).sort(([a], [b]) => (a < b ? -1 : 1)));
    writeFileSync(join(dir, MANIFEST), `${JSON.stringify({ generator: m.generator, files: sorted }, null, 2)}\n`);
    writeFileSync(join(dir, target), bytes ?? next.get(target));
    const before = snapshot(dir);
    for (const force of [false, true]) {
      const r = await generate(notesSpec({ field: true }), { dir, force, expect: null });
      assertRefused(r, dir, before, [target], `an unlisted file with ${label}${force ? ' and --force' : ''}`);
      const msg = dashLines(r).join('\n');
      assert.match(msg, /remove|rename/i, 'the message should say to remove or rename it');
      assert.ok(msg.includes(KEEP), 'the message should mention .codegen-keep');
    }
  }
});

test('a listed file edited to equal the new output is not refused, left as is and listed in the new manifest', LONG, async () => {
  const dir = await notes();
  const next = rendered(notesSpec({ field: true }));
  writeFileSync(join(dir, SHARED), next.get(SHARED));
  const r = await generate(notesSpec({ field: true }), { dir, expect: null });
  assert.equal(r.status, 0, `the run should not refuse; got ${r.status}\n${out(r).slice(-3000)}`);
  assert.equal(read(dir, SHARED), next.get(SHARED));
  assert.equal(manifestFiles(dir)[SHARED], sha256(next.get(SHARED)), 'the file should be listed with its hash');
});

// - [ ] `--force` changes exactly one thing: a manifest-listed generated file edited since the last run is
//       overwritten (and a manifest-listed file the new spec no longer produces is deleted even when edited).
//       It never touches a custom file, a kept path or an unlisted file, and never accepts a broken manifest.
test('--force overwrites an edited listed file and deletes an edited stale one', LONG, async () => {
  const dir = await notes();
  append(dir, ROUTER, '\n// my edit\n');
  const stale = 'src/server/tag-router.ts';
  append(dir, stale, '\n// my edit\n');
  await generate(notesSpec({ field: true, tag: false }), { dir, force: true, expect: 0 });
  const next = rendered(notesSpec({ field: true, tag: false }));
  assert.equal(read(dir, ROUTER), next.get(ROUTER), '--force should overwrite the edited generated file');
  assert.ok(!existsSync(join(dir, stale)), '--force should delete the edited stale file');
  assert.ok(!(stale in manifestFiles(dir)), 'the deleted file should leave the manifest');
});

// - [ ] A file the manifest lists that the new spec no longer produces is deleted when unedited; an edited one is
//       refused unless `--force`. A listed file already gone from disk is simply dropped from the manifest.
test('an unedited stale file is deleted when the spec drops its resource', LONG, async () => {
  const dir = await notes();
  const stale = [...rendered(notesSpec()).keys()].filter((p) => !rendered(notesSpec({ tag: false })).has(p));
  assert.ok(stale.length > 0, 'test setup: dropping Tag should leave stale files');
  await generate(notesSpec({ tag: false }), { dir, expect: 0 });
  for (const p of stale) {
    assert.ok(!existsSync(join(dir, p)), `${p} should be deleted`);
    assert.ok(!(p in manifestFiles(dir)), `${p} should leave the manifest`);
  }
});

test('an edited stale file is refused without --force', LONG, async () => {
  const dir = await notes();
  const stale = 'src/server/tag-router.ts';
  append(dir, stale, '\n// my edit\n');
  const before = snapshot(dir);
  const r = await generate(notesSpec({ tag: false }), { dir, expect: null });
  assertRefused(r, dir, before, [stale], 'an edited stale file');
});

test('a listed file already gone from disk is dropped from the manifest', LONG, async () => {
  const dir = await notes();
  const stale = 'src/server/tag-router.ts';
  rmSync(join(dir, stale));
  await generate(notesSpec({ tag: false }), { dir, expect: 0 });
  assert.ok(!existsSync(join(dir, stale)), `${stale} should not be written again`);
  assert.ok(!(stale in manifestFiles(dir)), `${stale} should be dropped from the manifest`);
});

// - [ ] A custom file whose resource no longer declares hooks or actions is left as it is and the CLI prints a
//       `note:` line naming it.
test('a custom file whose resource no longer declares hooks or actions is left as it is, with a note: line', LONG, async () => {
  const dir = await notes();
  const before = read(dir, STUB);
  const r = await generate(notesSpec({ hooks: null, actions: null }), { dir, expect: null });
  assert.equal(read(dir, STUB), before, 'the custom file should be left as it is');
  assert.ok(lines(r.stdout).some((l) => l.startsWith('note:') && l.includes(STUB)), `the CLI should print a note: line naming ${STUB}; got:\n${out(r).slice(-3000)}`);
});

// - [ ] Migrations behave as today: `drizzle-kit generate` adds a migration for a changed schema; `drizzle/` is
//       never in the manifest.
test('a changed schema adds a migration, and drizzle/ is never in the manifest', LONG, async () => {
  const dir = await notes();
  const sql = () => listFiles(join(dir, 'drizzle')).filter((f) => f.endsWith('.sql'));
  const before = sql();
  await generate(notesSpec({ field: true }), { dir, expect: 0 });
  const added = sql().filter((f) => !before.includes(f));
  assert.equal(added.length, 1, `one migration should be added; before ${before}, after ${sql()}`);
  assert.match(read(join(dir, 'drizzle'), added[0]), /color/, 'the new migration should add the color column');
  assert.ok(!Object.keys(manifestFiles(dir)).some((p) => p.startsWith('drizzle/')), 'drizzle/ should not be in the manifest');
});
